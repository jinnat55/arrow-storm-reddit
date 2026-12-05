import { requestExpandedMode } from '@devvit/web/client';
import type { DailyResponse } from '../shared/api';

const start = document.getElementById('start') as HTMLButtonElement;
const board = document.getElementById('board') as HTMLParagraphElement;
const meta = document.getElementById('meta') as HTMLParagraphElement;

start.addEventListener('click', (e) => {
  requestExpandedMode(e, 'game');
});

const load = async (): Promise<void> => {
  try {
    const res = await fetch('/api/daily');
    if (!res.ok) return;
    const d = (await res.json()) as DailyResponse;
    const bits: string[] = [d.date];
    if (d.playersToday > 0) bits.push(`${d.cleanToday} of ${d.playersToday} cleared with 0 stones`);
    if (d.streak > 0) bits.push(`streak ${d.streak}`);
    meta.textContent = bits.join(' · ');
    if (d.top.length > 0) {
      const medals = ['🥇', '🥈', '🥉'];
      board.textContent = d.top.map((t, i) => `${medals[i] ?? ''} ${t.user} ${t.stones}🪨 ${t.taps}`).join('   ');
    }
  } catch {
    /* splash stays usable without stats */
  }
};
void load();
