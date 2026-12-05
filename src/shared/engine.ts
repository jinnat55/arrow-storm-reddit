export type Dir = 'U' | 'D' | 'L' | 'R';
export type Arrow = { id: number; x: number; y: number; dir: Dir };
export type Puzzle = {
  seed: string;
  size: number;
  arrows: Arrow[];
  /** storm[beat] = cell indexes (y * size + x) that the sky marks before that beat */
  storm: number[][];
};
export type State = {
  alive: boolean[];
  stoned: boolean[];
  beat: number;
  taps: number;
};
export type TapKind = 'escaped' | 'bump';
export type TapResult = { state: State; kind: TapKind; struck: number[]; stoned: number[] };
export type Outcome = { stones: number; taps: number; won: boolean; stuck: boolean };

const DX: Record<Dir, number> = { U: 0, D: 0, L: -1, R: 1 };
const DY: Record<Dir, number> = { U: -1, D: 1, L: 0, R: 0 };
const DIRS: Dir[] = ['U', 'D', 'L', 'R'];

export const hashSeed = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export const makeRng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const initialState = (p: Puzzle): State => ({
  alive: p.arrows.map(() => true),
  stoned: p.arrows.map(() => false),
  beat: 0,
  taps: 0,
});

const occupantAt = (p: Puzzle, s: State, x: number, y: number): number => {
  for (const a of p.arrows) {
    if (a.x === x && a.y === y && (s.alive[a.id] || s.stoned[a.id])) return a.id;
  }
  return -1;
};

export const canEscape = (p: Puzzle, s: State, id: number): boolean => {
  const a = p.arrows[id];
  if (!a || !s.alive[id]) return false;
  let x = a.x + DX[a.dir];
  let y = a.y + DY[a.dir];
  while (x >= 0 && y >= 0 && x < p.size && y < p.size) {
    if (occupantAt(p, s, x, y) !== -1) return false;
    x += DX[a.dir];
    y += DY[a.dir];
  }
  return true;
};

export const aliveCount = (s: State): number => s.alive.filter(Boolean).length;
export const stoneCount = (s: State): number => s.stoned.filter(Boolean).length;
export const isWon = (s: State): boolean => aliveCount(s) === 0;

export const isStuck = (p: Puzzle, s: State): boolean => {
  if (isWon(s)) return false;
  for (const a of p.arrows) if (canEscape(p, s, a.id)) return false;
  return true;
};

/** Tap an arrow. Free arrow flies away; blocked arrow bumps (wastes a beat). Then the storm lands. */
export const tap = (p: Puzzle, s: State, id: number): TapResult | null => {
  if (!p.arrows[id] || !s.alive[id] || isWon(s)) return null;
  const alive = s.alive.slice();
  const stoned = s.stoned.slice();
  const kind: TapKind = canEscape(p, s, id) ? 'escaped' : 'bump';
  if (kind === 'escaped') alive[id] = false;
  const struck = p.storm[s.beat] ?? [];
  const newStones: number[] = [];
  for (const cell of struck) {
    const x = cell % p.size;
    const y = Math.floor(cell / p.size);
    for (const a of p.arrows) {
      if (a.x === x && a.y === y && alive[a.id]) {
        alive[a.id] = false;
        stoned[a.id] = true;
        newStones.push(a.id);
      }
    }
  }
  return {
    state: { alive, stoned, beat: s.beat + 1, taps: s.taps + 1 },
    kind,
    struck,
    stoned: newStones,
  };
};

/** Replay a move list (arrow ids). Returns null if any move is illegal. */
export const replay = (p: Puzzle, moves: number[]): Outcome | null => {
  let s = initialState(p);
  for (const id of moves) {
    const r = tap(p, s, id);
    if (!r) return null;
    s = r.state;
  }
  return { stones: stoneCount(s), taps: s.taps, won: isWon(s), stuck: isStuck(p, s) };
};

export type Par = { stones: number; taps: number; moves: number[] };

