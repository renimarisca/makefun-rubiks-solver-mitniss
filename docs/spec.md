# SPEC (re-authored post-open) — Rubik's Cube Solver, Account 2 (@reni)

**Mission:** `rubiks-cube-solver-01-run-20261129` — "Build the best Rubik's Cube solver, 29 November 2026"
**Page:** https://make.fun/competitions/rubiks-cube-solver-01-run-20261129
**Prize:** $175 over 50 places. **Deadline:** 2 Dec 2026 19:00 WIB (12:00 UTC). **Opens:** 29 Nov 2026 12:00 UTC.
**Work dir:** `~/workspace/makefun-rubiks-2/` — never touch or read `~/workspace/makefun-rubiks-1/` (account 1).
**Account 2:** GitHub `renimarisca`, git identity `Reni Marisca <idinsmob@gmail.com>`,
wallet `6KDj7fJrxgpM37sQSAspovixiPVdj71k4kKgWwnvpBPL` (in `.makefun/owner.json`).
Keypair lives at `~/workspace/makefun-kit/keypair2.json` and is only ever passed to the makefun CLI;
its contents are never printed, copied, or pasted anywhere.
**Approach (fixed, from Gemini Argon — do not change, do not re-consult):**
`~/workspace/makefun-kit/aragon-rubiks-solver-20261129.md`, APPROACH 2.
**History:** a design-only spec was written pre-open (`docs/spec.md` as committed in `f8e6fea`,
plus `docs/session-phase1.md`). This file replaces it, rewritten from scratch in this post-open
session (started ~19:15 WIB 29 Nov 2026, after the 19:00 WIB opening). Same decisions, same
parameters, my own words. Nothing pre-open enters any build, bundle, or submission.

## 1. What the program must do

The kit protocol is `agent-fun/program/v1`. There is no dossier, no `buildDossier`, no `vendor/`,
no screenshots in the graded contract — the starter is the contract:

- `main.ts` at the repo root, run as `node /bot/main.ts` on Node 22 (grader: Node 22.23.4).
  Type-stripping only, so erasable syntax only; plain `.mjs` solver modules are the safe pattern
  (the house baseline does exactly this).
- Read `MAKEFUN_INPUT_DIR` (default `/input`), iterate ids sorted (`i001`..`i010`),
  read each `<id>/cube.txt` (54 facelet letters, Kociemba order U,R,F,D,L,B, 9 per face, row-major).
- Write `<out>/<id>/solution.txt` per instance (out dir from `MAKEFUN_OUTPUT_DIR`, default `/output`),
  creating the per-instance directory first. Content: moves separated by single spaces plus a
  trailing newline, at most 1024 bytes, UTF-8, regular file.
- Moves are the half-turn metric: `U U2 U'` `R R2 R'` `F F2 F'` `D D2 D'` `L L2 L'` `B B2 B'`.
  Any other token makes the instance unanswered (0 points, breaks `passed`).
- The scorer reads ONLY `solution.txt` per instance and never runs entry code.
  It writes `scores.json` + `checks.json` elsewhere.

## 2. Rules that shape every decision

- **One wall, 60 s, whole set of 10.** 1 CPU, 512 MB RAM, 64 processes, fresh container, no network,
  `/bot` and `/input` read-only, `/output` writable. Past the wall = zero on every column.
  This VM is faster than the grader (1.5 shared CPUs, Node 24), so local timings get a ≥2× safety factor.
- **Determinism is graded.** The entry runs twice; outputs must match byte for byte or the entry is
  unranked. Every limit is a count (nodes, expansions, depth, beam width, table slots) — never a clock
  reading. No `Date.now`, `performance.now`, `Math.random`, `process.hrtime`, `crypto.random*` in
  `main.ts` or `src/`. Zobrist keys come from splitmix64 with the fixed seed `0x9E3779B97F4A7C15n`.
  Fixed orders everywhere: ids sorted, moves iterated 0..17, ties broken by an explicit total order.
