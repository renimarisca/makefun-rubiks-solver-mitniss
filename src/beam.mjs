// beam.mjs — DominoBeamSolver: Tier 1 MITM horizon + NISS beam search -> Domino MITM.
//
// Two directions are searched (NISS):
//  - normal: beam from the scramble S; a reduction is a prefix A with A.S in the Domino
//    subgroup; solving that Domino state by D gives the full solution A then D.
//  - inverse: beam from the inverse scramble S^-1; a reduction is a sequence B with
//    B.S^-1 = U in Domino; let D solve U (D.U = solved); the full solution is the
//    inverse of D followed by the inverse of B. (Check: D^-1 applied to S gives U.S = B,
//    then B^-1 undoes it.)
// Stage B resolves a Domino state by DFS (depth <= 5) probing the Domino MITM table:
// a hit at DFS depth j with table generating path t gives D = [dfs moves] + inverse(t).
// Every candidate is algebraically cancelled and replay-verified before it counts.

import { FACE_OF, OPP_FACE, INV, DOMINO_MOVES, mergeSameFace, CP18, CO18, EP18, EO18, AFF_C, AFF_E } from './moves.mjs';
import { BitboardCube, applyArrays, zobrist } from './bitboard.mjs';
import { unpackMoves } from './mitm.mjs';
import { verifySolution } from './verify.mjs';

export const DEFAULT_BUDGETS = {
  beamWidth: 5000,
  beamWidthLate: 15000,
  beamDepth: 11,
  reductionsPerDirection: 5000,
  tier1Nodes: 50000,
  tier1Depth: 7,
  stageBDepth: 5,
  stageBNodesPerReduction: 20000,
  stageBTotalNodes: 600000,
};

/**
 * Fixed-size open-addressed set of (hi, lo) hash pairs, in typed arrays.
 * The beam used to dedup with Map<hi, Set<lo>> — ~100 bytes per candidate, which
 * blew the 512 MB budget (peak RSS 558 MB). This set is 5 MB total, reused across
 * levels, and probed with plain integer ops. 2^19 slots; the beam's widest level
 * holds ~270k candidates, load ~0.5.
 */
class HashPairSet {
  constructor() {
    this.slots = 1 << 19;
    this.mask = this.slots - 1;
    this.hi = new Int32Array(this.slots);
    this.lo = new Int32Array(this.slots);
    this.used = new Uint8Array(this.slots);
  }
  clear() { this.used.fill(0); }
  /** Adds the pair; returns false when it was already present. */
  add(hi, lo) {
    let s = ((hi * 31) ^ lo) & this.mask;
    while (this.used[s]) {
      if (this.hi[s] === hi && this.lo[s] === lo) return false;
      s = (s + 1) & this.mask;
    }
    this.used[s] = 1; this.hi[s] = hi; this.lo[s] = lo;
    return true;
  }
}

/** Merge consecutive same-face moves (stack-based); returns the shortened list. */
export function cancelMoves(moves) {
  const out = [];
  for (const m of moves) {
    const top = out.length ? out[out.length - 1] : -1;
    if (top >= 0 && FACE_OF[top] === FACE_OF[m]) {
      const merged = mergeSameFace(top, m);
      if (merged === -1) out.pop();
      else out[out.length - 1] = merged;
    } else out.push(m);
  }
  return out;
}

export function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[i] = INV[moves[moves.length - 1 - i]];
  return out;
}

function masksOf(cp, co, ep, eo) {
  let flip = 0, twist = 0, slice = 0;
  for (let i = 0; i < 11; i++) if (eo[i]) flip |= (1 << i);
  for (let i = 0; i < 7; i++) twist |= (co[i] << (2 * i));
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) slice |= (1 << i);
  return { flip, twist, slice };
}

