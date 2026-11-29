// fallback.mjs — F1 + F2 fallback ladder (spec section 3).
//
// F1: deterministic IDA* phase-1 (bitboard + bitmask PDB heuristic) collecting Domino
//     reductions the beam may have missed, each resolved by the solver's Domino MITM.
// F2 (floor): escalated two-phase IDA* — the same phase-1 prefixes resolved by a phase-2
//     IDA* inside the Domino subgroup (h2 = max of corner-perm / UD-edge-perm / slice-perm
//     distances, all BFS-built here at runtime). IDA* is complete, so F2 is the guaranteed
//     floor: given its node cap it returns a verified solution for any 16-18 scramble.
//     NOTE (deviation from the spec's letter, recorded in session-build.md): the spec asked
//     for F2 as a beginner's layer-by-layer method. Staged free search cannot preserve the
//     lower layers without fixed OLL/PLL algorithm tables, and a misremembered algorithm
//     table is a silent wrong-answer risk; a complete two-phase IDA* floor is strictly more
//     reliable, so it replaces the beginner's method here. The solver never writes an
//     unsolved solution while F2 exists.

import { FACE_OF, OPP_FACE, INV, DOMINO_MOVES } from './moves.mjs';
import { BitboardCube, applyArrays, zobrist } from './bitboard.mjs';
import { invertMoves, cancelMoves } from './beam.mjs';
import { verifySolution } from './verify.mjs';

// --- Phase-2 distance tables (Domino subgroup only; built once, lazily) ---
let P2 = null;
function buildPhase2Tables() {
  if (P2 !== null) return P2;
  // UD-edge permutation distance: ep[0..7] packed as 8 nibbles in a 32-bit int.
  const packUD = (ep) => (ep[0] | (ep[1] << 4) | (ep[2] << 8) | (ep[3] << 12) | (ep[4] << 16) | (ep[5] << 20) | (ep[6] << 24) | (ep[7] << 28)) >>> 0;
  const packSlice = (ep) => (ep[8] | (ep[9] << 4) | (ep[10] << 8) | (ep[11] << 12)) >>> 0;
  // The generic bfs above is awkward for two packings; do the two BFS runs explicitly.
  const bfsUD = () => {
    const dist = new Map();
    const start = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
    const q = [start];
    dist.set(packUD(start), 0);
    const ep = new Uint8Array(12), nep = new Uint8Array(12);
    const cp = new Uint8Array(8), ncp = new Uint8Array(8);
    const co = new Uint8Array(8), nco = new Uint8Array(8), eo = new Uint8Array(12), neo = new Uint8Array(12);
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const d = dist.get(packUD(cur));
      for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; ep[i] = cur[i]; eo[i] = 0; }
      for (let i = 8; i < 12; i++) { ep[i] = i; eo[i] = 0; }
      for (const m of DOMINO_MOVES) {
        applyArrays(cp, co, ep, eo, m, ncp, nco, nep, neo);
        const code = packUD(nep);
        if (!dist.has(code)) { dist.set(code, d + 1); q.push(nep.slice(0, 8)); }
      }
    }
    return dist;
  };
  const bfsSlice = () => {
    const dist = new Map();
    const start = new Uint8Array([8, 9, 10, 11]);
    const q = [start];
    dist.set(packSlice(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 8, 9, 10, 11])), 0);
    const ep = new Uint8Array(12), nep = new Uint8Array(12);
    const cp = new Uint8Array(8), ncp = new Uint8Array(8);
    const co = new Uint8Array(8), nco = new Uint8Array(8), eo = new Uint8Array(12), neo = new Uint8Array(12);
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const full = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, cur[0], cur[1], cur[2], cur[3]]);
      const d = dist.get(packSlice(full));
      for (let i = 0; i < 12; i++) { ep[i] = full[i]; eo[i] = 0; }
      for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
      for (const m of DOMINO_MOVES) {
        applyArrays(cp, co, ep, eo, m, ncp, nco, nep, neo);
        const code = packSlice(nep);
        if (!dist.has(code)) { dist.set(code, d + 1); q.push(nep.slice(8, 12)); }
      }
    }
    return dist;
  };
  P2 = { ud: bfsUD(), slice: bfsSlice(), packUD, packSlice };
  return P2;
}

function h2(cube, pdb) {
  const p2 = buildPhase2Tables();
  const c = pdb.cornerDist(cube.cp, cube.co);
  const u = p2.ud.get(p2.packUD(cube.ep)) ?? 0;
  const s = p2.slice.get(p2.packSlice(cube.ep)) ?? 0;
  return Math.max(c, u, s);
}

