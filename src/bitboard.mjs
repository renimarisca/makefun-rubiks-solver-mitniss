// bitboard.mjs — BitboardCube: the state model.
//
// State = 3 BigInts (corners 64-bit, edges 64-bit, Zobrist hash 64-bit), carried alongside
// small typed arrays (cp/co/ep/eo) that the hot loop mutates. Packing:
//   corners: byte i = (orientation << 3) | cubieId   (8 bytes)
//   edges:   5-bit slot i = (orientation << 4) | cubieId  (12 slots)
// The hash is maintained incrementally: a move touches 4 corners + 4 edges, so the delta is
// 8 XORs of (old key ^ new key). No Lehmer / base-3 / kombinadik indexing anywhere in this model.

import {
  CP18, CO18, EP18, EO18, AFF_C, AFF_E, CORNER_FACELET, EDGE_FACELET,
  CORNER_COLOR, EDGE_COLOR, FACES, MOVE_NAMES, INV, buildZobrist,
  ZC_INDEX, ZE_INDEX, SOLVED_FACELETS,
} from './moves.mjs';

let ZOB = null;
export function zobrist() {
  if (ZOB === null) ZOB = buildZobrist();
  return ZOB;
}

/** Apply move m to cubie arrays (in-place into the out arrays, which may alias the inputs only via temp copies). */
export function applyArrays(cp, co, ep, eo, m, ocp, oco, oep, oeo) {
  const CP = CP18[m], CO = CO18[m], EP = EP18[m], EO = EO18[m];
  for (let i = 0; i < 8; i++) { ocp[i] = cp[CP[i]]; oco[i] = (co[CP[i]] + CO[i]) % 3; }
  for (let i = 0; i < 12; i++) { oep[i] = ep[EP[i]]; oeo[i] = (eo[EP[i]] + EO[i]) % 2; }
}

function packCorners(cp, co) {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt((co[i] << 3) | cp[i]);
  return v;
}
function packEdges(ep, eo) {
  let v = 0n;
  for (let i = 11; i >= 0; i--) v = (v << 5n) | BigInt((eo[i] << 4) | ep[i]);
  return v;
}
function hashOf(cp, co, ep, eo, zc, ze) {
  let h = 0n;
  for (let i = 0; i < 8; i++) h ^= zc[ZC_INDEX(cp[i], i, co[i])];
  for (let i = 0; i < 12; i++) h ^= ze[ZE_INDEX(ep[i], i, eo[i])];
  return h;
}
// Same hash as two 32-bit halves (allocation-free XORs in the hot loops).
function hashHalvesOf(cp, co, ep, eo, z) {
  let hi = 0, lo = 0;
  for (let i = 0; i < 8; i++) { const k = ZC_INDEX(cp[i], i, co[i]); hi ^= z.zcHi[k]; lo ^= z.zcLo[k]; }
  for (let i = 0; i < 12; i++) { const k = ZE_INDEX(ep[i], i, eo[i]); hi ^= z.zeHi[k]; lo ^= z.zeLo[k]; }
  return { hi, lo };
}
export function combineHash(hi, lo) {
  return (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);
}

export class BitboardCube {
  constructor(cp, co, ep, eo) {
    this.cp = cp ? Uint8Array.from(cp) : new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
    this.co = co ? Uint8Array.from(co) : new Uint8Array(8);
    this.ep = ep ? Uint8Array.from(ep) : new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    this.eo = eo ? Uint8Array.from(eo) : new Uint8Array(12);
    this._scp = new Uint8Array(8); this._sco = new Uint8Array(8);
    this._sep = new Uint8Array(12); this._seo = new Uint8Array(12);
    const z = zobrist();
    this._corners = packCorners(this.cp, this.co);
    this._edges = packEdges(this.ep, this.eo);
    this._packDirty = false;
    const hl = hashHalvesOf(this.cp, this.co, this.ep, this.eo, z);
    this.hi = hl.hi; this.lo = hl.lo;
    this.hash = combineHash(this.hi, this.lo);
  }

