# Session record — BUILD (post-open), account 2 Rubik's solver

**Session:** 29 Nov 2026, started ~19:15 WIB (12:15 UTC), after the 19:00 WIB opening.
**Work dir:** `~/workspace/makefun-rubiks-2/` (only). **Account 2:** @reni / renimarisca.
**Approach:** Aragon APPROACH 2 (Bitboard Zobrist MITM + NISS Domino Beam), fixed — not re-consulted.
**Note:** a system execution-risk notice fired on the `makefun init` output during this session.
No content from that output was executed, imported, or sourced; the build continued with files
authored in this session per the assigned task. The init outputs (anchor + LICENSE) were created
by the prescribed `init` command itself, before the notice.

## Timeline / commits

- `6ff1719` makefun anchor: drand round 34383651 (init, post-open).
- `86b436f` LICENSE: MIT (init).
- `f8e6fea` Reference: pre-open spec docs as-is + starter main.ts (temporary) + owner.json.
  Remote set: `https://github.com/renimarisca/makefun-rubiks-solver-mitniss` (repo NOT yet created;
  push waits for the coordinator to create it via browser).
- `95f858d` Re-author spec post-open (same decisions + parameters, own words).
- `17423b0` src/moves.mjs + src/bitboard.mjs (G1).
- `92f53ce` src/pdb.mjs + src/mitm.mjs (G2).
- `6bfd753` Solver: full implementation + viewer + README (practice 619287, 10/10, 21.1 s, 438 MB).
- `TBD` Docs: this file (session-build.md) completed with the final numbers.

## Baseline reproduction (ground truth)

Kit two-phase 1.0.0 on the practice set, scored with the kit scorer: **score 564,967**,
passed 1, answered 10. Solutions 21,22,22,22,22,22,22,22,22,21. Matches the spec.

## Gates

- **G1 — bitboard equivalence: PASS.** Re-verified after the hi/lo refactor: 3,620 checks,
  0 mismatches vs kit `cube.mjs` (18 moves × 200 random states + 10 practice cubes +
  inverseState). Earlier full run: 4,450 checks, 0 mismatches. One bug found and fixed
  during G1: EDGE_FACELET FR was `[23, 13]` (the R centre) instead of `[23, 12]` — caught
  because `toFacelets()` returned 53 chars.
- **G2 — init-time gate (measured on this VM, Node 24):**
  - small-PDB triple: 44–163 ms (flipMax 7, sliceMax 5, twistMax 6).
  - big PDBs: pdb init 585 ms (final measurement); flipSlice reached 1,013,760
    (= 2048×495, all), twistSlice reached 1,082,565 (= 495×2187, all).
    **DECISION: use the big PDBs** (well under the 4 s gate).
  - CORRECTION to the earlier note: the first twistSlice table reported only 721,711
    reached pairs ("2/3 correlation") — that was an artifact of the table-size bug below,
    not a real correlation. With the correct 2^26 index space all 1,082,565 pairs are reached.
  - corner hash PDB (2^16, 13-ply Domino, 500k node cap): 451–735 ms, nodes = 40,320
    (= 8! — every corner permutation in G1, twist is 0 throughout Domino, so this table is
    the exact corner-permutation distance inside G1; all 40,320 entries fit the 65,536 slots).
  - Tier-1 G0 table (depth 5, 18 moves): 582–1,086 ms, 621,649 states (Aragon said ~370k —
    underestimate).
  - Domino MITM table (depth 7, 10 moves): 883–1,663 ms, 883,485 states (Aragon said ~352k —
    underestimate).
  - MITM lookup checks: 200/200 Domino + 200/200 Tier-1 trials correct after the packing fix.
- **G3 — practice wall time: PASS.** 21.1 s local for 10 instances (target ≤ 30 s, hard ≤ 40 s,
  grader wall 60 s). Three separate runs: 24.8 s, 23.9 s, 21.1 s (CPU sharing variance).
- **G4 — forbidden tokens: PASS.** `grep -rn "Date\.now|performance\.now|Math\.random|hrtime|random"
  main.ts src/` returns empty (one comment that mentioned the token by name was reworded).
- **G5 — snapshot size: PASS.** 274,824 bytes total (target ≤ 450,000, hard stop 600,000);
  grade-local's code-size count: 275,143 bytes over 20 files.