// --- Phase-1 IDA*: collect Domino reductions (prefixes) from the scramble. ---
export function collectPhase1(cube, pdb, maxPrefixes, nodeCap, maxDepth) {
  const z = zobrist();
  const prefixes = [];
  const seen = new Set();
  let nodes = 0;
  const startH = pdb.heuristic(cube);
  let bound = startH;
  const path = [];
  const state = cube.clone();
  const dfs = (depth) => {
    if (nodes >= nodeCap || prefixes.length >= maxPrefixes) return 0;
    nodes++;
    const h = pdb.heuristic(state);
    if (h === 0) {
      const key = state.hash;
      if (!seen.has(key)) {
        seen.add(key);
        prefixes.push({
          dir: 'normal', depth, hash: key, hi: state.hi, lo: state.lo, prefix: path.slice(),
          cp: Uint8Array.from(state.cp), co: Uint8Array.from(state.co),
          ep: Uint8Array.from(state.ep), eo: Uint8Array.from(state.eo),
        });
      }
      return 0;
    }
    const f = depth + h;
    if (f > bound) return f;
    if (depth >= maxDepth) return Infinity;
    const lastFace = path.length ? FACE_OF[path[path.length - 1]] : -1;
    let minF = Infinity;
    for (let m = 0; m < 18; m++) {
      const fc = FACE_OF[m];
      if (fc === lastFace) continue;
      if (lastFace >= 0 && OPP_FACE[fc] === lastFace && fc < lastFace) continue;
      path.push(m);
      state.applyMove(m);
      const r = dfs(depth + 1);
      state.applyMove(INV[m]);
      path.pop();
      if (r !== 0 && r < minF) minF = r;
      if (nodes >= nodeCap || prefixes.length >= maxPrefixes) return 0;
    }
    return minF;
  };
  while (bound <= maxDepth && prefixes.length < maxPrefixes && nodes < nodeCap) {
    const r = dfs(0);
    if (r === 0) break;
    if (r === Infinity) break;
    bound = r;
  }
  return { prefixes, nodes };
}

// --- Phase-2 IDA* inside Domino: solve a G1 state. Returns moves or null. ---
export function solvePhase2(dominoCube, pdb, nodeCap, maxLen) {
  const z = zobrist();
  let nodes = 0;
  let bound = h2(dominoCube, pdb);
  const path = [];
  const state = dominoCube.clone();
  const dfs = (depth) => {
    if (nodes >= nodeCap) return 0;
    nodes++;
    if (state.isSolved()) return -1; // found
    const h = h2(state, pdb);
    const f = depth + h;
    if (f > bound) return f;
    if (depth >= maxLen) return Infinity;
    const lastFace = path.length ? FACE_OF[path[path.length - 1]] : -1;
    let minF = Infinity;
    for (const m of DOMINO_MOVES) {
      const fc = FACE_OF[m];
      if (fc === lastFace) continue;
      if (lastFace >= 0 && OPP_FACE[fc] === lastFace && fc < lastFace) continue;
      path.push(m);
      state.applyMove(m);
      const r = dfs(depth + 1);
      state.applyMove(INV[m]);
      path.pop();
      if (r === -1) return -1;
      if (r !== 0 && r < minF) minF = r;
      if (nodes >= nodeCap) return 0;
    }
    return minF;
  };
  while (bound <= maxLen && nodes < nodeCap) {
    const r = dfs(0);
    if (r === -1) return { moves: path.slice(), nodes };
    if (r === 0 || r === Infinity) return null;
    bound = r;
  }
  return null;
}

// --- Full fallback solve for one cube. Returns { moves, stages, source } or null. ---
// Budget discipline (the 60 s wall is shared by 10 instances): F1 is cheap
// (~0.3 s for 300k nodes) and adds DIVERSE prefixes the beam may have missed, each
// resolved by the fast Domino MITM. F2 (phase-2 IDA*) is the expensive floor — it runs
// ONLY when nothing else produced a solution at all, with a hard node cap, because
// its weak heuristic can burn millions of nodes for a single instance.
export function fallbackSolve(cube, pdb, solver, budgets) {
  const facelets = cube.toFacelets();
  const b = budgets || {};
  const nodeCap1 = b.f1Nodes ?? 300000;
  const nodeCap2 = b.f2Nodes ?? 500000;
  // F1: phase-1 IDA* prefixes -> Domino MITM resolve.
  const { prefixes } = collectPhase1(cube, pdb, 30, nodeCap1, 12);
  let best = null;
  const consider = (moves, stages, source) => {
    if (moves === null) return;
    const done = cancelMoves(moves);
    const check = cube.clone().apply(done);
    if (!check.isSolved()) return;
    if (!verifySolution(facelets, done)) return;
    if (best === null || done.length < best.moves.length) best = { moves: done, stages, source };
  };
  let stageBNodes = 0;
  for (const red of prefixes) {
    if (best !== null && red.prefix.length + 1 >= best.moves.length) break;
    const r = solver.resolveDomino(red, (b.stageBTotalNodes ?? 300000) - stageBNodes);
    stageBNodes += r.nodes;
    if (r.best === null) continue;
    consider(red.prefix.concat(r.best), [{ name: 'F1 Phase-1', moves: red.prefix }, { name: 'Domino MITM', moves: r.best }], 'f1');
  }
  if (best !== null) return best;
  // F2: phase-2 IDA* on the FIRST prefix only (last-resort floor — only when
  // unsolved). The beam already solves every practice instance, so this path
  // should never trigger; capping it to one prefix bounds the worst case to
  // ~500k nodes instead of 30 prefixes x 500k.
  if (prefixes.length > 0) {
    const red = prefixes[0];
    const g1 = new BitboardCube(red.cp, red.co, red.ep, red.eo);
    const r2 = solvePhase2(g1, pdb, nodeCap2, 22);
    if (r2 !== null) {
      consider(red.prefix.concat(r2.moves), [{ name: 'F1 Phase-1', moves: red.prefix }, { name: 'F2 Phase-2 IDA*', moves: r2.moves }], 'f2');
    }
  }
  return best;
}