- **Repo ≤ 1 MiB (1,048,576 bytes), every file counts.** The grader counts each file's bytes plus its
  path's bytes; a file byte-for-byte identical to the kit starter file at its path counts 0.
  Internal target: snapshot ≤ 450,000 bytes, hard stop 600,000. Smaller wins an exact score tie.
- **Scoring, per instance:** solved → `200 + 800·min(1, par/moves)²`; unsolved → 0; bad token → unanswered.
  `par = L − 2`, `L` = scramble length (16–18), so par is 14–16. Score = `1000 × mean` over 10,
  rounded half up, max 1,000,000. `passed = 1` only when all 10 are answered in format.
- **Reward gate:** a reward needs all 10 answered in format AND a score strictly above the house
  baseline (two-phase 1.0.0) on the scored set. The scored set is a fresh drand draw (round 34470012,
  first emitted at/after 2 Dec 2026 12:10 UTC) — unknown to everyone until after the deadline.
- **Practice set** (in the kit, round 34353514): pars 14×5, 15×3, 16×2 (mean 14.8).
  Uniform solution length → practice score: 16 moves ≈ 877k, 17 ≈ 800k, 18 ≈ 735k,
  19 ≈ 680k, 20 ≈ 633k, 21 ≈ 593k, 22 ≈ 558k.
- **House baseline, measured on this VM on the practice set:** solutions 21,22,22,22,22,22,22,22,22,21;
  **score 564,967**, 4.2 s for 10 instances.
- **Acceptance for this build:** all 10 solved, practice score ≥ 650,000 (floor), target ≥ 735,000
  (average ≈ 18 moves). Aragon's expectation for this approach is 17.0–18.5 moves (≈ 707k–800k).
  If the run lands 565k–650k the beam is underperforming: widen the beam, deepen Stage-B DFS,
  collect more Domino reductions, re-measure. If any instance is unsolved, fix the fallback ladder first.
- **Submissions:** ≤ 10 per entrant per UTC day, ≤ 20 total; most recent before the deadline is final.
  Transcripts are optional for this competition; no transcript gate runs.

## 3. Approach — Bitboard Zobrist MITM + NISS Domino Beam (Aragon APPROACH 2)

A human-FMC model (Nissy / Domino Reduction). Completely different from account 1's Kociemba
two-phase IDA*: different state model (BigInt bitboard + Zobrist hash, no Lehmer/base-3/kombinadik),
different engine (open-addressed MITM hash lookup + beam, not coordinate move tables + DFS IDA*),
different UI (light neo-brutalist paper + SVG, no WebGL).

**State model.** One cube = 3 BigInts: `corners` 64-bit (8 bytes; byte `i = (orientation << 3) | cubieId`),
`edges` 64-bit (12 slots × 5 bits; slot `i = (orientation << 4) | cubieId`),
`hash` 64-bit Zobrist (O(1) update per move by XOR). In the hot loop the same state is also carried
as small typed arrays (`cp/co/ep/eo`) in flat pre-allocated buffers, so the beam does not allocate
per state; the BigInt packing is the canonical form used for hashing, dedup, and verification.

**Tier 1 — direct MITM horizon.** A hash table built once from the solved state to depth 5 over all
18 moves (~370,000 states, 64-bit Zobrist keys, open-addressed 2^20 slots). A depth-7 forward scan
from the scramble that collides with the table gives an exact solution for scrambles of ≤ 12 moves.
Our scrambles are 16–18, so Tier 1 is cheap insurance, not the workhorse.