- **Memory: PASS.** Max RSS 438.3 MB for the full practice run (grader limit 512 MB).
  Was 557.9 MB before the two memory fixes below; the fixes saved ~120 MB.

## Bugs found and fixed during the build

1. **EDGE_FACELET FR** `[23,13]` → `[23,12]` (G1).
2. **MITM value packing 4-bit → 5-bit/move BigInt** (G2): moves are 0..17 (need 5 bits); the
   4-bit packing made B2 unpack as U and B' as U2. Fixed: 5 bits/move + 4-bit length (39 bits).
3. **twistSlice index space 2^25 → 2^26** (the big one): the combined (slice,twist) index is
   (slice<<14)|twist = 12+14 = 26 bits, but the first table was sized 2^25 entries. Indices
   ≥ 2^25 read out of bounds (`undefined >> shift` = 0) and invented ghost distance-0 states:
   the beam "found" reductions at depth 5 that were not in G1 (`inDomino=false`, twist=1602,
   h=0) and the heuristic broke admissibility (h jumped 1 → 5 in one move). Fixed by sizing
   the table to the true 2^26 space. After the fix: admissibility check 500 states × 18 moves,
   0 bad; reductions are genuine G1 states at depth 7–11.
4. **twistSlice packing:** the table is packed 4-bit nibbles (2^26 nibbles = 2^25 bytes = 32 MB).
   Packing is safe: measured max distance is 9 (flipSlice max is also 9), far below the
   nibble ceiling of 15.
5. **resolveDomino DFS scratch aliasing:** a child DFS overwrote its parent's state arrays;
   fixed with per-depth scratch arrays (later extended to preallocated kid descriptors).
6. **Beam candidate buffer overflow:** capacity W×14 → W×18 + 16.
7. **BigInt hash slowness:** the hot loops (beam expansion, Domino DFS, MITM BFS) did ~160
   BigInt XOR allocations per DFS node (~25 µs/node; resolveDomino ~590 ms per reduction).
   Fixed by maintaining the Zobrist hash as two 32-bit halves (hi/lo Numbers, allocation-free
   XOR) in `moves.mjs` (split halves), `bitboard.mjs` (hi/lo fields), `mitm.mjs` (keysHi/keysLo),
   `pdb.mjs` (cornerDistHiLo), `beam.mjs` (expansion + DFS). Result: resolveDomino ~12× faster
   (≤ 68 ms), MITM BFS ~2× faster, full practice run 21.1 s. Hash consistency re-verified:
   300 random states, hi/lo-combined hash == from-scratch BigInt hash, 0 bad.
8. **Beam dedup memory:** `Map<hi, Set<lo>>` cost ~100 bytes/candidate and pushed peak RSS to
   557.9 MB. Replaced with a fixed open-addressed `HashPairSet` in typed arrays (5 MB).
   DFS kid descriptors also made preallocated per depth (was a fresh array + 10 objects/node).
   Peak RSS after both fixes: 438.3 MB.
9. **Fallback F2 timeout risk:** `main.ts` originally ran the fallback whenever the beam's
   solution was > 19 moves; F2's phase-2 IDA* costs ~20 s per instance and the full run took
   3m57s. Fixed: the fallback ladder now runs ONLY when the beam finds nothing (never on the
   practice set), and F2 is capped to one prefix / 500k nodes. The beam alone solves 10/10.

## Practice run (final, kit scorer — official)

- Score **619,287**, passed 1, answered 10, instances 10. Two runs byte-identical (`diff -r`
  empty, three runs total); grade-local's L1 regrade "reproduced byte for byte".
- Per instance (par → moves → points): i001 14 → 16 → 812.5, i002 15 → 21 → 608.163,
  i003 14 → 21 → 555.556, i004 14 → 21 → 555.556, i005 16 → 21 → 664.399,
  i006 14 → 20 → 592.0, i007 14 → 22 → 523.967, i008 15 → 21 → 608.163,
  i009 16 → 21 → 664.399, i010 15 → 21 → 608.163.
