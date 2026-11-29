// mitm.mjs — MitmTable: open-addressed Zobrist hash tables, built once by BFS from solved.
//
// One implementation, two instances: the Tier-1 G0 table (depth 5, all 18 moves) and the
// Domino MITM table (depth 7, the 10 Domino moves). Layout: 2^20 slots, keys stored as
// two Int32Arrays (hi/lo halves of the 64-bit Zobrist key), vals BigUint64Array, linear
// probing, slot = (hi ^ lo) & 0xFFFFF, first insert wins (BFS order, so the stored path
// is a shortest generating path in the move set). The halves keep the hot loops free of
// BigInt allocations: a BigInt XOR allocates per operation, ~25 us per DFS node.
// Value packing: bits 0..3 = length (<= 7), then 5 bits per move (moves are 0..17),
// move i at bits 4+5*i. The stored path GENERATES the table state from solved.
// A hash hit is only a candidate: callers must replay-verify before accepting (see beam.mjs).

import { AFF_C, AFF_E } from './moves.mjs';
import { applyArrays, zobrist } from './bitboard.mjs';

export const MITM_SLOTS = 1 << 20;
export const MITM_MASK = MITM_SLOTS - 1;

export function packMoves(moves) {
  // 5 bits per move (moves are 0..17) + 4-bit length, in a BigInt (7*5+4 = 39 bits).
  let v = BigInt(moves.length & 15);
  for (let i = 0; i < moves.length; i++) v |= (BigInt(moves[i] & 31) << BigInt(4 + 5 * i));
  return v;
}
export function unpackMoves(packed) {
  const p = BigInt(packed);
  const n = Number(p & 15n);
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = Number((p >> BigInt(4 + 5 * i)) & 31n);
  return out;
}

export class MitmTable {
  constructor() {
    this.keysHi = new Int32Array(MITM_SLOTS);
    this.keysLo = new Int32Array(MITM_SLOTS);
    this.vals = new BigUint64Array(MITM_SLOTS); // packed paths (BigInt, 5 bits/move)
    this.used = new Uint8Array(MITM_SLOTS);
    this.count = 0;
  }

  insert(hi, lo, packed) {
    let slot = (hi ^ lo) & MITM_MASK;
    while (true) {
      if (!this.used[slot]) {
        this.used[slot] = 1; this.keysHi[slot] = hi; this.keysLo[slot] = lo; this.vals[slot] = packed;
        this.count++;
        return true;
      }
      if (this.keysHi[slot] === hi && this.keysLo[slot] === lo) return false; // first insert wins
      slot = (slot + 1) & MITM_MASK;
    }
  }

  lookup(hi, lo) {
    let slot = (hi ^ lo) & MITM_MASK;
    while (this.used[slot]) {
      if (this.keysHi[slot] === hi && this.keysLo[slot] === lo) return this.vals[slot];
      slot = (slot + 1) & MITM_MASK;
    }
    return -1n;
  }
}

/**
 * BFS from the solved state over `moves` to `maxDepth`, inserting every reached state
 * (with its generating path) into a fresh MitmTable. Flat buffers, FIFO queue, fixed
 * move order — fully deterministic. Returns { table, states, maxDepthReached }.
 */