export class DominoBeamSolver {
  constructor(pdb, dominoTable, tier1Table, budgets) {
    this.pdb = pdb;
    this.dominoTable = dominoTable;
    this.tier1Table = tier1Table;
    this.b = { ...DEFAULT_BUDGETS, ...(budgets || {}) };
    const z = zobrist();
    let hi = 0, lo = 0;
    for (let i = 0; i < 8; i++) { const k = (i * 8 + i) * 3 + 0; hi ^= z.zcHi[k]; lo ^= z.zcLo[k]; }
    for (let i = 0; i < 12; i++) { const k = (i * 12 + i) * 2 + 0; hi ^= z.zeHi[k]; lo ^= z.zeLo[k]; }
    this.solvedHi = hi;
    this.solvedLo = lo;
  }

  // --- Tier 1: capped DFS from the scramble, probing the depth-5 table. ---
  tier1(cube) {
    const table = this.tier1Table;
    if (!table) return null;
    let nodes = 0;
    const limit = this.b.tier1Nodes;
    const maxDepth = this.b.tier1Depth;
    const path = [];
    const start = cube.clone();
    const dfs = (state, depth) => {
      if (nodes >= limit) return null;
      nodes++;
      const packed = table.lookup(state.hi, state.lo);
      if (packed >= 0n) {
        const t = unpackMoves(packed);
        return cancelMoves(path.concat(invertMoves(t)));
      }
      if (depth >= maxDepth) return null;
      const lastFace = path.length ? FACE_OF[path[path.length - 1]] : -1;
      for (let m = 0; m < 18; m++) {
        const f = FACE_OF[m];
        if (f === lastFace) continue;
        if (lastFace >= 0 && OPP_FACE[f] === lastFace && f < lastFace) continue;
        path.push(m);
        state.applyMove(m);
        const r = dfs(state, depth + 1);
        state.applyMove(INV[m]);
        path.pop();
        if (r !== null) return r;
        if (nodes >= limit) return null;
      }
      return null;
    };
    const moves = dfs(start, 0);
    if (moves === null) return null;
    if (!verifySolution(cube.toFacelets(), moves)) return null;
    return { moves, stages: [{ name: 'Tier-1 MITM', moves }], source: 'tier1', nodes };
  }

