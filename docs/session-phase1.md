# Session record — Phase 1 (DESIGN/SPEC), account 2 Rubik's solver

**Date:** 29 Nov 2026, ~15:50–16:05 WIB (08:50–09:05 UTC). **Session:** spec-only; no solver code written.
**Work dir:** `~/workspace/makefun-rubiks-2/` (only `docs/` created this phase).
**Deliverable:** `docs/spec.md` (46.6 KB).

## What was read (all verified from the kit, not summaries)

- Kit tarball `~/workspace/makefun-kit/rubiks-cube-solver-01-run-20261129-kit/kit.tar.gz`
  (16,624,813 B). GNU `tar -xzf` failed with `unexpected EOF`; Python `tarfile` extracted all
  47 members cleanly (gzip stream verified: 49,868,288 B, eof=True). Scratch extraction:
  `~/workspace/.tmp/rubiks-kit-2/rubiks-cube-solver-01-run-20261129-kit/` (48 MB).
- `starter/main.ts`, `baselines/two-phase/{main.ts,twophase.mjs,cube.mjs}`,
  `program/scorer/{score.ts,checker/check.mjs,checker/cube.mjs}`,
  `program/generator/subject/{cube.mjs,generate.mjs}`, `rules/instance.yaml`,
  `practice/reference/manifest.json`, `competition.yaml`, `RULES.txt` (lines 1–266+), `kit.json`,
  `~/workspace/makefun-kit/aragon-rubiks-solver-20261129.md` (APPROACH 2 only — not re-consulted),
  `~/workspace/makefun-kit/news28-shot.py` (CDP screenshot pattern).
- `~/workspace/makefun-rubiks-1/` was **not read or touched** (account 1's dir, forbidden).

## What was measured (this VM, Node v24.22.1)

- House baseline two-phase 1.0.0 on the practice set: solutions of
  21, 22, 22, 22, 22, 22, 22, 22, 22, 21 moves; 4.2 s for 10 instances.
- Kit scorer on baseline outputs: **score 564,967** (`passed: 1, answered: 10`).
  Per-instance points: 555.6 / 571.9 / 524.0 / 524.0 / 623.1 / 524.0 / 524.0 / 571.9 / 623.1 / 608.2.
  Raw outputs kept at `/tmp/rubiks-base-out/`, scores at `/tmp/rubiks-base-scores/`.
- Scoring table computed exactly from `200 + 800·min(1, par/moves)²` for moves 14–22 × par 14/15/16
  (in spec §2). Practice pars: 14×5, 15×3, 16×2.

## Decisions recorded in the spec

- **Dossier verdict: NO dossier / buildDossier / vendor/makefun-game.ts.** Zero hits outside the CLI's
  generic code; zero hits for screenshot/badge/dossier in `competition.yaml`/`RULES.txt`. The
  program/v1 contract is the starter contract: `main.ts` writes only `solution.txt` files.
- **Approach unchanged:** Aragon APPROACH 2 (Bitboard Zobrist MITM + NISS Domino Beam). Spec additions
  flagged as such: the F1/F2 fallback ladder (guaranteed-solve floor) and the PDB measurement gate
  (small-PDB triple default, big 2^23/2^25 tables only if build ≤ 4 s locally).
- **Modules:** thin `main.ts` (erasable TS only) + plain-JS `.mjs` solver modules (the baseline's own
  pattern). No kit files copied into the repo.
- **Expected practice score (honest): ~707,000–800,000** at Aragon's 17–18.5 moves; floor ~633,000
  at a 20-move average; below-baseline risk if fallbacks dominate.
- **README badge URLs NOT verified** — implementation must resolve them from the competition page/CLI,
  never guess.
- **Toolchain gaps found:** only Node v24.22.1 on this VM (`/usr/bin/node`); **no `docker`** (grade-local
  `--driver docker` unavailable — try `--driver process`, else manual double-run + kit scorer);
  grader runs Node 22.23.4.
- **Timing gate:** competition opens 29 Nov 12:00 UTC = **19:00 WIB**. This spec session began before
  opening. Implementation MUST start as a new session at/after 19:00 WIB and `git init`/`init`/first
  commit only after 19:00 WIB.

## Open items for the implementation phase

1. Resolve README badge URLs from the competition page/CLI (§0 item 3 of spec).
2. Run gates G1–G5 in order (§9.2); record PDB init-time measurement for the §4.1 decision.
3. Confirm grade-local driver availability (`--driver process` vs manual procedure).
4. Pick the showcased instance from the graded practice run (best score → shortest → lowest id).
5. Keep snapshot ≤ 450,000 B target (≤ 600,000 hard stop); spec.md itself is 46,563 B (budget updated).
6. Parent/orchestrator owns the keypair + submit step; never print/copy keypair2.