export function buildMitmTable(moves, maxDepth) {
  const z = zobrist();
  const table = new MitmTable();
  // Flat state buffers, grown by doubling. Each state id owns 8+8+12+12 bytes + hash halves + packed path + depth.
  let cap = 4096;
  let cpB = new Uint8Array(cap * 8), coB = new Uint8Array(cap * 8);
  let epB = new Uint8Array(cap * 12), eoB = new Uint8Array(cap * 12);
  let hiB = new Int32Array(cap), loB = new Int32Array(cap);
  let packedB = new BigUint64Array(cap), depthB = new Uint8Array(cap);
  const grow = () => {
    const ncap = cap * 2;
    const ncp = new Uint8Array(ncap * 8); ncp.set(cpB); cpB = ncp;
    const nco = new Uint8Array(ncap * 8); nco.set(coB); coB = nco;
    const nep = new Uint8Array(ncap * 12); nep.set(epB); epB = nep;
    const neo = new Uint8Array(ncap * 12); neo.set(eoB); eoB = neo;
    const nhi = new Int32Array(ncap); nhi.set(hiB); hiB = nhi;
    const nlo = new Int32Array(ncap); nlo.set(loB); loB = nlo;
    const npk = new BigUint64Array(ncap); npk.set(packedB); packedB = npk;
    const nd = new Uint8Array(ncap); nd.set(depthB); depthB = nd;
    cap = ncap;
  };
  let n = 0;
  const add = (cp, co, ep, eo, hi, lo, packed, depth) => {
    if (n >= cap) grow();
    cpB.set(cp, n * 8); coB.set(co, n * 8);
    epB.set(ep, n * 12); eoB.set(eo, n * 12);
    hiB[n] = hi; loB[n] = lo; packedB[n] = packed; depthB[n] = depth;
    return n++;
  };
  const solvedCp = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
  const solvedCo = new Uint8Array(8);
  const solvedEp = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const solvedEo = new Uint8Array(12);
  // Solved hash halves: XOR of the identity piece keys.
  let solvedHi = 0, solvedLo = 0;
  for (let i = 0; i < 8; i++) { const k = (i * 8 + i) * 3 + 0; solvedHi ^= z.zcHi[k]; solvedLo ^= z.zcLo[k]; }
  for (let i = 0; i < 12; i++) { const k = (i * 12 + i) * 2 + 0; solvedHi ^= z.zeHi[k]; solvedLo ^= z.zeLo[k]; }
  const root = add(solvedCp, solvedCo, solvedEp, solvedEo, solvedHi, solvedLo, 0n, 0);
  table.insert(solvedHi, solvedLo, packMoves([]));
  // BFS queue of state ids (FIFO array with head pointer).
  const queue = [root];
  let head = 0;
  const tcp = new Uint8Array(8), tco = new Uint8Array(8), tep = new Uint8Array(12), teo = new Uint8Array(12);
  const ocp = new Uint8Array(8), oco = new Uint8Array(8), oep = new Uint8Array(12), oeo = new Uint8Array(12);
  let maxDepthReached = 0;
  while (head < queue.length) {
    const id = queue[head++];
    const d = depthB[id];
    if (d >= maxDepth) continue;
    const parentPacked = packedB[id];
    for (let i = 0; i < 8; i++) { tcp[i] = cpB[id * 8 + i]; tco[i] = coB[id * 8 + i]; }
    for (let i = 0; i < 12; i++) { tep[i] = epB[id * 12 + i]; teo[i] = eoB[id * 12 + i]; }
    const h0hi = hiB[id], h0lo = loB[id];
    for (const m of moves) {
      applyArrays(tcp, tco, tep, teo, m, ocp, oco, oep, oeo);
      // Incremental hash halves: XOR out old / in new for the affected pieces only.
      let hi = h0hi, lo = h0lo;
      for (const i of AFF_C[m]) {
        const a = (tcp[i] * 8 + i) * 3 + tco[i], b = (ocp[i] * 8 + i) * 3 + oco[i];
        hi ^= z.zcHi[a] ^ z.zcHi[b]; lo ^= z.zcLo[a] ^ z.zcLo[b];
      }
      for (const i of AFF_E[m]) {
        const a = (tep[i] * 12 + i) * 2 + teo[i], b = (oep[i] * 12 + i) * 2 + oeo[i];
        hi ^= z.zeHi[a] ^ z.zeHi[b]; lo ^= z.zeLo[a] ^ z.zeLo[b];
      }
      // Child packed path = parent path + move m appended (arithmetic, no allocation).
      const childPacked = ((parentPacked & ~15n) | BigInt(d + 1)) | (BigInt(m) << BigInt(4 + 5 * d));
      if (table.insert(hi, lo, childPacked)) {
        const cid = add(ocp, oco, oep, oeo, hi, lo, childPacked, d + 1);
        queue.push(cid);
        if (d + 1 > maxDepthReached) maxDepthReached = d + 1;
      }
    }
  }
  return { table, states: table.count, maxDepthReached };
}
