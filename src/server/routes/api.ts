import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import {
  generateDaily,
  replay,
  starsFor,
  type Daily,
} from '../../shared/engine';
import type { DailyResponse, SubmitRequest, SubmitResponse, TopEntry } from '../../shared/api';

export const api = new Hono();

const cache = new Map<string, Daily>();

const todayUtc = (): string => new Date().toISOString().slice(0, 10);

const dailyFor = (date: string): Daily => {
  const hit = cache.get(date);
  if (hit) return hit;
  const d = generateDaily(date);
  cache.set(date, d);
  if (cache.size > 6) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  return d;
};

const dayBefore = (date: string): string => {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
};

const readStreak = async (user: string, date: string): Promise<number> => {
  const raw = await redis.get(`as:streak:${user}`);
  if (!raw) return 0;
  const [last, n] = raw.split('|');
  if (!last || !n) return 0;
  if (last === date || last === dayBefore(date)) return Number(n) || 0;
  return 0;
};

const num = async (key: string): Promise<number> => Number((await redis.get(key)) ?? '0') || 0;

const readTop = async (date: string): Promise<TopEntry[]> => {
  try {
    const rows = await redis.zRange(`as:${date}:lb`, 0, 2, { by: 'rank' });
    return rows.map((r) => ({
      user: r.member,
      stones: Math.floor(r.score / 100),
      taps: r.score % 100,
    }));
  } catch {
    return [];
  }
};

api.get('/daily', async (c) => {
  const date = todayUtc();
  const { puzzle, par } = dailyFor(date);
  const user = (await reddit.getCurrentUsername()) ?? 'anonymous';
  const best = await redis.hGet(`as:${date}:res`, user);
  const [s, t] = best ? best.split(',') : [undefined, undefined];
  const body: DailyResponse = {
    type: 'daily',
    date,
    puzzle,
    parStones: par.stones,
    parTaps: par.taps,
    username: user,
    best: s !== undefined && t !== undefined ? { stones: Number(s), taps: Number(t) } : null,
    streak: await readStreak(user, date),
    cleanToday: await num(`as:${date}:clean`),
    playersToday: await num(`as:${date}:n`),
    top: await readTop(date),
  };
  return c.json(body);
});

api.post('/submit', async (c) => {
  const req = await c.req.json<SubmitRequest>();
  const date = todayUtc();
  const user = (await reddit.getCurrentUsername()) ?? 'anonymous';
  const { puzzle, par } = dailyFor(date);
  const out =
    req.date === date && Array.isArray(req.moves) && req.moves.length <= 64
      ? replay(puzzle, req.moves.map((m) => Number(m)))
      : null;
  const fail = async (): Promise<SubmitResponse> => ({
    type: 'submit',
    accepted: false,
    stones: 0,
    taps: 0,
    stars: 0,
    streak: await readStreak(user, date),
    cleanToday: await num(`as:${date}:clean`),
    playersToday: await num(`as:${date}:n`),
    shareGrid: '',
    posted: false,
    top: await readTop(date),
  });
  if (!out || !out.won) return c.json(await fail(), 400);

  const stars = starsFor(out, par);
  const prev = await redis.hGet(`as:${date}:res`, user);
  const first = prev === undefined || prev === null || prev === '';
  if (first) {
    await redis.hSet(`as:${date}:res`, { [user]: `${out.stones},${out.taps}` });
    await redis.incrBy(`as:${date}:n`, 1);
    await redis.zAdd(`as:${date}:lb`, { member: user, score: out.stones * 100 + Math.min(out.taps, 99) });
    if (out.stones === 0) await redis.incrBy(`as:${date}:clean`, 1);
    const streak = (await readStreak(user, date)) + 1;
    await redis.set(`as:streak:${user}`, `${date}|${streak}`);
  }

  const body: SubmitResponse = {
    type: 'submit',
    accepted: true,
    stones: out.stones,
    taps: out.taps,
    stars,
    streak: await readStreak(user, date),
    cleanToday: await num(`as:${date}:clean`),
    playersToday: await num(`as:${date}:n`),
    shareGrid: '',
    posted: false,
    top: await readTop(date),
  };

  if (first && context.postId) {
    try {
      const pin = await redis.get(`as:pin:${context.postId}`);
      if (pin) {
        const text = `${user}: ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} ${out.stones} stones in ${out.taps} taps (par ${par.stones}/${par.taps})`;
        await reddit.submitComment({ id: pin as `t1_${string}`, text });
        body.posted = true;
      }
    } catch {
      body.posted = false;
    }
  }
  return c.json(body);
});
