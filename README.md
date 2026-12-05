# FOUR CITIES

An autonomous civilisation simulation for the browser. Four cities of individually simulated citizens live, work, love, fight and die without player control. The player observes, sets society-level starting conditions, and occasionally changes circumstances.

Design document: see the project's "FOUR CITIES — Foundation Design" doc.

## Status: Milestone 1 (Year Zero), in progress on branch `m1-year-zero`

Four cities of individually simulated people who live for generations without player control.

- **Citizens**: identity, 7 personality axes, 10 needs, aptitude, health, mood, memories, life history.
- **Decisions** (utility scoring with weighted chance, `src/core/decide.ts`): school, work, partners, children, leaving home, retirement. Every decision records the factors that tipped it.
- **Life cycle**: births with inherited and culture-shaped personality, households, separation, ageing, death with causes, inheritance.
- **Economy**: six occupations, wages from real spending, food and housing markets, a city treasury that pays teachers and healers and buys food for the hungry. Money is conserved (tested).
- **World**: natural good and bad harvests, fever outbreaks, famines detected from hunger levels.
- **Providence**: favourable seasons, drought, epidemic, paid for with Influence (10 per year, max 100), or free in sandbox mode.
- **Observer UI** (React + PixiJS): four-city overview, district map of every citizen, citizen profiles, follow a life, family trees, event feed, and a "why?" view that walks recorded causes.
- **Saves**: one slot in IndexedDB; loading and continuing gives exactly the same world (tested).

Known gaps: city outcomes are still fairly predictable from starting culture (the plains city usually grows most); literacy drifts down in every city until education policy arrives in Milestone 3.

## Commands

```
npm install
npm test            # unit and determinism tests
npm run typecheck
npm run sim -- 1 100   # headless: seed 1, 100 years, prints a world hash
npm run dev         # the game in your browser
npm run batch -- 10 100   # balance check: 10 seeds x 100 years
```

## Layout

- `src/core` — the simulation. Pure TypeScript, no browser APIs.
- `src/worker` — the engine host and the message protocol.
- `src/headless` — command-line runner for tests and balancing.
- `tests` — Vitest suites.