**Tier 2 — NISS beam → Domino MITM (the workhorse).**
- *Stage A — beam.* Breadth-first beam over the bitboard, width **W = 5,000**, depth 1..11.
  Each beam node carries the state reached from the scramble (normal direction) and the state
  reached from the inverse scramble (inverse direction) — NISS: a move may extend the normal prefix
  or, through the inverse state, the suffix. Node score = `depth + h_bitmask + axisPenalty`,
  where `h_bitmask` is the bitmask-PDB heuristic (§4). Per-level Zobrist dedup (keep first/best only),
  total-order tie-breaks. Whenever a beam state has `h_bitmask == 0` it is in the Domino subgroup
  `⟨U, D, L2, R2, F2, B2⟩` — collect it as a Domino reduction. Target: **300–600 distinct reductions**
  of length 7–11, from both directions.
  - Normal-direction reduction with prefix `A` and Domino state `T = A·S`: solve `T` inside Domino
    by a sequence `D` (`D·T = solved`); full solution = `A` then `D`.
  - Inverse-direction reduction with sequence `B` applied to the inverse scramble, reaching Domino
    state `U = B·S⁻¹`: let `D` solve `U` inside Domino (`D·U = solved`); the full solution is the
    inverse of `D` followed by the inverse of `B`. (Check: `D⁻¹` applied to the scramble gives state
    `U·S = B`; then `B⁻¹` undoes it. Both directions are verified by replay before use.)
- *Stage B — MITM inside Domino.* A second hash table, built once from solved using only the 10 Domino
  moves to depth 7 (~352,000 states, same 2^20 open-addressed layout, values pack ≤ 7 moves in 4-bit
  nibbles + 4-bit length). For each collected Domino state, a depth-4/5 forward DFS in Domino moves
  probes the table; on a hit the suffix is unpacked and the full candidate is assembled.
  A corner-hash PDB (2^16 slots, 13-ply Domino BFS on corners only) prunes DFS nodes whose corner
  distance exceeds `depthLeft + 7`. Typical total: 17–18 moves, e.g. 8 (prefix) + 2 (bridge) + 7 (suffix).
- *Assembly + cleanup.* Concatenate the stages, then algebraic cancellation at every junction:
  merge consecutive moves on the same face (`U` then `U2` → `U'`, etc.), cancel inverses.
  Every candidate is replay-verified on an independent reimplementation of the kit's cube semantics
  before it is ever written; the shortest verified solution per instance wins.

**Fallback ladder (guaranteed solve — a beam must never be the only way to an answer).**
- **F0 (primary):** Tier 1, then Tier 2 beam + MITM. Keep the best verified solution found.
- **F1:** if F0 yields nothing ≤ 20 moves, deterministic IDA* on the bitboard with the bitmask
  heuristic, fixed node cap (start 1,000,000 nodes/instance, tuned by measurement). First solution wins.
  Built from this repo's bitboard + PDBs — not a port of any kit solver.
- **F2 (floor):** a deterministic beginner's layer-by-layer solver on the bitboard (fixed procedure:
  cross → first-layer corners → second layer → OLL/PLL equivalents), no search, fixed step caps per
  stage. Always returns a valid solution (expected ~60–110 moves, ≈ 210–230 pts — far better than 0).
  Tested on all 10 practice cubes + 100 random cubes.
- **Never write an unsolved solution while F2 exists.**

## 4. Heuristics (PDBs) — all generated at runtime in memory, no data files in the repo

Masks are extracted from the BigInts by shift/mask only:
- 12-bit **E-slice mask** (bit `i` = 1 iff edge slot `i` holds cubie 8–11; only 495 of 4096 valid),
- 11-bit **edge-flip mask** (0..2047), 14-bit **corner-twist mask** (0..16383; 2 bits per corner slot 0..6).
- **Default (safe): small-PDB triple**, `h = max(flipDist, eSliceDist, cornerTwistDist)` over tables of
  2,048 / 4,096 / 16,384 entries. Each BFS builds in < 100 ms. Each is a true distance in a relaxed
  problem, hence admissible; the max of admissible heuristics stays admissible.
- **Stretch:** Aragon's combined tables `eSliceFlipDist` (2^23) and `eSliceTwistDist` (2^25, packed
  4-bit) — attempt them ONLY if their measured build is ≤ 4 s locally (gate G2) and the full practice
  run still meets §7. If they fail the gate, ship the small-PDB triple and record the measurement.
- The same gate applies to every table: measure first, decide by number, never by hope.

## 5. Fixed parameters (tune only by fixed counts, never by wall clock)

