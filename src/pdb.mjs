// pdb.mjs — BitmaskPDB: admissible distance tables over bit-shifted masks.
//
// Masks (extracted from the BigInts by shift/mask only):
//   flip  (11 bits): edge orientation of slots 0..10 (slot 11 follows by parity)
//   twist (14 bits): corner orientation of slots 0..6, 2 bits each (slot 7 follows mod 3)
//   slice (12 bits): bit i = edge slot i holds an E-slice cubie (8..11); solved = 0xF00
// All tables are BFS-built at runtime in memory from the move tables in moves.mjs.
// No data files, no Lehmer, no kombinadik — table indexes are raw shifted masks.
//
// Tables:
//   small triple (default, always built): flipDist[2048], sliceDist[4096], twistDist[16384]
//   combined (Aragon sizes): flipSliceDist[(slice<<11)|flip] over 2^23,
//                            twistSliceDist[(slice<<14)|twist] over 2^26, packed 4-bit
//                            (32 MB; the index space is 12+14 = 26 bits — see
//                            bfsTwistSlice for the sizing story and the max-distance
//                            measurement that makes packing safe)
//   corner hash PDB: open-addressed 2^16 slots, 13-ply Domino BFS on corners only.
// h = max of the built tables (admissible: each is an exact distance in a relaxed problem).

import { CP18, CO18, EP18, EO18, DOMINO_MOVES, buildZobrist, ZC_INDEX } from './moves.mjs';

export const SLICE_SOLVED = 0xF00;
const UNVISITED = 255;

// --- mask move tables (built once, lazily) ---
let FLIP_MOVE = null, TWIST_MOVE = null, SLICE_MOVE = null;

function buildMaskMoves() {
  if (FLIP_MOVE !== null) return;
  FLIP_MOVE = new Uint16Array(2048 * 18);
  TWIST_MOVE = new Uint16Array(16384 * 18);
  SLICE_MOVE = new Uint16Array(4096 * 18);
  for (let mask = 0; mask < 2048; mask++) {
    const eo = new Uint8Array(12);
    let sum = 0;
    for (let i = 0; i < 11; i++) { eo[i] = (mask >> i) & 1; sum += eo[i]; }
    eo[11] = sum & 1;
    for (let m = 0; m < 18; m++) {
      let nm = 0;
      for (let i = 0; i < 11; i++) if ((eo[EP18[m][i]] + EO18[m][i]) & 1) nm |= (1 << i);
      FLIP_MOVE[mask * 18 + m] = nm;
    }
  }
  for (let mask = 0; mask < 16384; mask++) {
    const co = new Uint8Array(8);
    let sum = 0;
    for (let i = 0; i < 7; i++) { co[i] = (mask >> (2 * i)) & 3; sum += co[i]; }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      let nm = 0;
      for (let i = 0; i < 7; i++) nm |= (((co[CP18[m][i]] + CO18[m][i]) % 3) << (2 * i));
      TWIST_MOVE[mask * 18 + m] = nm;
    }
  }
  for (let mask = 0; mask < 4096; mask++) {
    for (let m = 0; m < 18; m++) {
      let nm = 0;
      for (let i = 0; i < 12; i++) if (mask & (1 << EP18[m][i])) nm |= (1 << i);
      SLICE_MOVE[mask * 18 + m] = nm;
    }
  }
}

function bfsSmall(size, start, moveTable) {
  const dist = new Int8Array(size).fill(-1);
  const q = new Int32Array(size);
  let head = 0, tail = 0;
  dist[start] = 0; q[tail++] = start;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s] + 1;
    const base = s * 18;
    for (let m = 0; m < 18; m++) {
      const ns = moveTable[base + m];
      if (dist[ns] < 0) { dist[ns] = d; q[tail++] = ns; }
    }
  }
  return dist;
}