  // --- Beam in one direction. Returns { reductions, solvedPrefix, stats }. ---
  runBeam(startCube, dir) {
    const B = this.b;
    const pdb = this.pdb;
    const W = B.beamWidth;
    const reductions = [];
    const redSeenHi = new Map(); // hi -> Set<lo>, dedup reductions without BigInt keys
    let solvedPrefix = null;
    let expansions = 0;
    // Per-level storage (kept for path reconstruction).
    const levels = [];
    const mkLevel = (count) => ({
      cp: new Uint8Array(count * 8), co: new Uint8Array(count * 8),
      ep: new Uint8Array(count * 12), eo: new Uint8Array(count * 12),
      hi: new Int32Array(count), lo: new Int32Array(count),
      parent: new Int32Array(count),
      move: new Uint8Array(count), h: new Uint8Array(count), count,
    });
    // Level 0: the start state.
    let cur = mkLevel(1);
    cur.cp.set(startCube.cp, 0); cur.co.set(startCube.co, 0);
    cur.ep.set(startCube.ep, 0); cur.eo.set(startCube.eo, 0);
    cur.hi[0] = startCube.hi; cur.lo[0] = startCube.lo; cur.parent[0] = -1; cur.move[0] = 255;
    const m0 = masksOf(startCube.cp, startCube.co, startCube.ep, startCube.eo);
    cur.h[0] = pdb.heuristicMasks(m0.flip, m0.twist, m0.slice);
    levels.push(cur);
    if (startCube.isSolved()) return { reductions, solvedPrefix: [], stats: { expansions } };
    // Candidate buffers (reused per level). Capacity must cover the widest level
    // (see the width schedule below) x 18 moves.
    const maxW = B.beamWidthLate;
    const cap = maxW * 18 + 16;
    const cCp = new Uint8Array(cap * 8), cCo = new Uint8Array(cap * 8);
    const cEp = new Uint8Array(cap * 12), cEo = new Uint8Array(cap * 12);
    const cHi = new Int32Array(cap), cLo = new Int32Array(cap), cH = new Uint8Array(cap);
    const cParent = new Int32Array(cap), cMove = new Uint8Array(cap);
    const tcp = new Uint8Array(8), tco = new Uint8Array(8), tep = new Uint8Array(12), teo = new Uint8Array(12);
    const z = zobrist();
    const seen = new HashPairSet();
    for (let depth = 1; depth <= B.beamDepth; depth++) {
      // Width schedule: the reductions that matter are found at depths 10-11 (the
      // true phase-1 distance is ~10, not the heuristic's 7), and a short Domino
      // tail is a needle in a haystack — the more G1 states the last levels
      // generate, the better the best tail. So the last two levels run wide.
      const Wd = depth >= 10 ? B.beamWidthLate : W;
      const prev = levels[levels.length - 1];
      let nc = 0;
      for (let s = 0; s < prev.count; s++) {
        const lastMove = prev.move[s];
        const lastFace = lastMove === 255 ? -1 : FACE_OF[lastMove];
        for (let i = 0; i < 8; i++) { tcp[i] = prev.cp[s * 8 + i]; tco[i] = prev.co[s * 8 + i]; }
        for (let i = 0; i < 12; i++) { tep[i] = prev.ep[s * 12 + i]; teo[i] = prev.eo[s * 12 + i]; }
        const h0hi = prev.hi[s], h0lo = prev.lo[s];
        for (let m = 0; m < 18; m++) {
          const f = FACE_OF[m];
          if (f === lastFace) continue;
          if (lastFace >= 0 && OPP_FACE[f] === lastFace && f < lastFace) continue;
          // Apply move m inline into the candidate slot (no subarray allocation).
          const o8 = nc * 8, o12 = nc * 12;
          const CP = CP18[m], CO = CO18[m], EP = EP18[m], EO = EO18[m];
          for (let i = 0; i < 8; i++) { cCp[o8 + i] = tcp[CP[i]]; cCo[o8 + i] = (tco[CP[i]] + CO[i]) % 3; }
          for (let i = 0; i < 12; i++) { cEp[o12 + i] = tep[EP[i]]; cEo[o12 + i] = (teo[EP[i]] + EO[i]) % 2; }
          // Incremental Zobrist delta as two 32-bit halves (Number XORs, no allocation).
          // Only the 4 affected corners + 4 affected edges can change (AFF_C/AFF_E).
          let hi = h0hi, lo = h0lo;
          for (const i of AFF_C[m]) {
            const a = (tcp[i] * 8 + i) * 3 + tco[i], b = (cCp[o8 + i] * 8 + i) * 3 + cCo[o8 + i];
            hi ^= z.zcHi[a] ^ z.zcHi[b]; lo ^= z.zcLo[a] ^ z.zcLo[b];
          }
          for (const i of AFF_E[m]) {
            const a = (tep[i] * 12 + i) * 2 + teo[i], b = (cEp[o12 + i] * 12 + i) * 2 + cEo[o12 + i];
            hi ^= z.zeHi[a] ^ z.zeHi[b]; lo ^= z.zeLo[a] ^ z.zeLo[b];
          }
          let flip = 0, twist = 0, slice = 0;
          for (let i = 0; i < 11; i++) if (cEo[o12 + i]) flip |= (1 << i);
          for (let i = 0; i < 7; i++) twist |= (cCo[o8 + i] << (2 * i));
          for (let i = 0; i < 12; i++) if (cEp[o12 + i] >= 8) slice |= (1 << i);
          cHi[nc] = hi; cLo[nc] = lo;
          cH[nc] = pdb.heuristicMasks(flip, twist, slice);
          cParent[nc] = s;
          cMove[nc] = m;
          nc++;
          expansions++;
        }
      }
      if (nc === 0) break;
      // Bucket candidates by h, dedup by (hi, lo) (keep first), take the best Wd.
      const buckets = new Map();
      seen.clear();
      for (let i = 0; i < nc; i++) {
        if (!seen.add(cHi[i], cLo[i])) continue;
        const hv = cH[i];
        let bk = buckets.get(hv);
        if (!bk) { bk = []; buckets.set(hv, bk); }
        bk.push(i);
      }
      const next = mkLevel(Math.min(Wd, nc));
      let filled = 0;
      const hValues = [...buckets.keys()].sort((a, b) => a - b);
      for (const hv of hValues) {
        if (filled >= Wd) break;
        const bk = buckets.get(hv);
        bk.sort((a, b) => (cHi[a] - cHi[b]) || (cLo[a] - cLo[b]));
        for (const i of bk) {
          if (filled >= Wd) break;
          const o = filled++;
          next.cp.set(cCp.subarray(i * 8, i * 8 + 8), o * 8);
          next.co.set(cCo.subarray(i * 8, i * 8 + 8), o * 8);
          next.ep.set(cEp.subarray(i * 12, i * 12 + 12), o * 12);
          next.eo.set(cEo.subarray(i * 12, i * 12 + 12), o * 12);
          next.hi[o] = cHi[i]; next.lo[o] = cLo[i];
          next.parent[o] = cParent[i];
          next.move[o] = cMove[i];
          next.h[o] = cH[i];
        }
      }
      next.count = filled;
      levels.push(next);
      cur = next;
      // Collect reductions at EVERY depth: the beam used to stop at 300 reductions
      // (reached around depth 7-8), so it never saw the depth 9-11 reductions whose
      // Domino tails are shortest. solve() ranks all of them by (prefix + cornerLB)
      // and the stage-B budget limits how many get tried.
      for (let s = 0; s < filled; s++) {
        if (cur.hi[s] === this.solvedHi && cur.lo[s] === this.solvedLo) {
          solvedPrefix = this.reconstructPath(levels, levels.length - 1, s);
          return { reductions, solvedPrefix, stats: { expansions } };
        }
        if (cur.h[s] === 0 && reductions.length < B.reductionsPerDirection) {
          const hi = cur.hi[s], lo = cur.lo[s];
          let set = redSeenHi.get(hi);
          if (!set) { set = new Set(); redSeenHi.set(hi, set); }
          if (!set.has(lo)) {
            set.add(lo);
            const prefix = this.reconstructPath(levels, levels.length - 1, s);
            reductions.push({
              dir, depth, hi, lo, prefix,
              cp: Uint8Array.from(cur.cp.subarray(s * 8, s * 8 + 8)),
              co: Uint8Array.from(cur.co.subarray(s * 8, s * 8 + 8)),
              ep: Uint8Array.from(cur.ep.subarray(s * 12, s * 12 + 12)),
              eo: Uint8Array.from(cur.eo.subarray(s * 12, s * 12 + 12)),
            });
          }
        }
      }
    }
    return { reductions, solvedPrefix, stats: { expansions } };
  }