| Parameter | Value |
|---|---|
| Beam width W | 5,000 |
| Beam depth | 1..11 |
| Domino reductions collected | 300–600 |
| MITM table slots | 2^20 = 1,048,576 (open-addressed, linear probing, `slot = hash & 0xFFFFF`) |
| MITM value packing | ≤ 7 moves in 4-bit nibbles + 4-bit length, in a `Uint32Array` |
| MITM Domino depth | 7 (~352,000 unique states) |
| Stage-B DFS depth | 4–5 |
| Corner Hash PDB slots | 2^16 = 65,536 |
| Corner PDB BFS | 13 ply, Domino moves, corners only |
| Tier-1 G0 table | depth 5 from solved (~370,000 states), same 2^20 layout |
| Zobrist keys | splitmix64, fixed seed `0x9E3779B97F4A7C15n`, generated at init in fixed order |
| Per-instance search | node/expansion budgets only |

**Collision safety (mandatory):** a hash hit is only a candidate. Before accepting, unpack the moves,
apply them to a scratch cube, and verify `corners === SOLVED && edges === SOLVED` exactly.
A candidate failing that check is discarded, never written.

## 6. Modules

- `src/moves.mjs` — the 18 move definitions (face, power, name), inverse table, opposite-face table,
  same-face merge table, splitmix64 + Zobrist keys. The 18 move permutation/orientation tables are
  re-derived from the kit's published `cube.mjs` face-turn tables (cubejs 1.3.2 lineage) by composing
  the six basic turns to their powers — no kit file is copied into the repo; equivalence is proved
  by gate G1.
- `src/bitboard.mjs` — `BitboardCube`: `fromFacelets(s)` (validate `/^[URFDLB]{54}$/` + centre check,
  else throw), `clone()`, `applyMove(m)` / `apply(moves)` (m = 0..17, face×3+power, same numbering as
  the kit: power 0 = quarter, 1 = half, 2 = counter-quarter), `isSolved()`, `toFacelets()`,
  `moveName(m)`, `inverse(m)`. Move application via the derived per-move tables.
- `src/pdb.mjs` — `BitmaskPDB`: mask extraction, move tables for masks, BFS-built distance tables
  (§4), `heuristic(corners, edges) → int`, `buildAll()` with fixed deterministic BFS order.
- `src/mitm.mjs` — `MitmTable`: one implementation, two instances (Tier-1 G0, Domino MITM).
  2^20 slots; `keys BigUint64Array`, `vals Uint32Array`; linear probing; first insert wins.
- `src/beam.mjs` — `DominoBeamSolver`: `solve(cube, budgets) → { moves, stages } | null`.
  Tier 1, then NISS beam Stage A, Domino MITM Stage B, assembly + cancellation + replay-verify,
  shortest verified solution wins. Returns the stage decomposition alongside the moves
  (for the viewer ribbon): `[{ name, moves }, ...]` — an empty stage is omitted, never faked.
- `src/verify.mjs` — independent replay check (kit semantics, reimplemented from the kit's `cube.mjs`
  header: cubie model, corner/edge facelet tables, move numbering), independent of the bitboard,
  so a bitboard bug cannot verify itself. Used by the solver per candidate and by the test harness
  against the real kit `cube.mjs`. The kit's own `checker/check.mjs` is the ultimate authority.
- `src/fallback.mjs` — F1 IDA* (node-capped) + F2 beginner's layer-by-layer (§3).
- `main.ts` — thin orchestrator, erasable-syntax TS only, starter shape: env dirs, sorted ids,
  init tables once (shared across instances, not per instance), per-instance try/catch —
  on any error write `'\n'` for that instance and continue. Writes nothing to `/output` except
  `solution.txt` files.

## 7. Time / node budget (60 s wall, grader)

