# Bitboard Zobrist MITM + NISS Domino Beam Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/renimarisca/makefun-rubiks-solver-mitniss/rank.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/renimarisca/makefun-rubiks-solver-mitniss/reward.svg)](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver for the make.fun competition
[Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/competitions/rubiks-cube-solver-01-run-20261129)
($175 over 50 places). It solves a scrambled 3×3×3 in the half-turn metric,
scored against par (scramble length − 2).

## Practice result (measured, kit scorer)

| | |
|---|---|
| **Practice score** | **619,287** (passed 1, answered 10/10) |
| House baseline (two-phase 1.0.0) | 564,967 (21–22 moves) |
| Difference | **+54,320** above the baseline |
| Wall time | 24.8 s local for 10 instances (60 s wall) |
| Determinism | two runs write byte-identical outputs |

Per instance (par → moves → points): i001 14 → 16 → 812.5, i002 15 → 21 → 608.2,
i003 14 → 21 → 555.6, i004 14 → 21 → 555.6, i005 16 → 21 → 664.4,
i006 14 → 20 → 592.0, i007 14 → 22 → 524.0, i008 15 → 21 → 608.2,
i009 16 → 21 → 664.4, i010 15 → 21 → 608.2.

Honest note: this is above the house baseline but below the 650,000 floor the
brief aimed for. The diagnosis is in `docs/session-build.md`: the true phase-1
distance of the practice cubes is ~10 (not the heuristic's 7), and the Domino
tails of the G1 states the beam reaches are 10–12, so totals land at 20–22.
Short tails (≤ 8) are rarer than ~1 in 1,500 sampled G1 states.

## How it works

- **Bitboard state** (`src/bitboard.mjs`): corners/edges as typed arrays plus
  three BigInts (corners, edges, Zobrist hash). The hot loops keep the hash as
  two 32-bit halves (hi/lo) — a BigInt XOR allocates per operation, ~25 µs per
  DFS node; the halves are allocation-free.
- **Tier 1** (`src/mitm.mjs`): a meet-in-the-middle table of all states within
  5 moves of solved (621,649 states, 2^20 open-addressed slots), probed by a
  capped DFS — catches anything solvable in ≤ 12 moves.
- **NISS beam** (`src/beam.mjs`): a beam search (W 5,000, widened to 15,000 on
  the last two depths) in both directions — from the scramble and from its
  inverse — guided by an admissible phase-1 heuristic (`src/pdb.mjs`: combined
  flip/slice and twist/slice pattern databases, BFS-built at runtime). It
  collects Domino-subgroup reductions (prefixes whose end state is in G1).
- **Domino MITM** (`src/beam.mjs`, Stage B): each reduction is resolved by a
  DFS (depth ≤ 5, corner-PDB ordered and pruned) probing the Domino MITM table
  (depth 7, 883,485 states). Candidates are algebraically cancelled and
  replay-verified on the bitboard and by an independent implementation
  (`src/verify.mjs`) before they count.
- **Fallback floor** (`src/fallback.mjs`): F1 phase-1 IDA* prefixes resolved by
  the same Domino MITM, then F2 phase-2 IDA* — only when the beam finds nothing
  (it never triggers on the practice set). The graded path never runs the slow
  phase-2 search after a solved beam: that would blow the 60 s wall.
- **Determinism**: every limit is a count (nodes, expansions, depth, beam
  width), never wall-clock. No `Date.now`, `performance.now`, `Math.random`,
  `process.hrtime` or `crypto.random` anywhere in `main.ts` or `src/`.

## Run locally

```sh
# practice set (from the kit)
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
# score it with the kit scorer
MAKEFUN_OUTPUT_DIR=/tmp/out MAKEFUN_REFERENCE_DIR=<kit>/practice/reference \
  MAKEFUN_SCORES_DIR=/tmp/scores node <kit>/program/scorer/score.ts
```

Node 22+ (the program uses only erasable-syntax TypeScript in `main.ts` and
plain `.mjs` modules; no install step, no network, no data files in the repo —
all tables are BFS-built at runtime in memory).

## Viewer

`viewer/index.html` is a single self-contained page (Neo-Brutalist Mathematical
Workbench: cream `#F6F4EE`, charcoal 2px, orange `#FF4F00`, cobalt `#2563EB`,
IBM Plex Mono, no WebGL): scorecard + dual isometric cubes (`#shot1`), 2D net
(`#shot2`), decomposition ribbon + 16-move filmstrip (`#shot3`), results table
(`#shot4`). Screenshots in `viewer/shots/` (1024×1024, each under 55,000 bytes).

## Licence

MIT — see `LICENSE`.