// BFS over combined (slice, flip): index (slice<<11)|flip, 2^23 entries.
function bfsFlipSlice() {
  const dist = new Uint8Array(1 << 23).fill(UNVISITED);
  const q = new Int32Array(1 << 21);
  let head = 0, tail = 0;
  const start = (SLICE_SOLVED << 11) | 0;
  dist[start] = 0; q[tail++] = start;
  let reached = 1;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s] + 1;
    const slice = s >> 11, flip = s & 0x7FF;
    const fb = flip * 18, sb = slice * 18;
    for (let m = 0; m < 18; m++) {
      const ns = (SLICE_MOVE[sb + m] << 11) | FLIP_MOVE[fb + m];
      if (dist[ns] === UNVISITED) { dist[ns] = d; q[tail++] = ns; reached++; }
    }
  }
  return { dist, reached };
}

// BFS over combined (slice, twist): index (slice<<14)|twist.
// The index space is 2^26 (12-bit slice + 14-bit twist), NOT 2^25 as first written:
// (0xF00<<14) alone is 62,914,560 > 2^25, so the first version's 2^25-entry table read
// out of bounds (undefined >> shift = 0) and invented ghost distance-0 states.
// Stored PACKED, 4-bit nibbles: 2^26 nibbles = 2^25 bytes (32 MB), 0xF = unvisited.
// Packing is safe here: the measured max distance is 9, far below the nibble
// ceiling of 15 (a distance of 16 would overflow a nibble — that was the other
// failure mode considered and ruled out by measurement).
function bfsTwistSlice() {
  const packed = new Uint8Array(1 << 25);
  const get = (i) => (packed[i >> 1] >> ((i & 1) * 4)) & 15;
  const set = (i, v) => { const b = i >> 1; packed[b] = (packed[b] & (0xF0 >> ((i & 1) * 4))) | (v << ((i & 1) * 4)); };
  for (let i = 0; i < packed.length; i++) packed[i] = 0xFF;
  const q = new Int32Array(1 << 21);
  let head = 0, tail = 0;
  const start = (SLICE_SOLVED << 14) | 0;
  set(start, 0); q[tail++] = start;
  let reached = 1;
  while (head < tail) {
    const s = q[head++];
    const d = get(s) + 1;
    const slice = s >> 14, twist = s & 0x3FFF;
    const tb = twist * 18, sb = slice * 18;
    for (let m = 0; m < 18; m++) {
      const ns = (SLICE_MOVE[sb + m] << 14) | TWIST_MOVE[tb + m];
      if (get(ns) === 15) { set(ns, d); q[tail++] = ns; reached++; }
    }
  }
  return { packed, reached };
}

export class BitmaskPDB {
  constructor() {
    this.small = null;      // { flip, slice, twist } Int8Array tables
    this.flipSlice = null;  // Uint8Array(1<<23)
    this.twistSlice = null; // Uint8Array(1<<25), packed nibbles, 0xF = unvisited
    this.cornerHash = null; // { keys: BigUint64Array(65536), dists: Uint8Array(65536) }
    this.useBig = false;
    this.stats = {};
  }

  buildSmall() {
    buildMaskMoves();
    const flip = bfsSmall(2048, 0, FLIP_MOVE);
    const slice = bfsSmall(4096, SLICE_SOLVED, SLICE_MOVE);
    const twist = bfsSmall(16384, 0, TWIST_MOVE);
    this.small = { flip, slice, twist };
    return this.small;
  }

  buildBig() {
    buildMaskMoves();
    const fs = bfsFlipSlice();
    const ts = bfsTwistSlice();
    this.flipSlice = fs.dist;
    this.twistSlice = ts.packed;
    this.useBig = true;
    this.stats.flipSliceReached = fs.reached;
    this.stats.twistSliceReached = ts.reached;
    return this;
  }

