// moves.mjs — the 18 moves, Zobrist keys, and the geometric facelet tables.
//
// The 18 move permutation/orientation tables below (CP18/CO18/EP18/EO18) are re-derived
// from the kit's published face-turn tables (program/generator/subject/cube.mjs, cubejs 1.3.2
// lineage, MIT): each move's table is the cube state after applying that move once to the
// solved cube, composed from the six basic quarter turns to their powers. No kit file is
// copied into this repo; gate G1 proves these tables equivalent to the kit's cube.mjs.
// Apply semantics (identical to the kit's cornerMultiply/edgeMultiply):
//   newCp[to] = cp[CP[m][to]];  newCo[to] = (co[CP[m][to]] + CO[m][to]) % 3
//   newEp[to] = ep[EP[m][to]];  newEo[to] = (eo[EP[m][to]] + EO[m][to]) % 2
// Move number m = face*3 + power; face order U,R,F,D,L,B; power 0 = quarter, 1 = half, 2 = counter.

export const FACES = 'URFDLB';
export const MOVE_NAMES = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
export const FACE_OF = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];
export const POW_OF = [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2];
// Inverse of each move: same face, power 0<->2, power 1 stays.
export const INV = [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15];
// Opposite face: U<->D, R<->L, F<->B.
export const OPP_FACE = [3, 4, 5, 0, 1, 2];
// The 10 Domino moves (subgroup <U,D,L2,R2,F2,B2>), in fixed move-number order.
export const DOMINO_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

export const moveName = (m) => MOVE_NAMES[m];
export const inverse = (m) => INV[m];

/** Merge two consecutive moves on the SAME face: result move, or -1 if they cancel. */
export function mergeSameFace(a, b) {
  if (FACE_OF[a] !== FACE_OF[b]) return null;
  const s = (POW_OF[a] + 1 + (POW_OF[b] + 1)) % 4;
  if (s === 0) return -1;
  return FACE_OF[a] * 3 + (s - 1);
}

/** Parse a move string (whitespace-separated) into move numbers, or null on a bad token. */
export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

export const formatMoves = (moves) => moves.map(moveName).join(' ');

// --- 18-move cubie tables (derived; see header) ---
export const CP18 = [[3, 0, 1, 2, 4, 5, 6, 7], [2, 3, 0, 1, 4, 5, 6, 7], [1, 2, 3, 0, 4, 5, 6, 7], [4, 1, 2, 0, 7, 5, 6, 3], [7, 1, 2, 4, 3, 5, 6, 0], [3, 1, 2, 7, 0, 5, 6, 4], [1, 5, 2, 3, 0, 4, 6, 7], [5, 4, 2, 3, 1, 0, 6, 7], [4, 0, 2, 3, 5, 1, 6, 7], [0, 1, 2, 3, 5, 6, 7, 4], [0, 1, 2, 3, 6, 7, 4, 5], [0, 1, 2, 3, 7, 4, 5, 6], [0, 2, 6, 3, 4, 1, 5, 7], [0, 6, 5, 3, 4, 2, 1, 7], [0, 5, 1, 3, 4, 6, 2, 7], [0, 1, 3, 7, 4, 5, 2, 6], [0, 1, 7, 6, 4, 5, 3, 2], [0, 1, 6, 2, 4, 5, 7, 3]];
export const CO18 = [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [2, 0, 0, 1, 1, 0, 0, 2], [0, 0, 0, 0, 0, 0, 0, 0], [2, 0, 0, 1, 1, 0, 0, 2], [1, 2, 0, 0, 2, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [1, 2, 0, 0, 2, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 0, 0, 2, 1, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 0, 0, 2, 1, 0], [0, 0, 1, 2, 0, 0, 2, 1], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 2, 0, 0, 2, 1]];
export const EP18 = [[3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [2, 3, 0, 1, 4, 5, 6, 7, 8, 9, 10, 11], [1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [4, 1, 2, 3, 0, 5, 6, 7, 11, 9, 10, 8], [11, 1, 2, 3, 8, 5, 6, 7, 0, 9, 10, 4], [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 5, 2, 3, 4, 1, 6, 7, 9, 8, 10, 11], [0, 8, 2, 3, 4, 9, 6, 7, 5, 1, 10, 11], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 1, 2, 3, 6, 7, 4, 5, 8, 9, 10, 11], [0, 1, 2, 3, 7, 4, 5, 6, 8, 9, 10, 11], [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 1, 6, 3, 4, 5, 2, 7, 8, 10, 9, 11], [0, 1, 9, 3, 4, 5, 10, 7, 8, 6, 2, 11], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 1, 2, 7, 4, 5, 6, 3, 8, 9, 11, 10], [0, 1, 2, 10, 4, 5, 6, 11, 8, 9, 7, 3]];
export const EO18 = [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]];

// Slots whose corner/edge changes under each move (for incremental Zobrist updates).
function affectedSlots(perm, ori) {
  const out = [];
  for (let m = 0; m < 18; m++) {
    const list = [];
    for (let i = 0; i < perm[m].length; i++) if (perm[m][i] !== i || ori[m][i] !== 0) list.push(i);
    out.push(list);
  }
  return out;
}
export const AFF_C = affectedSlots(CP18, CO18);
export const AFF_E = affectedSlots(EP18, EO18);

// --- Facelet geometry (Kociemba order U,R,F,D,L,B; f(face,n) = 9*faceIndex + n - 1) ---
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
export const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
export const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
export const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
export const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
export const SOLVED_FACELETS = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

// --- splitmix64 with the fixed seed (determinism: never a nondeterministic source) ---
const MASK64 = (1n << 64n) - 1n;
export function splitmix64(seed) {
  let s = BigInt(seed) & MASK64;
  return function next() {
    s = (s + 0x9E3779B97F4A7C15n) & MASK64;
    let z = s;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & MASK64;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & MASK64;
    return (z ^ (z >> 31n)) & MASK64;
  };
}

// Zobrist keys, generated once at init in fixed order from the fixed seed.
// zc[(cubie*8 + slot)*3 + ori] (8*8*3 = 192), ze[(cubie*12 + slot)*2 + ori] (12*12*2 = 288).
// Each 64-bit key is also split into hi/lo 32-bit halves (zcHi/zcLo, zeHi/zeLo):
// the hot loops (beam expansion, Domino DFS, MITM BFS) maintain the hash as two
// plain Numbers, because a BigInt XOR allocates a new BigInt per operation (~25 us
// per DFS node). The halves combine to the same 64-bit key as (hi<<32)|lo.
export function buildZobrist() {
  const next = splitmix64(0x9E3779B97F4A7C15n);
  const zc = new BigUint64Array(8 * 8 * 3);
  const ze = new BigUint64Array(12 * 12 * 2);
  for (let i = 0; i < zc.length; i++) zc[i] = next();
  for (let i = 0; i < ze.length; i++) ze[i] = next();
  const split = (big) => {
    const hi = new Int32Array(big.length), lo = new Int32Array(big.length);
    for (let i = 0; i < big.length; i++) {
      hi[i] = Number(big[i] >> 32n) | 0;
      lo[i] = Number(big[i] & 0xFFFFFFFFn) | 0;
    }
    return { hi, lo };
  };
  const c = split(zc), e = split(ze);
  return { zc, ze, zcHi: c.hi, zcLo: c.lo, zeHi: e.hi, zeLo: e.lo };
}
export const ZC_INDEX = (cubie, slot, ori) => (cubie * 8 + slot) * 3 + ori;
export const ZE_INDEX = (cubie, slot, ori) => (cubie * 12 + slot) * 2 + ori;
