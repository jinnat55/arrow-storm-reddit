import type { Puzzle } from './engine';

export type TopEntry = { user: string; stones: number; taps: number };

export type DailyResponse = {
  type: 'daily';
  date: string;
  puzzle: Puzzle;
  parStones: number;
  parTaps: number;
  username: string;
  best: { stones: number; taps: number } | null;
  streak: number;
  cleanToday: number;
  playersToday: number;
  top: TopEntry[];
};

export type SubmitRequest = { date: string; moves: number[] };

export type SubmitResponse = {
  type: 'submit';
  accepted: boolean;
  stones: number;
  taps: number;
  stars: number;
  streak: number;
  cleanToday: number;
  playersToday: number;
  shareGrid: string;
  posted: boolean;
  top: TopEntry[];
};