  /** Corner hash PDB: open-addressed 2^16 slots, BFS up to 13 ply with Domino moves on corners only. */
  buildCornerHash(maxNodes) {
    const z = buildZobrist();
    const keysHi = new Int32Array(65536);
    const keysLo = new Int32Array(65536);
    const dists = new Uint8Array(65536).fill(255);
    const used = new Uint8Array(65536);
    const cornerHash = (cp, co) => {
      let hi = 0, lo = 0;
      for (let i = 0; i < 8; i++) { const k = ZC_INDEX(cp[i], i, co[i]); hi ^= z.zcHi[k]; lo ^= z.zcLo[k]; }
      return { hi, lo };
    };
    const insert = (hi, lo, d) => {
      let slot = (hi ^ lo) & 0xFFFF;
      while (true) {
        if (!used[slot]) { used[slot] = 1; keysHi[slot] = hi; keysLo[slot] = lo; dists[slot] = d; return true; }
        if (keysHi[slot] === hi && keysLo[slot] === lo) return false;
        slot = (slot + 1) & 0xFFFF;
      }
    };
    // BFS over corner states; queue holds flat cp/co arrays.
    const qcp = [new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7])];
    const qco = [new Uint8Array(8)];
    const qd = [0];
    const root = cornerHash(qcp[0], qco[0]);
    insert(root.hi, root.lo, 0);
    let head = 0, nodes = 1;
    const ncp = new Uint8Array(8), nco = new Uint8Array(8);
    while (head < qd.length && qd[head] < 13 && nodes < maxNodes) {
      const cp = qcp[head], co = qco[head], d = qd[head];
      head++;
      for (const m of DOMINO_MOVES) {
        for (let i = 0; i < 8; i++) { ncp[i] = cp[CP18[m][i]]; nco[i] = (co[CP18[m][i]] + CO18[m][i]) % 3; }
        const h = cornerHash(ncp, nco);
        if (insert(h.hi, h.lo, d + 1)) {
          qcp.push(Uint8Array.from(ncp)); qco.push(Uint8Array.from(nco)); qd.push(d + 1);
          nodes++;
          if (nodes >= maxNodes) break;
        }
      }
    }
    this.cornerHash = { keysHi, keysLo, dists, used, nodes };
    return this.cornerHash;
  }

  /** Corner distance from the corner-only Zobrist halves (hot path: no allocation). */
  cornerDistHiLo(hi, lo) {
    if (this.cornerHash === null) return 0;
    const { keysHi, keysLo, dists, used } = this.cornerHash;
    let slot = (hi ^ lo) & 0xFFFF;
    while (used[slot]) {
      if (keysHi[slot] === hi && keysLo[slot] === lo) return dists[slot];
      slot = (slot + 1) & 0xFFFF;
    }
    return 0; // unknown: no prune (admissible)
  }

  cornerDist(cp, co) {
    if (this.cornerHash === null) return 0;
    const z = buildZobrist();
    let hi = 0, lo = 0;
    for (let i = 0; i < 8; i++) { const k = ZC_INDEX(cp[i], i, co[i]); hi ^= z.zcHi[k]; lo ^= z.zcLo[k]; }
    return this.cornerDistHiLo(hi, lo);
  }

  twistSliceGet(idx) {
    const p = this.twistSlice;
    return (p[idx >> 1] >> ((idx & 1) * 4)) & 15;
  }

  /** Admissible phase-1 heuristic from raw masks. */
  heuristicMasks(flip, twist, slice) {
    if (this.useBig) {
      const a = this.flipSlice[(slice << 11) | flip];
      const b = this.twistSliceGet((slice << 14) | twist);
      // 255 / 15 mean "unreached by BFS" (must not happen for a valid cube);
      // fall back to the small triple rather than overestimate.
      if (a === 255 || b === 15) return this.smallHeuristic(flip, twist, slice);
      return a > b ? a : b;
    }
    return this.smallHeuristic(flip, twist, slice);
  }

  smallHeuristic(flip, twist, slice) {
    const s = this.small;
    let h = s.flip[flip];
    if (s.slice[slice] > h) h = s.slice[slice];
    if (s.twist[twist] > h) h = s.twist[twist];
    return h;
  }

  heuristic(cube) {
    return this.heuristicMasks(cube.flipMask(), cube.twistMask(), cube.sliceMask());
  }
}