| Phase | Wall budget (grader) | Notes |
|---|---|---|
| Start + load + parse 10 cubes | ≤ 1 s | |
| Table init once (Zobrist + PDBs + corner PDB + MITM Domino + Tier-1) | ≤ 8 s | Gate G2: big PDBs only if ≤ 4 s locally |
| Tier 1 + Tier 2 search, all 10 | ≤ 44 s total (avg 4.4 s/instance) | Node-budgeted; local practice run ≤ ~20 s |
| Fallback reserve (F1 + F2) | ≤ 5 s | Fixed node caps |
| Write 10× `solution.txt` | ≤ 1 s | |
| **Local practice-run target** | **≤ 30 s total; hard local limit 40 s** | Over 40 s → cut node budgets, never extend the wall |

## 8. File layout + byte budget (repo cap 1,048,576)

Target snapshot **≤ 450,000 bytes** (hard internal stop 600,000).

| Path | Budget |
|---|---|
| `main.ts` | ≤ 10,000 |
| `src/bitboard.mjs` | ≤ 16,000 |
| `src/pdb.mjs` | ≤ 12,000 |
| `src/mitm.mjs` | ≤ 10,000 |
| `src/beam.mjs` | ≤ 20,000 |
| `src/verify.mjs` | ≤ 6,000 |
| `src/moves.mjs` | ≤ 8,000 |
| `src/fallback.mjs` | ≤ 10,000 |
| `viewer/index.html` | ≤ 70,000 |
| `screenshots/shot-N.png` (×4) | ≤ 55,000 each |
| `README.md` | ≤ 6,000 |
| `docs/spec.md` (this file) | ≤ 47,000 |
| `docs/session-phase1.md` | ≤ 6,000 |
| `docs/session-build.md` | ≤ 10,000 |
| `LICENSE` | 1,065 (starter-identical MIT; counts 0 if byte-identical — budget it anyway) |
| `.makefun/owner.json` | ≤ 100 |
| `.makefun/freshness.json` | ≤ 500 (written by `init`) |

**Forbidden in the repo:** data/table files (all tables runtime-generated); any kit file; `node_modules`;
keypair, credentials, `.env`; `tools/` (the screenshot script lives outside the repo).
**Submit title:** `Bitboard Zobrist MITM + NISS Domino Beam Solver`.
**GitHub repo (to be created by the coordinator via browser):**
`renimarisca/makefun-rubiks-solver-mitniss` — remote already set; do NOT push before the repo exists.

## 9. Viewer UI + screenshots ("Neo-Brutalist Mathematical Workbench")

Must differ completely from account 1 (dark cyber-telemetry + Three.js WebGL).
This entry: light paper, no WebGL, no Three.js, pure SVG + 2D net.

- Background paper cream `#F6F4EE`; charcoal 2px borders `#18181B`; International Orange `#FF4F00`;
  Cobalt Blue `#2563EB`; font IBM Plex Mono stack (`"IBM Plex Mono", ui-monospace, monospace` —
  no webfont fetch, no external requests; renders identically from `file://`).
- Cube colours (standard): U white `#FFFFFF`, D yellow `#FACC15`, F green `#16A34A`, B blue `#2563EB`,
  R red `#DC2626`, L orange `#EA580C`; sticker gaps show the charcoal border.
- Single self-contained `viewer/index.html` (inline CSS + JS, showcased instance data embedded).
  Views selected by URL hash `#shot1`..`#shot4`.