  reconstructPath(levels, levelIdx, stateIdx) {
    const path = [];
    let li = levelIdx, si = stateIdx;
    while (li > 0) {
      path.push(levels[li].move[si]);
      si = levels[li].parent[si];
      li--;
    }
    path.reverse();
    return path;
  }

  // --- Stage B: DFS in Domino moves from a Domino state, probing the MITM table. ---
  // The full Zobrist hash (hi, lo) and the corner-only hash (chi, clo) are both
  // maintained incrementally as 32-bit halves — no BigInt in the DFS hot loop.
  // Child moves are tried in order of increasing corner distance (greedy): a short
  // Domino tail is found in far fewer nodes than with the fixed move order, because
  // the corner PDB points the DFS at the goal. The order is a fixed total order
  // (cornerDist, then move index), so the search stays deterministic.
  resolveDomino(red, budgetLeft) {
    const B = this.b;
    const table = this.dominoTable;
    const pdb = this.pdb;
    let nodes = 0;
    let best = null; // { d, len }
    const cap = Math.min(B.stageBNodesPerReduction, budgetLeft);
    const cp = red.cp, co = red.co, ep = red.ep, eo = red.eo;
    const z = zobrist();
    // Corner-only hash of the reduction state (for the corner-PDB prune).
    let chi0 = 0, clo0 = 0;
    for (let i = 0; i < 8; i++) { const k = (cp[i] * 8 + i) * 3 + co[i]; chi0 ^= z.zcHi[k]; clo0 ^= z.zcLo[k]; }
    const path = [];
    // Per-depth scratch arrays: a child DFS must never overwrite its parent's state.
    // Each depth owns 10 preallocated child slots (one per Domino move) plus 10
    // preallocated kid descriptors, so the greedy ordering below allocates nothing
    // per node (the old version built a fresh array + 10 objects per DFS node and
    // that churn grew the heap by ~40 MB across the 10 instances).
    const scratch = [];
    for (let d = 0; d <= B.stageBDepth; d++) {
      const kids = [];
      const kdesc = [];
      for (let j = 0; j < 10; j++) {
        kids.push({ cp: new Uint8Array(8), co: new Uint8Array(8), ep: new Uint8Array(12), eo: new Uint8Array(12) });
        kdesc.push({ m: 0, hi: 0, lo: 0, chi: 0, clo: 0, cd: 0, slot: null });
      }
      scratch.push({ tcp: new Uint8Array(8), tco: new Uint8Array(8), tep: new Uint8Array(12), teo: new Uint8Array(12), kids, kdesc });
    }
    const dfs = (cCp, cCo, cEp, cEo, hi, lo, chi, clo, depth) => {
      if (nodes >= cap) return;
      nodes++;
      const packed = table.lookup(hi, lo);
      if (packed >= 0n) {
        const t = unpackMoves(packed);
        const d = path.concat(invertMoves(t));
        if (best === null || d.length < best.d.length) best = { d, len: d.length };
        if (best.len <= 6) return; // very good already; stop this branch
      }
      if (depth >= B.stageBDepth) return;
      // A deeper hit needs at least one more move; it cannot beat the best if
      // path.length + 1 is already >= best length.
      if (best !== null && path.length + 1 >= best.len) return;
      const depthLeft = B.stageBDepth - depth;
      // Corner-PDB prune: corner distance must fit in depthLeft + 7 (the table's reach).
      if (pdb.cornerHash !== null && pdb.cornerDistHiLo(chi, clo) > depthLeft + 7) return;
      const lastFace = path.length ? FACE_OF[path[path.length - 1]] : -1;
      const sc = scratch[depth];
      // Build the child list with their hashes + corner distances, then try the
      // most promising (lowest corner distance) first. Child states and descriptors
      // live in the preallocated per-depth slots, so this allocates nothing per node.
      const kdesc = sc.kdesc;
      let nk = 0;
      for (const m of DOMINO_MOVES) {
        const f = FACE_OF[m];
        if (f === lastFace) continue;
        if (lastFace >= 0 && OPP_FACE[f] === lastFace && f < lastFace) continue;
        for (let i = 0; i < 8; i++) { sc.tcp[i] = cCp[i]; sc.tco[i] = cCo[i]; }
        for (let i = 0; i < 12; i++) { sc.tep[i] = cEp[i]; sc.teo[i] = cEo[i]; }
        const slot = sc.kids[nk];
        applyArrays(sc.tcp, sc.tco, sc.tep, sc.teo, m, slot.cp, slot.co, slot.ep, slot.eo);
        // Hash deltas over the affected pieces only (AFF_C/AFF_E).
        let nhi = hi, nlo = lo, nchi = chi, nclo = clo;
        for (const i of AFF_C[m]) {
          const a = (sc.tcp[i] * 8 + i) * 3 + sc.tco[i], b = (slot.cp[i] * 8 + i) * 3 + slot.co[i];
          nhi ^= z.zcHi[a] ^ z.zcHi[b]; nlo ^= z.zcLo[a] ^ z.zcLo[b];
          nchi ^= z.zcHi[a] ^ z.zcHi[b]; nclo ^= z.zcLo[a] ^ z.zcLo[b];
        }
        for (const i of AFF_E[m]) {
          const a = (sc.tep[i] * 12 + i) * 2 + sc.teo[i], b = (slot.ep[i] * 12 + i) * 2 + slot.eo[i];
          nhi ^= z.zeHi[a] ^ z.zeHi[b]; nlo ^= z.zeLo[a] ^ z.zeLo[b];
        }
        const k = kdesc[nk];
        k.m = m; k.hi = nhi; k.lo = nlo; k.chi = nchi; k.clo = nclo; k.slot = slot;
        k.cd = pdb.cornerHash !== null ? pdb.cornerDistHiLo(nchi, nclo) : 0;
        nk++;
      }
      // Sort the descriptor array in place; unfilled entries get cd 999 so they
      // sort last and are never iterated (only the first nk are live).
      for (let j = nk; j < 10; j++) kdesc[j].cd = 999;
      kdesc.sort((a, b) => (a.cd - b.cd) || (a.m - b.m));
      for (let j = 0; j < nk; j++) {
        const k = kdesc[j];
        path.push(k.m);
        dfs(k.slot.cp, k.slot.co, k.slot.ep, k.slot.eo, k.hi, k.lo, k.chi, k.clo, depth + 1);
        path.pop();
        if (nodes >= cap) return;
        if (best !== null && best.len <= 6) return;
      }
    };
    dfs(cp, co, ep, eo, red.hi, red.lo, chi0, clo0, 0);
    return { best: best === null ? null : best.d, nodes };
  }

