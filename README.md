# FOUR CITIES

An autonomous civilisation simulation for the browser. Four cities of individually simulated citizens live, work, love, fight and die without player control. The player observes, sets society-level starting conditions, and occasionally changes circumstances.

Design document: see the project's "FOUR CITIES — Foundation Design" doc.

## Status: Milestone 0 (foundations)

- Seeded random streams (`src/core/rng.ts`), one per system, no `Math.random`.
- Monthly simulation clock and a deterministic event scheduler.
- Citizen storage as typed arrays (Structure of Arrays), cold data separate.
- Event log where every event records its causes.
- Simulation runs in a Web Worker; the UI talks to it only through messages (`src/worker/protocol.ts`).
- Headless runner and determinism tests.

Milestone 0 has ageing and death only, no births, so populations die out over a century. Births, families, jobs and decisions arrive in Milestone 1.

## Commands

```
npm install
npm test            # unit and determinism tests
npm run typecheck
npm run sim -- 1 100   # headless: seed 1, 100 years, prints a world hash
npm run dev         # placeholder browser UI
```

## Layout

- `src/core` — the simulation. Pure TypeScript, no browser APIs.
- `src/worker` — the engine host and the message protocol.
- `src/headless` — command-line runner for tests and balancing.
- `tests` — Vitest suites.