- **Scorecard header banner:** INPUT SCRAMBLE (the showcased instance's 54-letter `cube.txt`),
  PAR TARGET (`L−2`), SOLUTION LENGTH (HTM), stamp `VERIFIED SOLVED • N MOVES (K UNDER PAR)`
  (or `K OVER PAR` if over — never fake the sign), plus the instance's checker points.
- **Dual Vector SVG Isometric Views:** Front-Up-Right and Back-Down-Left simultaneously
  (together they show all 6 faces); one pair for the scrambled state, one pair for the solved state.
- **2D Unfolded Net, 54 facelets**, laid out as the kit `cube.mjs` header diagram (U on top, L-F-R-B row, D below).
- **Structural Decomposition Ribbon:** colour-bracketed stages from the solver's real stage list (§6),
  e.g. `[Pre-NISS: F U'] → [Domino Beam: R2 D B' L] → [Bridge: U2 R2] → [MITM Hash Hit: D' F2 R2 U' L2 D2]`
  — stage names/moves/lengths come from the run, not from this example.
- **Step-by-step mini-net filmstrip:** one mini 2D net per move (Move 1/N … N/N), each state computed
  by replaying the solution — count of mini-nets must equal the solution length exactly.
- **Results table (all 10):** id, L, par, moves, points, and the total score (from the kit scorer run).
- **Showcased instance:** the best-scoring practice instance after the graded run
  (highest points → shortest solution → lowest id). Record the choice in the session log.
- **Screenshots:** 4 PNGs, 1024×1024, ≤ 55,000 bytes each — `#shot1` full workbench (scorecard +
  isometric + net + ribbon + filmstrip start), `#shot2` isometric + net close view,
  `#shot3` decomposition ribbon + per-stage move lists + stage lengths, `#shot4` full filmstrip.
  Capture with the proven CDP pattern in `~/workspace/makefun-kit/news28-shot.py`, copied to
  `tools/shot.py` OUTSIDE the repo, adapted: drop the `--hatch-webgl-allowed-domains*` flags
  (no WebGL here), add a `#shotN` hash argument, keep the layout probe (no element with
  `scrollHeight > clientHeight + 1`, i.e. no clipped text), print `sha256` + byte size per PNG.
  If a PNG exceeds budget: reduce to 900×900, then quantize — never ship an over-budget screenshot
  by silently dropping it (all 4 are required).
- **Verification (per screenshot, read it back):** open the PNG with `muse.read` (visual check) +
  `python3` size/dimensions check; confirm: scorecard numbers match `scores.json`; stamp text and
  sign correct; filmstrip mini-net count == solution length; net has 54 facelets, colours match the
  replayed states; no clipped/overlapping text; no element outside the 1024×1024 frame.
- **README.md:** title + one-line description + how it works (bitboard, NISS beam, Domino MITM) +
  measured practice score + baseline 564,967 + how to run locally + licence MIT. 3 live
  competition-specific badges (URLs verified from the earlier account-2 mission README — do not guess):
  `https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg`,
  `https://make.fun/badge/rubiks-cube-solver-01-run-20261129/renimarisca/makefun-rubiks-solver-mitniss/rank.svg`,
  `https://make.fun/badge/rubiks-cube-solver-01-run-20261129/renimarisca/makefun-rubiks-solver-mitniss/reward.svg`,
  plus the bounty link https://make.fun/competitions/rubiks-cube-solver-01-run-20261129.

## 10. Separation from account 1 (checklist — the build must satisfy all)

| Feature | Account 1 (@idin-keren) | Account 2 (@reni, THIS entry) |
|---|---|---|
| Paradigm | Kociemba Two-Phase Portfolio IDA* | NISS Beam Search + Bidirectional MITM Hash Table |
| State model | 4× Uint8Array (cp, co, ep, eo) | 128-bit BigInt bitboard + 64-bit Zobrist XOR hash |
| Indexing | Lehmer (8!), base-3 (3^7), kombinadik | Raw bit-shifted masks |
| Phase-2 engine | Coordinate move tables + DFS IDA* | Open-addressed 2^20 Zobrist MITM lookup |
| Code style | ES modules, functional (coords/tables) | OOP classes + flat BigUint64Array ring buffers |
| UI | Dark cyber-telemetry + Three.js WebGL | Light neo-brutalist paper + SVG isometric + net filmstrip |

## 11. Test plan (in order)

1. **Baseline reproduction:** run the kit's `baselines/two-phase/main.ts` on `practice/input/`,
   score with the kit scorer — expect score 564,967, passed 1, answered 10.
2. **G1 — bitboard equivalence:** `src/bitboard.mjs` `apply()` vs kit `cube.mjs` on all 18 moves × 200
   random states (random states from the kit generator's own scramble procedure) + all 10 practice
   cubes: **0 mismatches** in `toFacelets()` after every move. Plus `fromFacelets` round-trip on all
   10 practice cubes.
3. **G2 — init-time gate:** time table init alone (Zobrist + PDBs + corner PDB + MITM + Tier-1) on this
   VM; apply §4 (big PDBs only if ≤ 4 s; else small-PDB triple). Record the number in the session log.
4. **G3 — node-budget calibration:** full practice run locally **≤ 30 s target, ≤ 40 s hard limit** (§7).
5. **G4 — no-clock grep:** `grep -rn "Date\.now\|performance\.now\|Math\.random\|hrtime\|random" main.ts src/`
   must return nothing.
6. **G5 — size gate:** snapshot size ≤ 450,000 target, ≤ 600,000 hard stop.
7. **Practice-set run + replay verification:**
   ```
   mkdir -p /tmp/r2-out1 /tmp/r2-out2 /tmp/r2-scores
   MAKEFUN_INPUT_DIR="$K/practice/input" MAKEFUN_OUTPUT_DIR=/tmp/r2-out1 node main.ts
   MAKEFUN_INPUT_DIR="$K/practice/input" MAKEFUN_OUTPUT_DIR=/tmp/r2-out2 node main.ts
   diff -r /tmp/r2-out1 /tmp/r2-out2            # must be empty (determinism)
   MAKEFUN_OUTPUT_DIR=/tmp/r2-out1 MAKEFUN_REFERENCE_DIR="$K/practice/reference" \
     MAKEFUN_SCORES_DIR=/tmp/r2-scores node "$K/program/scorer/score.ts"
   cat /tmp/r2-scores/scores.json /tmp/r2-scores/checks.json
   ```
   Every `checks.json` row must have `pass: true`. Also: independent replay — for each instance,
   replay `solution.txt` on `cube.txt` with the KIT's `cube.mjs` (a /tmp script, never in the repo)
   and assert `isSolved()`. Repeat the pair a second time (4 runs total).
8. **Timing + memory:** `time` the full practice run; run with `/usr/bin/time -v` and watch
   Maximum resident ≤ ~300 MB (grader 512 MB, no node flags — the grader passes none, so the entry
   must fit the default heap).
9. **Grade-local:** `node cli/makefun.mjs grade-local --kit <kit> --bot <repo> --driver process`
   (docker is NOT installed on this VM). If `--driver process` does not work here, the manual
   double-run + kit scorer procedure above IS the verification; say so honestly in the report and
   do not claim a grade-local run that never happened.
10. **Pre-submit checks:** `node cli/makefun.mjs check --kit <kit> --repo <repo>`; fix every mismatch
    before reporting. Submit itself is the coordinator's job (keypair step) — this build does NOT submit.

## 12. Implementation sequence (ordered — follow it)

1. After 19:00 WIB 29 Nov, new session → `git init` → `init --license MIT` (empty repo)
   → starter files except LICENSE → `.makefun/owner.json` → first commit (reference docs as-is).
2. Re-author this spec in the new session's own words → commit.
3. `src/moves.mjs` + `src/bitboard.mjs` → **gate G1**.
4. `src/pdb.mjs` + `src/mitm.mjs` → **gate G2** (init-time measurement, §4 decision recorded).
5. `src/beam.mjs` (Tier 1 + Tier 2) + `src/verify.mjs` + `src/fallback.mjs` → practice run (§11.7),
   replay verification, per-instance lengths recorded.
6. `main.ts` → full practice run → determinism double-run → timing/size gates (G3, G5).
7. Tune fixed budgets only (never the clock) until acceptance (§2) is met; re-verify after each tune.
8. Viewer + 4 screenshots (§9) → read-back verification → README (badges §9).
9. `check` → `grade-local` (or manual §11.7/§11.9 note) → report numbers to parent → submit (parent owns keypair step).

## 13. Risks (the biggest ones)

1. **60-second wall vs. table-init + beam cost.** The 2^23/2^25 PDB BFS and a W=5,000 beam over 10
   instances on 1 grader CPU may not fit in 60 s; a timeout scores zero on everything. Mitigations,
   in order: the §4 measurement gate (small-PDB triple default); fixed node budgets calibrated to a
   ≤ 30 s local run (2× headroom); init-once-shared tables; flat-buffer beam frontier; the fallback
   ladder's fixed caps. If the full practice run cannot be brought under 40 s locally, cut beam
   width/depth before cutting correctness — and escalate to the parent rather than submitting a
   timeout risk.
2. **Solution length vs. par.** `par` is 2 below the scramble length and optimal is typically near it,
   so most instances will land at par+2..par+4 (17–19 moves). The reward depends on the beam
   actually finding 17–18s, not 20–22s — and a single Zobrist false positive or NISS bookkeeping bug
   that slips past verification would zero that instance. Mitigations: replay-verify every candidate;
   algebraic cancellation after assembly; keep the best verified solution per instance and never
   overwrite it with a longer one; the F1/F2 fallback ladder guarantees a solved answer.
3. **Determinism trap.** Any clock/random/order dependence = unranked, even with a perfect score.
   Mitigated by §2 + the grep gate + the double-run diff.
4. **Repo-size / tie-break drag.** Screenshots + viewer + docs consume ~300 KB of the 1 MiB cap and
   cost tie-break position while earning no score. Mitigated by the §8 budgets; never exceed 600 KB.
5. **Node 22 vs local Node 24.** Non-erasable TS syntax or a Node-24-only API would fail on the grader
   while passing locally. Mitigated by: `.mjs` solver modules (no stripping), erasable-only `main.ts`.
6. **Scored-set variance.** The final set is a fresh drand draw; a practice score of 750k could be
   ~720k or ~780k on the scored set. Nothing to do about it except maximise the practice margin and
   keep every instance solved.
7. **Opening-time trap.** Repo/`init`/build session before 19:00 WIB 29 Nov would violate the
   "new repository after opening / new session at or after opening" rules. This build session started
   after 19:00 WIB; `git init`/`init`/first commit are all post-open (anchor round 34383651).

## 14. Kit provenance (for the record)

- Kit tarball: `~/workspace/makefun-kit/rubiks-cube-solver-01-run-20261129-kit/kit.tar.gz`
  (16,624,813 bytes; `kit.json` bundle_sha256
  `72619c6d96e980b9113ccd1e3a72f34077ee79675714f4146b4b303c750c778b`).
- GNU `tar -xzf` on this VM failed with `unexpected EOF`; Python `tarfile` extracted all 47 members.
  Scratch extraction: `~/workspace/.tmp/rubiks-kit-2/rubiks-cube-solver-01-run-20261129-kit/`.
- **Never extract into the work dir. Never copy kit files into the repo.**
- Local toolchain: `node v24.22.1` only; **no `docker`**; grader is **Node 22.23.4**.
  Chrome for screenshots: `/opt/meta-chromium/chrome`.
- Reference files read: `starter/main.ts`, `baselines/two-phase/main.ts` (+ its `cube.mjs`, the same
  file as the subject/checker cube), `program/scorer/{score.ts,checker/check.mjs,checker/cube.mjs}`,
  `program/generator/subject/{cube.mjs,generate.mjs}`, `rules/instance.yaml`,
  `practice/reference/manifest.json`, `competition.yaml`, `RULES.txt`, `kit.json`,
  `~/workspace/makefun-kit/aragon-rubiks-solver-20261129.md` (APPROACH 2),
  `~/workspace/makefun-kit/news28-shot.py` (CDP screenshot pattern).
  The baseline's `twophase.mjs` was NOT read in this build session (account-1 separation: account 1's
  approach lives there in spirit; all search tables in this repo are built by BFS from this repo's own
  move tables at runtime).

---

*Spec re-authored post-open, 29 Nov 2026 ~19:15 WIB. Sources: kit files listed in §14; Aragon APPROACH 2;
baseline practice score measured on this VM (564,967). No solver code was written before this file's commit.*