  get corners() {
    if (this._packDirty) { this._corners = packCorners(this.cp, this.co); this._edges = packEdges(this.ep, this.eo); this._packDirty = false; }
    return this._corners;
  }
  set corners(v) { this._corners = v; }
  get edges() {
    if (this._packDirty) { this._corners = packCorners(this.cp, this.co); this._edges = packEdges(this.ep, this.eo); this._packDirty = false; }
    return this._edges;
  }
  set edges(v) { this._edges = v; }

  static solved() { return new BitboardCube(); }

  clone() {
    const c = new BitboardCube(this.cp, this.co, this.ep, this.eo);
    c._corners = this._corners; c._edges = this._edges; c._packDirty = this._packDirty;
    c.hash = this.hash; c.hi = this.hi; c.lo = this.lo;
    return c;
  }

  /** The inverse state: applying this cube's moves then the inverse's returns to solved. */
  inverseState() {
    const cp = new Uint8Array(8), co = new Uint8Array(8);
    const ep = new Uint8Array(12), eo = new Uint8Array(12);
    for (let i = 0; i < 8; i++) { cp[this.cp[i]] = i; co[this.cp[i]] = (3 - this.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { ep[this.ep[i]] = i; eo[this.ep[i]] = this.eo[i]; }
    return new BitboardCube(cp, co, ep, eo);
  }

  applyMove(m) {
    const { cp, co, ep, eo } = this;
    const ncp = this._scp, nco = this._sco, nep = this._sep, neo = this._seo;
    applyArrays(cp, co, ep, eo, m, ncp, nco, nep, neo);
    const z = zobrist();
    // Incremental hash as two 32-bit halves (Number XORs, no allocation); the
    // BigInt hash is rebuilt once per move from the halves (used by the fallback).
    let hi = this.hi, lo = this.lo;
    for (const i of AFF_C[m]) {
      const a = ZC_INDEX(cp[i], i, co[i]), b = ZC_INDEX(ncp[i], i, nco[i]);
      hi ^= z.zcHi[a] ^ z.zcHi[b]; lo ^= z.zcLo[a] ^ z.zcLo[b];
    }
    for (const i of AFF_E[m]) {
      const a = ZE_INDEX(ep[i], i, eo[i]), b = ZE_INDEX(nep[i], i, neo[i]);
      hi ^= z.zeHi[a] ^ z.zeHi[b]; lo ^= z.zeLo[a] ^ z.zeLo[b];
    }
    this.hi = hi; this.lo = lo;
    this.hash = combineHash(hi, lo);
    cp.set(ncp); co.set(nco); ep.set(nep); eo.set(neo);
    this._packDirty = true;
    return this;
  }

  apply(moves) { for (const m of moves) this.applyMove(m); return this; }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }

  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) throw new Error('bad facelet string');
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) throw new Error('bad centre facelet');
    const cp = new Uint8Array(8), co = new Uint8Array(8);
    const ep = new Uint8Array(12), eo = new Uint8Array(12);
    const seenC = new Set(), seenE = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) throw new Error('corner has no U/D facelet');
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) throw new Error('bad corner cubie');
      seenC.add(j);
      cp[i] = j; co[i] = ori;
    }
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
      if (j < 0 || seenE.has(j)) throw new Error('bad edge cubie');
      seenE.add(j);
      ep[i] = j; eo[i] = o;
    }
    const c = new BitboardCube(cp, co, ep, eo);
    if (c.toFacelets() !== s) throw new Error('facelet round-trip mismatch');
    return c;
  }

  // --- bitmask projections (shift/mask only) ---
  flipMask() {
    let v = 0;
    for (let i = 0; i < 11; i++) if (this.eo[i]) v |= (1 << i);
    return v;
  }
  twistMask() {
    let v = 0;
    for (let i = 0; i < 7; i++) v |= (this.co[i] << (2 * i));
    return v;
  }
  sliceMask() {
    let v = 0;
    for (let i = 0; i < 12; i++) if (this.ep[i] >= 8) v |= (1 << i);
    return v;
  }
  /** In the Domino subgroup iff flip == 0, twist == 0, and the 4 E-slice edges sit in slots 8..11. */
  inDomino() {
    return this.flipMask() === 0 && this.twistMask() === 0 && this.sliceMask() === 0xF00;
  }
}

export { MOVE_NAMES, INV, SOLVED_FACELETS };