/** Exact search: fewest stones, then fewest taps (bumps allowed as deliberate waits). */
export const solve = (p: Puzzle): Par | null => {
  const memo = new Map<string, number>();
  const choice = new Map<string, number>();
  const key = (s: State): string =>
    s.alive.map((v, i) => (v ? '1' : s.stoned[i] ? '2' : '0')).join('') + ':' + s.beat;
  const cost = (stones: number, taps: number): number => stones * 1000 + taps;
  const go = (s: State): number => {
    if (isWon(s)) return cost(stoneCount(s), s.taps);
    const k = key(s);
    const hit = memo.get(k);
    if (hit !== undefined) return hit;
    let best = Infinity;
    let bestId = -1;
    let anyBlocked = false;
    for (const a of p.arrows) {
      if (!s.alive[a.id]) continue;
      if (!canEscape(p, s, a.id)) {
        anyBlocked = true;
        continue;
      }
      const r = tap(p, s, a.id);
      if (!r) continue;
      const c = go(r.state);
      if (c < best) {
        best = c;
        bestId = a.id;
      }
    }
    if (anyBlocked && s.beat < p.storm.length) {
      const blocked = p.arrows.find((a) => s.alive[a.id] && !canEscape(p, s, a.id));
      if (blocked) {
        const r = tap(p, s, blocked.id);
        if (r) {
          const c = go(r.state);
          if (c < best) {
            best = c;
            bestId = blocked.id;
          }
        }
      }
    }
    memo.set(k, best);
    choice.set(k, bestId);
    return best;
  };
  const start = initialState(p);
  const total = go(start);
  if (!Number.isFinite(total)) return null;
  const moves: number[] = [];
  let s = start;
  while (!isWon(s)) {
    const id = choice.get(key(s));
    if (id === undefined || id < 0) return null;
    const r = tap(p, s, id);
    if (!r) return null;
    moves.push(id);
    s = r.state;
  }
  return { stones: stoneCount(s), taps: s.taps, moves };
};

/** A careless player: always taps the first free arrow. Used to make sure the storm matters. */
export const naiveStones = (p: Puzzle): number => {
  let s = initialState(p);
  while (!isWon(s) && !isStuck(p, s)) {
    const a = p.arrows.find((q) => canEscape(p, s, q.id));
    if (!a) break;
    const r = tap(p, s, a.id);
    if (!r) break;
    s = r.state;
  }
  return stoneCount(s) + aliveCount(s);
};

const build = (seed: string, attempt: number, size: number, count: number): Puzzle => {
  const rng = makeRng(hashSeed(`${seed}#${attempt}`));
  // Reverse construction: arrow placed later in this loop is removed EARLIER in play, so its
  // flight path may only cross arrows placed before it. That guarantees a clearing order exists.
  const placed: Arrow[] = [];
  let guard = 0;
  while (placed.length < count && guard++ < 4000) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const dir = DIRS[Math.floor(rng() * 4)] as Dir;
    if (placed.some((q) => q.x === x && q.y === y)) continue;
    let cx = x + DX[dir];
    let cy = y + DY[dir];
    let ok = true;
    while (cx >= 0 && cy >= 0 && cx < size && cy < size) {
      if (placed.some((q) => q.x === cx && q.y === cy)) {
        ok = false;
        break;
      }
      cx += DX[dir];
      cy += DY[dir];
    }
    if (ok) placed.push({ id: placed.length, x, y, dir });
  }
  // Re-number so ids follow board order (top-left to bottom-right) and do not leak the solution.
  const arrows: Arrow[] = placed
    .slice()
    .sort((p, q) => p.y * size + p.x - (q.y * size + q.x))
    .map((a, id) => ({ ...a, id }));
  const spots = arrows.map((a) => a.y * size + a.x);
  const storm: number[][] = [];
  for (let b = 0; b < arrows.length + 4; b++) {
    const first = spots[Math.floor(rng() * spots.length)] as number;
    // second mark is a decoy anywhere on the terrace: it keeps the sky unpredictable but may miss
    let second = Math.floor(rng() * size * size);
    if (second === first) second = (second + 1) % (size * size);
    storm.push([first, second]);
  }
  return { seed, size, arrows, storm };
};

export type Daily = { puzzle: Puzzle; par: Par };

/** Deterministic daily puzzle: solvable with 0 stones, but a careless player gets stoned. */
export const generateDaily = (seed: string, size = 6, count = 12): Daily => {
  let best: Daily | null = null;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < 150; attempt++) {
    const puzzle = build(seed, attempt, size, count);
    if (puzzle.arrows.length < count) continue;
    const par = solve(puzzle);
    if (!par) continue;
    const naive = naiveStones(puzzle);
    if (par.stones === 0 && naive >= 2) return { puzzle, par };
    const score = naive - par.stones * 3;
    if (par.stones <= 1 && score > bestScore) {
      best = { puzzle, par };
      bestScore = score;
    }
  }
  if (best) return best;
  const puzzle = build(seed, 0, size, 8);
  return { puzzle, par: solve(puzzle) ?? { stones: 0, taps: 0, moves: [] } };
};

export const starsFor = (o: Outcome, par: Par): number => {
  if (!o.won) return 0;
  if (o.stones === 0) return 3;
  if (o.stones <= par.stones + 2) return 2;
  return 1;
};
