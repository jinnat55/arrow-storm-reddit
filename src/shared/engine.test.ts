import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateDaily, replay, solve, tap, initialState, canEscape, starsFor } from './engine.ts';

test('daily puzzle is deterministic', () => {
  const a = generateDaily('2026-12-08');
  const b = generateDaily('2026-12-08');
  assert.deepEqual(a.puzzle, b.puzzle);
  assert.deepEqual(a.par, b.par);
});

test('par solution replays to 0 stones and wins', () => {
  for (const seed of ['2026-12-08', '2026-12-09', '2026-12-10']) {
    const { puzzle, par } = generateDaily(seed);
    const out = replay(puzzle, par.moves);
    assert.ok(out);
    assert.equal(out.won, true);
    assert.equal(out.stones, par.stones);
    assert.equal(out.taps, par.taps);
  }
});

test('illegal move lists are rejected', () => {
  const { puzzle } = generateDaily('2026-12-08');
  assert.equal(replay(puzzle, [999]), null);
});

test('blocked tap bumps and spends a beat', () => {
  const puzzle = {
    seed: 't', size: 3,
    arrows: [
      { id: 0, x: 0, y: 0, dir: 'R' as const },
      { id: 1, x: 1, y: 0, dir: 'R' as const },
    ],
    storm: [[8, 7], [8, 7], [8, 7]],
  };
  const s = initialState(puzzle);
  assert.equal(canEscape(puzzle, s, 0), false);
  const r = tap(puzzle, s, 0);
  assert.ok(r);
  assert.equal(r.kind, 'bump');
  assert.equal(r.state.beat, 1);
});

test('tile on a marked cell becomes a stone', () => {
  const puzzle = {
    seed: 't', size: 3,
    arrows: [
      { id: 0, x: 0, y: 0, dir: 'U' as const },
      { id: 1, x: 2, y: 2, dir: 'D' as const },
    ],
    storm: [[8, 4]],
  };
  const r = tap(puzzle, initialState(puzzle), 0);
  assert.ok(r);
  assert.deepEqual(r.stoned, [1]);
  assert.equal(solve(puzzle)?.stones, 0);
  assert.equal(starsFor({ stones: 0, taps: 2, won: true, stuck: false }, { stones: 0, taps: 2, moves: [] }), 3);
});