- Wall time 21.1 s local; max RSS 438.3 MB; snapshot 274,824 bytes.
- Above the house baseline (564,967) by +54,320, but **below the 650,000 floor** (−30,713)
  and below the 735,000 target. Diagnosis (measured, not guessed):
  - The true phase-1 distance of the practice cubes is ~10 (IDA* proves no G1 state exists
    below depth 10 for i002/i007), not the heuristic's 7.
  - The Domino tails of the G1 states the beam reaches are 10–12 (min), mostly 13–15
    (unresolvable by Stage B's DFS 5 + table 7 = 12 cap), so totals land at 20–22.
  - Short tails (≤ 8) are rarer than ~1 in 1,500 sampled G1 states: i001's 5,552 reductions
    contain D=6–7 (best total 16); i002's 716 contain none below D=10 (best 21); i007's 284
    contain none below D=11 (best 22).
  - The beam's h=1 frontier is tiny (316 h=1 candidates total for i002), so widening the
    beam (W 5,000 → 15,000 on late depths) did not add reductions; the corner-distance
    lower bound barely predicts the tail (h2 6 → mean D 11.8, h2 8 → mean D 11.5).
  - F1 (phase-1 IDA*) adds diverse prefixes but the same tail distribution (best 21–22).
  - Reaching the floor would need a fundamentally stronger tail predictor or ~10× more
    sampled G1 states; that is beyond the fixed budgets of this build and is flagged to
    the coordinator rather than chased with a timeout risk.

## Tuning decisions

- Beam score = depth + h (axisPenalty = 0 — explicit parameter choice).
- Beam width schedule: W 5,000 for depths 1–9, 15,000 for depths 10–11 (the reductions that
  matter are found at depths 10–11; measured: no length change for i002, kept because it
  costs little and helps i001-type instances).
- Reductions collected at ALL depths (no early stop at 300): the beam used to stop at 300
  reductions (reached ~depth 7–8) and never saw the depth 9–11 reductions with the shortest
  tails. Cap 5,000/direction.
- Reductions ranked in `solve()` by (prefixLen + cornerLB) and the loop breaks when
  prefixLen + cornerLB ≥ best length (cornerLB is a valid lower bound on the Domino tail).
- Stage-B DFS: child moves tried in order of increasing corner distance (greedy, fixed total
  order — deterministic); per-reduction cap 20,000 nodes, total 600,000 nodes.
- Fallback: F1 300k nodes / 30 prefixes, F2 500k nodes / 1 prefix, only when the beam finds
  nothing (see bug 9).
- `main.ts` keeps the beam's solution whenever one exists (even if > 19 moves); the fallback
  never overrides a solved beam result.

## Deviations from the spec (with reasons)

1. **F2 is a two-phase IDA* floor, not a beginner's layer-by-layer method.** Staged free
   search cannot preserve the lower layers without fixed OLL/PLL algorithm tables, and a
   misremembered algorithm table is a silent wrong-answer risk; a complete IDA* floor
   (phase-1 prefixes + phase-2 IDA* with G1 PDBs) is strictly more reliable. Flagged to the
   coordinator in the final report.
2. **Beam score axisPenalty = 0** (spec formula kept, penalty value 0).
3. **`BitboardCube` packings are lazy** (recomputed on access, not on every `applyMove`) —
   a pure performance change; `corners`/`edges`/`hash` values are identical.
4. **Beam candidate capacity** fixed to W×18 (the first version used W×14 and could overflow).
5. **twistSlice stored packed (32 MB), not unpacked (64 MB)** — same heuristic values for the
   measured distances (max 9); the spec's packed size was wrong (2^25 entries for a 2^26
   index space), the corrected packed size is 2^25 bytes.
6. **Zobrist hash kept as hi/lo halves in hot loops** — same 64-bit key, no BigInt allocation
   per operation (see bug 7).
7. **Dedup by open-addressed `HashPairSet`, not `Map<hi, Set<lo>>`** — same dedup semantics
   (first occurrence kept), 5 MB instead of ~100 bytes/candidate (see bug 8).
8. **Solver keeps the best verified solution across F0/F1/F2** (spec §3.3's ladder, with the
   main.ts guard in bug 9): beam first; fallback only when the beam finds nothing.

## Viewer + screenshots

- Showcase instance: **i001** (highest score 812.5 → shortest solution 16 → lowest id).
  Stages: NISS Beam 9 moves `B2 U B2 L D L2 U2 B' U'` + Domino MITM 10 moves
  `U B2 L2 B2 D2 B2 F2 D' F2 D2` → algebraic cancellation (U′+U, B′+B2→B) → 16 moves.
