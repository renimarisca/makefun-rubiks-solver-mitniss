// main.ts — thin orchestrator (erasable-syntax TypeScript only; the solver lives in src/*.mjs).
// Reads MAKEFUN_INPUT_DIR (default /input), solves each cube, writes /output/<id>/solution.txt.
// Tables are built once here and shared across all 10 instances. One bad instance never
// aborts the other nine: per-instance try/catch writes '\n' for that instance and continues.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BitboardCube } from './src/bitboard.mjs';
import { BitmaskPDB } from './src/pdb.mjs';
import { buildMitmTable } from './src/mitm.mjs';
import { DominoBeamSolver } from './src/beam.mjs';
import { fallbackSolve } from './src/fallback.mjs';
import { DOMINO_MOVES, formatMoves } from './src/moves.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const pdb = new BitmaskPDB();
pdb.buildSmall();
pdb.buildBig();
pdb.buildCornerHash(500000);
const g0 = buildMitmTable([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], 5);
const dom = buildMitmTable(DOMINO_MOVES, 7);
const solver = new DominoBeamSolver(pdb, dom.table, g0.table);

for (const id of readdirSync(I).sort()) {
  try {
    const cube = BitboardCube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    let res = solver.solve(cube);
    // The fallback ladder (F1/F2) runs ONLY when the beam found nothing: on the
    // practice set the beam solves 10/10, and the fallback's F2 phase-2 IDA* costs
    // ~20 s per instance for solutions no shorter than the beam's — running it
    // after a solved beam would blow the 60 s wall (measured: 3m57s for 10
    // instances with the fallback always on). Never trade a timeout for a move.
    if (res === null) {
      const fb = fallbackSolve(cube, pdb, solver, {});
      if (fb !== null) res = fb;
    }
    const moves = res === null ? [] : res.moves;
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), (moves.length ? formatMoves(moves) : '') + '\n');
  } catch (e) {
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), '\n');
  }
}
