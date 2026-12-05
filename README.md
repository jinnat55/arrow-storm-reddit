# Arrow Storm

A daily Reddit puzzle. Clear the terrace before the sky falls.

Built with Devvit Web (Reddit Developer Platform), three.js, TypeScript, Hono and Redis.
Made for the Reddit Game of the Day Hackathon.

## How to play

1. A terrace of arrow tiles. Tap a tile and it flies off in its direction, if nothing blocks its path.
2. Before every tap, the sky marks 2 cells with shadow rings. Whatever tile is still on a marked cell when you tap turns into a permanent stone.
3. Empty marked cells are harmless. A blocked tap bumps and still costs a beat, so the storm moves on.
4. Fewest stones wins. 0 stones = 3 stars.

Everyone gets the same storm each day (UTC), so results are comparable and the daily post is the leaderboard.

## Reddit features

- Daily post created automatically by the scheduler (and by a moderator menu item).
- Spoiler-free results (stars, stones, taps) are posted as replies to one pinned comment.
- Streak counter and a daily "N cleared with 0 stones" stat on the splash screen.
- Server replays every submitted move list against the deterministic puzzle, so scores cannot be faked.

## How it works

- `src/shared/engine.ts`: deterministic engine, seeded daily generator (always solvable), exact solver for par, move replay.
- `src/server`: Hono API (`/api/daily`, `/api/submit`), Redis for scores and streaks, scheduler and menu routes.
- `src/client`: inline splash screen and expanded three.js game, touch-first.

## Run

```
npm install
npm run test:unit
npm run build
npm run dev        # devvit playtest (needs `npm run login` first)
```

Requires Node 24 and a Reddit developer account.