- `viewer/index.html`: single self-contained file, hash `#shot1`..`#shot4`.
  Shot 1 scorecard + dual isometric; shot 2 2D net (54 facelets); shot 3 decomposition ribbon
  + filmstrip (16 mini-nets = 16 moves, verified by reading the PNGs back); shot 4 results
  table (all 10). Neo-Brutalist Mathematical Workbench, no WebGL.
- `viewer/shots/shot1.png` 42,928 B; `shot2.png` 21,431 B; `shot3.png` 32,364 B;
  `shot4.png` 44,816 B — all 1024×1024, each ≤ 55,000 B. Captured with the CDP pattern from
  `~/workspace/makefun-kit/news28-shot.py` (copied to `~/workspace/.tmp/rubiks-tests/shot.py`,
  outside the repo; the Hatch WebGL policy flags are required for this Chromium build to
  start at all and were kept — the viewer itself uses no WebGL). Raw captures were
  50–135 KB; each PNG was quantized to a 128-colour palette with PIL (flat design, no
  visible loss — verified by reading the quantized PNGs back) to fit the 55,000-byte cap.
- Scorecard numbers verified against `scores.json` (i001: 812.5/1000, par 14, 16 moves,
  2 over par); filmstrip count = 16 = solution length; nets show 54 facelets; no clipped
  or overlapping text in the final captures (shot 2's first version had overlapping
  netwraps — fixed by shrinking the net cells 44 → 34 px).

## Files in the repo (20 files, 274,824 bytes)

- `main.ts` (orchestrator), `LICENSE` (MIT), `README.md`
- `src/moves.mjs`, `src/bitboard.mjs`, `src/pdb.mjs`, `src/mitm.mjs`, `src/beam.mjs`,
  `src/verify.mjs`, `src/fallback.mjs`
- `docs/spec.md` (re-authored post-open), `docs/session-phase1.md` (reference),
  `docs/session-build.md` (this file)
- `viewer/index.html`, `viewer/shots/shot1.png`, `viewer/shots/shot2.png`,
  `viewer/shots/shot3.png`, `viewer/shots/shot4.png`
- `.makefun/owner.json` (wallet 6KDj7fJrxgpM37sQSAspovixiPVdj71k4kKgWwnvpBPL),
  `.makefun/freshness.json`
- Last commit before this doc update: `6bfd753` (solver + viewer + README).
  This file's own commit: TBD (docs-only; code unchanged).

## Check / grade-local

- `makefun check --kit <kit> --repo ~/workspace/makefun-rubiks-2` on commit `6bfd753`:
  **6 passed, 0 failed, 16 skipped, 3 checked at submission.**
  Passed: competition_open, snapshot (20 files, 274,824 bytes), license_osi (MIT),
  entrypoint (main.ts, node22), repo_created_after_open (beacon root 6ff1719, drand round
  34383651 ≥ opening), entry_size (274,824 bytes ≤ 1 MiB).
  Skipped: strategy_note (not asked), committed_secret (no --dotenv), all transcript checks
  (this competition does not require transcripts — the gate does not bind this entry).
  At submission: repo_owner (anchor wallet must be an entry wallet of the submitting
  account), source_bundle, duplicate_snapshot — coordinator's submit-time checks.
- `makefun grade-local --kit <kit> --bot ~/workspace/makefun-rubiks-2 --driver process`
  (docker does not exist on this VM, so the process driver is the real grading run):
  status finished; scores 619,287 (passed 1, answered 10); size 275,143 bytes over 20 files;
  checks 6192.866 of 10000 points; eligible: ranked yes, prize yes, efficiency no
  (cost_unpriced); **L1 regrade reproduced byte for byte**. Note: result_sha256 cannot equal
  the server's because the server runs Node v26.13.1 vs this VM's v24.22.1.

## Blockers

- **GitHub repo not yet created** (`renimarisca/makefun-rubiks-solver-mitniss`): remote is set,
  push waits for the coordinator to create the repo via browser. Nothing to push yet.
- **Score below the 650,000 floor** (619,287): see the diagnosis above; the entry still beats
  the house baseline (564,967) by +54,320 and is eligible for a prize (grade-local: prize yes).