  // --- Full solve for one cube. Returns { moves, stages, source } or null. ---
  solve(cube) {
    const facelets = cube.toFacelets();
    // Tier 1 first (cheap insurance).
    const t1 = this.tier1(cube);
    if (t1 !== null) return { ...t1, facelets };
    // NISS beam, both directions.
    const normal = this.runBeam(cube, 'normal');
    if (normal.solvedPrefix !== null) {
      const moves = cancelMoves(normal.solvedPrefix);
      if (verifySolution(facelets, moves)) {
        return { moves, stages: [{ name: 'NISS Beam', moves: normal.solvedPrefix }], source: 'beam-solved', facelets };
      }
    }
    const inverse = this.runBeam(cube.inverseState(), 'inverse');
    if (inverse.solvedPrefix !== null) {
      const moves = cancelMoves(invertMoves(inverse.solvedPrefix));
      if (verifySolution(facelets, moves)) {
        return { moves, stages: [{ name: 'Inverse Beam', moves: invertMoves(inverse.solvedPrefix) }], source: 'beam-solved', facelets };
      }
    }
    // Collect reductions from both directions, most promising first: a reduction's
    // total cannot beat prefixLen + cornerDist (a lower bound on the Domino tail),
    // so sorting by that bound surfaces the short solutions first regardless of
    // which beam tie-break kept which 300 reductions.
    const all = normal.reductions.concat(inverse.reductions);
    for (const red of all) red.cornerLB = this.pdb.cornerDist(red.cp, red.co);
    all.sort((a, b) => ((a.prefix.length + a.cornerLB) - (b.prefix.length + b.cornerLB)) || (a.prefix.length - b.prefix.length) || (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0) || (a.hi - b.hi) || (a.lo - b.lo));
    let best = null; // { moves, stages, source }
    let stageBNodes = 0;
    const totalBudget = this.b.stageBTotalNodes;
    for (const red of all) {
      if (best !== null && red.prefix.length + red.cornerLB >= best.moves.length) break; // cannot improve
      if (stageBNodes >= totalBudget) break;
      const r = this.resolveDomino(red, totalBudget - stageBNodes);
      stageBNodes += r.nodes;
      if (r.best === null) continue;
      let moves, stages;
      if (red.dir === 'normal') {
        moves = cancelMoves(red.prefix.concat(r.best));
        stages = [{ name: 'NISS Beam', moves: red.prefix }, { name: 'Domino MITM', moves: r.best }];
      } else {
        const dInv = invertMoves(r.best);
        const bInv = invertMoves(red.prefix);
        moves = cancelMoves(dInv.concat(bInv));
        stages = [{ name: 'Domino MITM', moves: dInv }, { name: 'Inverse Beam', moves: bInv }];
      }
      // Replay-verify on the bitboard AND the independent implementation.
      const check = cube.clone().apply(moves);
      if (!check.isSolved()) continue;
      if (!verifySolution(facelets, moves)) continue;
      if (best === null || moves.length < best.moves.length) {
        best = { moves, stages, source: 'beam+mitm' };
      }
    }
    if (best !== null) return { ...best, facelets, stats: { expansions: normal.stats.expansions + inverse.stats.expansions, stageBNodes } };
    return null;
  }
}
