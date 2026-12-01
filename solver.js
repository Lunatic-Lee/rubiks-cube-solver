// Rubik's Cube solver — Kociemba two-phase, written from scratch.
// Pure JavaScript, no dependencies, no network, no clock, no randomness:
// every run on the same input writes the same bytes.
//
// Layout (Kociemba's cubie model, faces U R F D L B):
//   corners: 0=URF 1=UFL 2=ULB 3=UBR 4=DFR 5=DLF 6=DBL 7=DRB
//   edges:   0=UR 1=UF 2=UL 3=UB 4=DR 5=DF 6=DL 7=DB 8=FR 9=FL 10=BL 11=BR
// A move is face*3+power: power 0 = quarter turn clockwise (looking at the
// face), 1 = half turn, 2 = counter-clockwise quarter turn. The half-turn
// metric counts each move as one.

export const FACES = 'URFDLB';
const FACE_OF = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };

// The six clockwise quarter turns as cubie tables. For a table t, the new
// cubie at position i comes from position t.cp[i], and its orientation gains
// t.co[i] (corners, mod 3) or t.eo[i] (edges, mod 2). Derived from the cube
// geometry: a U turn cycles the top corners URF->UFL->ULB->UBR and the top
// edges UR->UF->UL->UB, and so on for the other faces.
const BASIC = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet indices (0-based) of each cubie's stickers, in Kociemba's order:
// faces U, R, F, D, L, B, nine facelets each, row by row as seen from outside.
const f = (face, n) => 9 * FACE_OF[face] + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A cube state: cp/co (8 corners), ep/eo (12 edges). Plain arrays. */
export function solvedCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

export function cloneCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

/** Apply one quarter turn of `face` (0..5) to cube c, in place. */
function turnFace(c, face) {
  const m = BASIC[face];
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = c.cp[m.cp[i]];
    co[i] = (c.co[m.cp[i]] + m.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = c.ep[m.ep[i]];
    eo[i] = (c.eo[m.ep[i]] + m.eo[i]) % 2;
  }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  return c;
}

/** Apply move number m (face*3+power) to cube c, in place. */
export function applyMove(c, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) turnFace(c, face);
  return c;
}

/** Apply a list of move numbers to cube c, in place. */
export function applyMoves(c, moves) {
  for (const m of moves) applyMove(c, m);
  return c;
}

export function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

/** Permutation parity (0 = even, 1 = odd) by inversion count. */
function permParity(p) {
  let inv = 0;
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) inv++;
  }
  return inv % 2;
}

/** The three validity conditions of a cube state: corner and edge
 *  permutations have the same parity, corner twists sum to 0 mod 3, edge
 *  flips sum to 0 mod 2. */
export function isValidCubeState(c) {
  if (permParity(c.cp) !== permParity(c.ep)) return false;
  let st = 0;
  for (let i = 0; i < 8; i++) st += c.co[i];
  if (st % 3 !== 0) return false;
  let sf = 0;
  for (let i = 0; i < 12; i++) sf += c.eo[i];
  if (sf % 2 !== 0) return false;
  return true;
}

/** Core facelet parsing: match corner and edge colours against the standard
 *  tables. Assumes the string is already in the standard scheme. Returns
 *  the cube state, or null when a cubie does not match. */
function parseFaceletsCore(s) {
  const c = solvedCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

/** Parse a facelet string literally, with the standard colour scheme and no
 *  centre check. This is what a face relabelling needs: relabelling the
 *  string permutes the centres, and parsing it literally yields the cube
 *  with its faces renamed (a different U/D axis for the two-phase split).
 *  The ordinary fromFacelets instead reads the scheme from the centres,
 *  which would silently undo the relabelling. Returns null if the string
 *  does not name a legal cube. */
export function fromFaceletsRaw(s) {
  if (typeof s !== 'string') return null;
  s = s.trim();
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  const c = parseFaceletsCore(s);
  if (!c || !isValidCubeState(c)) return null;
  return c;
}
export function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
    }
  }
  return out.join('');
}

/** The cube a facelet string names, or null when it names no legal cube.
 *  The colour scheme is read from the centres, so a whole-cube rotation
 *  (which permutes the centres) still parses. */
export function fromFacelets(s) {
  if (typeof s !== 'string') return null;
  s = s.trim();
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  const scheme = [];
  for (let i = 0; i < 6; i++) scheme.push(s[9 * i + 4]);
  if (new Set(scheme).size !== 6) return null;
  const toCanonical = {};
  for (let i = 0; i < 6; i++) toCanonical[scheme[i]] = FACES[i];
  s = s.split('').map((ch) => toCanonical[ch]).join('');
  const c = parseFaceletsCore(s);
  if (!c) return null;
  if (toFacelets(c) !== s) return null;
  return c;
}

/** Move number to name: 0->U, 1->U2, 2->U', 3->R, ... */
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** Parse a move string ("U R2 F'") to move numbers, or null on a bad token. */
export function parseMoves(text) {
  const out = [];
  for (const tok of String(text).split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACE_OF[m[1]] * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

/** The inverse of a move number. */
export const invertMove = (m) => (m % 3 === 1 ? m : (m / 3 | 0) * 3 + (2 - (m % 3)));

/** The inverse of a move sequence: reversed, each move inverted. */
export function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[i] = invertMove(moves[moves.length - 1 - i]);
  return out;
}

/** The inverse cube: the state that undoes c. */
export function invertCube(c) {
  const out = solvedCube();
  for (let i = 0; i < 8; i++) {
    out.cp[c.cp[i]] = i;
    out.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    out.ep[c.ep[i]] = i;
    out.eo[c.ep[i]] = c.eo[i];
  }
  return out;
}

/** The face of a move number (0=U .. 5=B), and its axis (0=UD, 1=RL, 2=FB). */
export const moveFace = (m) => (m / 3) | 0;
export const moveAxis = (m) => [0, 1, 2, 0, 1, 2][(m / 3) | 0];

// ---------------------------------------------------------------------------
// Coordinates for the two-phase search.
//   phase 1 (reach G1: everything oriented, slice edges in the slice):
//     twist 3^7 = 2187, flip 2^11 = 2048, slice C(12,4) = 495
//   phase 2 (solve inside G1, moves U D R2 L2 F2 B2 only):
//     corner permutation 8! = 40320, edge permutation (8 UD edges) 8! = 40320,
//     slice permutation 4! = 24
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
// Binomial coefficients C(n,k) for n <= 12.
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 12; k++) {
    BINOM[n][k] = k > n ? 0 : k === 0 || k === n ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}

/** Lehmer-code rank of a permutation (array of 0..n-1). */
function permRank(p) {
  let r = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    r += smaller * FACT[n - 1 - i];
  }
  return r;
}

/** Permutation of 0..n-1 from a Lehmer rank. */
function permUnrank(rank, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array(n);
  let r = rank;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (r / f) | 0;
    r -= q * f;
    out[i] = avail.splice(q, 1)[0];
  }
  return out;
}

/** Corner orientation index of cube c (0..2186). */
export function twistOf(c) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + c.co[i];
  return t;
}

/** Edge orientation index of cube c (0..2047). */
export function flipOf(c) {
  let f2 = 0;
  for (let i = 10; i >= 0; i--) f2 = f2 * 2 + c.eo[i];
  return f2;
}

/** Slice index of cube c (0..494): rank of the 4 positions holding slice edges.
 *  Counted so the solved cube (slice edges at positions 8,9,10,11) is 0:
 *  the colex rank of {8,9,10,11} is 494, so the index is 494 minus the rank. */
export function sliceOf(c) {
  let idx = 0;
  let k = 0;
  for (let pos = 0; pos < 12; pos++) {
    if (c.ep[pos] >= 8) {
      k++;
      idx += BINOM[pos][k];
    }
  }
  return 494 - idx;
}

/** Corner permutation index of cube c (0..40319). */
export function cornPermOf(c) {
  return permRank(c.cp);
}

/** Edge permutation index of the 8 non-slice edges of cube c (0..40319). */
export function edgePermOf(c) {
  return permRank(c.ep.slice(0, 8));
}

/** Slice permutation index of cube c (0..23). */
export function slicePermOf(c) {
  return permRank(c.ep.slice(8, 12).map((e) => e - 8));
}

// --- Representative states: build a cube with a given coordinate, rest solved.

function cubeWithTwist(t) {
  const c = solvedCube();
  let s = 0;
  for (let i = 0; i < 7; i++) {
    c.co[i] = t % 3;
    s += c.co[i];
    t = (t / 3) | 0;
  }
  c.co[7] = (3 - (s % 3)) % 3;
  return c;
}

function cubeWithFlip(f2) {
  const c = solvedCube();
  let s = 0;
  for (let i = 0; i < 11; i++) {
    c.eo[i] = f2 % 2;
    s += c.eo[i];
    f2 = (f2 / 2) | 0;
  }
  c.eo[11] = s % 2;
  return c;
}

/** Positions of the 4 slice edges from a slice index (0..494). */
function slicePositions(idx) {
  idx = 494 - idx;
  const pos = [];
  let k = 4;
  for (let p = 11; p >= 0; p--) {
    if (k > 0 && idx >= BINOM[p][k]) {
      idx -= BINOM[p][k];
      pos.push(p);
      k--;
    }
  }
  return pos.reverse();
}

function cubeWithSlice(idx) {
  const c = solvedCube();
  const pos = new Set(slicePositions(idx));
  let sliceEdge = 8;
  let plainEdge = 0;
  for (let p = 0; p < 12; p++) {
    c.ep[p] = pos.has(p) ? sliceEdge++ : plainEdge++;
  }
  return c;
}

function cubeWithCornPerm(idx) {
  const c = solvedCube();
  c.cp = permUnrank(idx, 8);
  return c;
}

function cubeWithEdgePerm(idx) {
  const c = solvedCube();
  c.ep = permUnrank(idx, 8).concat([8, 9, 10, 11]);
  return c;
}

function cubeWithSlicePerm(idx) {
  const c = solvedCube();
  c.ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(permUnrank(idx, 4).map((e) => e + 8));
  return c;
}

// --- Coordinate move tables. twistMove[t*18+m] etc. ---

/** Build a coordinate transition table: for each index, apply each move to a
 *  representative cube and read the new index. */
function buildMoveTable(size, moves, makeCube, readIndex) {
  const table = new Int32Array(size * moves.length);
  for (let i = 0; i < size; i++) {
    const rep = makeCube(i);
    for (let j = 0; j < moves.length; j++) {
      const cc = cloneCube(rep);
      applyMove(cc, moves[j]);
      table[i * moves.length + j] = readIndex(cc);
    }
  }
  return table;
}

const ALL_MOVES = [];
for (let m = 0; m < 18; m++) ALL_MOVES.push(m);
// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

let TABLES = null;

/** Compute every move and pruning table once. Returns the table set. */
export function getTables() {
  if (TABLES) return TABLES;
  const t = {};
  t.twistMove = buildMoveTable(2187, ALL_MOVES, cubeWithTwist, twistOf);
  t.flipMove = buildMoveTable(2048, ALL_MOVES, cubeWithFlip, flipOf);
  t.sliceMove = buildMoveTable(495, ALL_MOVES, cubeWithSlice, sliceOf);
  t.cornMove = buildMoveTable(40320, P2_MOVES, cubeWithCornPerm, cornPermOf);
  t.edgeMove = buildMoveTable(40320, P2_MOVES, cubeWithEdgePerm, edgePermOf);
  t.slicePermMove = buildMoveTable(24, P2_MOVES, cubeWithSlicePerm, slicePermOf);

  // Pruning tables by breadth-first search from the solved coordinate.
  const bfs = (size, moves, moveTable) => {
    const depth = new Int8Array(size).fill(-1);
    depth[0] = 0;
    const queue = new Int32Array(size);
    let head = 0;
    let tail = 1;
    queue[0] = 0;
    while (head < tail) {
      const s = queue[head++];
      const d = depth[s];
      for (let m = 0; m < moves.length; m++) {
        const ns = moveTable[s * moves.length + m];
        if (depth[ns] < 0) {
          depth[ns] = d + 1;
          queue[tail++] = ns;
        }
      }
    }
    return depth;
  };
  t.twistPrun = bfs(2187, ALL_MOVES, t.twistMove);
  t.flipPrun = bfs(2048, ALL_MOVES, t.flipMove);
  t.slicePrun = bfs(495, ALL_MOVES, t.sliceMove);
  t.cornPrun = bfs(40320, P2_MOVES, t.cornMove);
  t.edgePrun = bfs(40320, P2_MOVES, t.edgeMove);
  t.slicePermPrun = bfs(24, P2_MOVES, t.slicePermMove);

  // Combined twist+flip pruning table (2187*2048 states): a much stronger
  // phase-1 heuristic than the two tables apart. BFS over the product graph.
  const N_TF = 2187 * 2048;
  const tf = new Int8Array(N_TF).fill(-1);
  tf[0] = 0;
  const q = new Int32Array(N_TF);
  let qh = 0;
  let qt = 1;
  q[0] = 0;
  while (qh < qt) {
    const s = q[qh++];
    const d = tf[s];
    const tw = (s / 2048) | 0;
    const fl = s % 2048;
    for (let m = 0; m < 18; m++) {
      const ns = t.twistMove[tw * 18 + m] * 2048 + t.flipMove[fl * 18 + m];
      if (tf[ns] < 0) {
        tf[ns] = d + 1;
        q[qt++] = ns;
      }
    }
  }
  t.twistFlipPrun = tf;

  // Pairwise phase-1 tables that tie the slice coordinate to the
  // orientations: (slice, twist) and (slice, flip). The plain heuristic
  // max(twistFlip, slice) underestimates the true phase-1 depth by ~5 for
  // random scrambles; tying slice to each orientation closes much of that
  // gap and shrinks the phase-1 search tree by an order of magnitude.
  const productBFS = (sizeA, sizeB, moves, moveA, moveB) => {
    const n = sizeA * sizeB;
    const depth = new Int8Array(n).fill(-1);
    depth[0] = 0;
    const qq = new Int32Array(n);
    let h = 0;
    let tl = 1;
    qq[0] = 0;
    while (h < tl) {
      const s = qq[h++];
      const d = depth[s];
      const a = (s / sizeB) | 0;
      const b = s % sizeB;
      for (let m = 0; m < moves.length; m++) {
        const ns = moveA[a * moves.length + m] * sizeB + moveB[b * moves.length + m];
        if (depth[ns] < 0) {
          depth[ns] = d + 1;
          qq[tl++] = ns;
        }
      }
    }
    return depth;
  };
  t.sliceTwistPrun = productBFS(495, 2187, ALL_MOVES, t.sliceMove, t.twistMove);
  t.sliceFlipPrun = productBFS(495, 2048, ALL_MOVES, t.sliceMove, t.flipMove);

  // Pairwise phase-2 tables tying the slice permutation to the corner and
  // edge permutations. Same idea: the separate tables underestimate the
  // phase-2 depth, and the pair tables close the gap.
  t.cornSlicePrun = productBFS(40320, 24, P2_MOVES, t.cornMove, t.slicePermMove);
  t.edgeSlicePrun = productBFS(40320, 24, P2_MOVES, t.edgeMove, t.slicePermMove);
  TABLES = t;
  return TABLES;
}

// ---------------------------------------------------------------------------
// IDA* search. Deterministic: budgets are node counts, never the wall clock.
// Move pruning: never the same face twice in a row, and of two opposite
// faces only the lower-numbered face may follow the higher one (they
// commute, so the other order is the same state reached another way).
// ---------------------------------------------------------------------------

// Phase-1 heuristic: the strongest of the pairwise pruning tables.
function h1Of(t, tw, fl, sl) {
  let h = t.twistFlipPrun[tw * 2048 + fl];
  const st = t.sliceTwistPrun[sl * 2187 + tw];
  if (st > h) h = st;
  const sf = t.sliceFlipPrun[sl * 2048 + fl];
  if (sf > h) h = sf;
  const s = t.slicePrun[sl];
  if (s > h) h = s;
  return h;
}

// Phase-2 heuristic: the strongest of the separate and pairwise tables.
function h2Of(t, cp, ep, sp) {
  let h = t.cornPrun[cp];
  const e = t.edgePrun[ep];
  if (e > h) h = e;
  const s = t.slicePermPrun[sp];
  if (s > h) h = s;
  const cs = t.cornSlicePrun[cp * 24 + sp];
  if (cs > h) h = cs;
  const es = t.edgeSlicePrun[ep * 24 + sp];
  if (es > h) h = es;
  return h;
}

function prevBlocks(prev, m) {
  if (prev < 0) return false;
  const pf = moveFace(prev);
  const cf = moveFace(m);
  if (pf === cf) return true;
  if (moveAxis(prev) === moveAxis(m) && pf > cf) return true;
  return false;
}

// Phase-1 search state: twist, flip, slice indices.
export function phase1DFS(t, tw, fl, sl, depth, target, path, out, budget) {
  if (budget.nodes >= budget.cap) return false;
  budget.nodes++;
  const h = h1Of(t, tw, fl, sl);
  if (depth + h > target) return false;
  if (depth === target) {
    if (tw === 0 && fl === 0 && sl === 0) {
      out.push(path.slice());
      return out.length >= budget.endpoints;
    }
    return false;
  }
  const prev = depth === 0 ? -1 : path[depth - 1];
  for (let m = 0; m < 18; m++) {
    if (prevBlocks(prev, m)) continue;
    path[depth] = m;
    const ntw = t.twistMove[tw * 18 + m];
    const nfl = t.flipMove[fl * 18 + m];
    const nsl = t.sliceMove[sl * 18 + m];
    if (phase1DFS(t, ntw, nfl, nsl, depth + 1, target, path, out, budget)) return true;
    if (budget.nodes >= budget.cap) return false;
  }
  return false;
}

// Phase-2 search state: corner perm, edge perm, slice perm indices.
function phase2DFS(t, cp, ep, sp, depth, target, path, budget) {
  if (budget.nodes >= budget.cap) return null;
  budget.nodes++;
  const h = h2Of(t, cp, ep, sp);
  if (depth + h > target) return null;
  if (depth === target) {
    return cp === 0 && ep === 0 && sp === 0 ? path.slice() : null;
  }
  const prev = depth === 0 ? -1 : path[depth - 1];
  for (let j = 0; j < 10; j++) {
    const m = P2_MOVES[j];
    if (prevBlocks(prev, m)) continue;
    path[depth] = m;
    const ncp = t.cornMove[cp * 10 + j];
    const nep = t.edgeMove[ep * 10 + j];
    const nsp = t.slicePermMove[sp * 10 + j];
    const r = phase2DFS(t, ncp, nep, nsp, depth + 1, target, path, budget);
    if (r !== null) return r;
    if (budget.nodes >= budget.cap) return null;
  }
  return null;
}

/** Shortest phase-2 solution for the endpoint cube, up to maxDepth moves. */
export function phase2Solve(t, cube, maxDepth, budget) {
  const cp = cornPermOf(cube);
  const ep = edgePermOf(cube);
  const sp = slicePermOf(cube);
  const h0 = h2Of(t, cp, ep, sp);
  for (let d = h0; d <= maxDepth; d++) {
    const path = new Array(d);
    const r = phase2DFS(t, cp, ep, sp, 0, d, path, budget);
    if (r !== null) return r;
    if (budget.nodes >= budget.cap) return null;
  }
  return null;
}

/**
 * Solve one oriented cube with the two-phase search.
 * Tries the minimal phase-1 depth, then one and two deeper, keeping the
 * shortest total. budget: { nodes, cap, endpoints } shared node counter.
 */
export function solveOriented(t, cube, budget) {
  if (isSolved(cube)) return [];
  const tw = twistOf(cube);
  const fl = flipOf(cube);
  const sl = sliceOf(cube);
  const h1 = h1Of(t, tw, fl, sl);
  let best = null;
  let bestLen = Infinity;
  let firstDepth = -1;
  // Phase-1 depth runs from the heuristic lower bound up to 12. The true
  // minimal phase-1 depth for a random scramble is usually 10-12, far above
  // the heuristic, so the loop must keep going past the first empty depths.
  for (let d1 = h1; d1 <= 12; d1++) {
    if (budget.nodes >= budget.cap) break;
    if (d1 >= bestLen) break;
    if (firstDepth >= 0 && d1 > firstDepth + 4) break;
    // Phase 1 gets its own sub-budget so it cannot eat the phase-2 budget.
    // It must be large: the minimal phase-1 depth is usually 10-12 and the
    // tree at that depth alone can cost ~2M nodes.
    const p1 = { nodes: 0, cap: Math.min(2000000, budget.cap - budget.nodes), endpoints: 48 };
    const out = [];
    phase1DFS(t, tw, fl, sl, 0, d1, new Array(d1), out, p1);
    budget.nodes += p1.nodes;
    if (out.length === 0) continue;
    if (firstDepth < 0) firstDepth = d1;
    for (const ep1 of out) {
      if (budget.nodes >= budget.cap) break;
      const maxP2 = Math.min(18, bestLen - 1 - d1);
      if (maxP2 < 0) continue;
      const endCube = cloneCube(cube);
      applyMoves(endCube, ep1);
      const p2 = { nodes: 0, cap: Math.min(400000, budget.cap - budget.nodes), endpoints: 24 };
      const sol2 = phase2Solve(t, endCube, maxP2, p2);
      budget.nodes += p2.nodes;
      if (sol2 !== null) {
        const total = d1 + sol2.length;
        if (total < bestLen) {
          bestLen = total;
          best = ep1.concat(sol2);
          if (bestLen <= 17) return best;
        }
      }
    }
    if (best !== null && bestLen <= 17) break;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Whole-cube relabellings (different U/D axes for the two-phase split).
// A relabelling renames face f to map[f] AND colour c to map[c]. The facelet
// that sat at (face f, index idx) moves to the facelet on face map[f] that
// the 3D rotation sends it to — the within-face index is NOT preserved, it
// is permuted by the rotation, so this needs the 3D geometry of the
// facelets, not just the face map. Getting this wrong silently makes every
// relabelled view solve the same cube as the identity view.
// ---------------------------------------------------------------------------

// 3D position and outward normal of each facelet index, from the facelet
// order (row-major as seen from outside the face; U viewed with B at the
// top, D with F at the top, F/R/L/B with U at the top).
function faceletGeometry() {
  const pos = new Array(54);
  const normal = new Array(54);
  for (let f = 0; f < 6; f++) {
    for (let idx = 0; idx < 9; idx++) {
      const row = (idx / 3) | 0;
      const col = idx % 3;
      const i = 9 * f + idx;
      if (f === 0) { pos[i] = [col - 1, 1, row - 1]; normal[i] = [0, 1, 0]; }
      else if (f === 1) { pos[i] = [1, 1 - row, 1 - col]; normal[i] = [1, 0, 0]; }
      else if (f === 2) { pos[i] = [col - 1, 1 - row, 1]; normal[i] = [0, 0, 1]; }
      else if (f === 3) { pos[i] = [col - 1, -1, 1 - row]; normal[i] = [0, -1, 0]; }
      else if (f === 4) { pos[i] = [-1, 1 - row, col - 1]; normal[i] = [-1, 0, 0]; }
      else { pos[i] = [1 - col, 1 - row, -1]; normal[i] = [0, 0, -1]; }
    }
  }
  return { pos, normal };
}

// The three relabellings: identity, tip forward (F/B becomes U/D), tip
// sideways (R/L becomes U/D). rot is the 3D rotation sending the old frame
// to the new one; map is the face map it induces.
export const ROTATIONS = [
  { map: [0, 1, 2, 3, 4, 5], rot: (v) => [v[0], v[1], v[2]] },
  { map: [2, 1, 3, 5, 4, 0], rot: (v) => [v[0], -v[2], v[1]] },
  { map: [1, 3, 2, 4, 0, 5], rot: (v) => [v[1], -v[0], v[2]] },
];

let GEOM = null;
let ROT_PERMS = null;

/** Facelet position permutation for each rotation: perm[p] = the index the
 *  facelet at p moves to. */
function rotationPerms() {
  if (ROT_PERMS) return ROT_PERMS;
  GEOM = faceletGeometry();
  const key = (p, n) => p.join(',') + '|' + n.join(',');
  const byKey = new Map();
  for (let i = 0; i < 54; i++) byKey.set(key(GEOM.pos[i], GEOM.normal[i]), i);
  ROT_PERMS = ROTATIONS.map(({ rot }) => {
    const perm = new Array(54);
    for (let p = 0; p < 54; p++) {
      const np = rot(GEOM.pos[p]);
      const nn = rot(GEOM.normal[p]);
      perm[p] = byKey.get(key(np, nn));
    }
    return perm;
  });
  return ROT_PERMS;
}

/** Relabel a facelet string by rotation v (index into ROTATIONS): the
 *  facelet at p moves to perm[p] and its colour is renamed by the face map.
 *  The result has standard centres, so it parses as an ordinary cube. */
export function relabelFacelets(s, v) {
  const perm = rotationPerms()[v];
  const map = ROTATIONS[v].map;
  const out = new Array(54);
  for (let p = 0; p < 54; p++) {
    out[perm[p]] = FACES[map[FACE_OF[s[p]]]];
  }
  return out.join('');
}

/** Map move numbers back through the inverse relabeling. */
export function unmapMoves(moves, map) {
  const inv = new Array(6);
  for (let i = 0; i < 6; i++) inv[map[i]] = i;
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

/**
 * Solve one cube. The six views (3 axes x forward/inverse) share one node
 * budget, in order, so the first view cannot starve the others only if it
 * burns the whole cap — each view's phase-1 sub-budget is capped inside
 * solveOriented. Returns the shortest move list found, or null.
 */
export function solveCube(cube, nodeCap) {
  const t = getTables();
  const budget = { nodes: 0, cap: nodeCap, endpoints: 16 };
  let best = null;
  let bestLen = Infinity;
  for (let v = 0; v < ROTATIONS.length; v++) {
    if (budget.nodes >= budget.cap) break;
    const map = ROTATIONS[v].map;
    const relabeled = fromFacelets(relabelFacelets(toFacelets(cube), v));
    if (!relabeled) continue;
    for (let inv = 0; inv < 2; inv++) {
      if (budget.nodes >= budget.cap) break;
      const target = inv === 0 ? relabeled : invertCube(relabeled);
      const sol = solveOriented(t, target, budget);
      if (sol === null) continue;
      let moves = inv === 0 ? sol : invertMoves(sol);
      moves = unmapMoves(moves, map);
      if (moves.length < bestLen) {
        bestLen = moves.length;
        best = moves;
        if (bestLen <= 16) return best;
      }
    }
  }
  return best;
}

/** Solve a 54-letter facelet string. Returns a move string, or '' if unsolved. */
export function solve(facelets, nodeCap) {
  const cube = fromFacelets(facelets);
  if (!cube) return '';
  if (isSolved(cube)) return '';
  const moves = solveCube(cube, nodeCap === undefined ? 45000000 : nodeCap);
  if (moves === null) return '';
  return moves.map(moveName).join(' ');
}

// ---------------------------------------------------------------------------
// Debug helper (not used by main.ts): solve with per-view diagnostics.
// ---------------------------------------------------------------------------

export function solveDebug(facelets, nodeCap) {
  const t = getTables();
  const cube = fromFacelets(facelets);
  if (!cube) return { error: 'bad facelets' };
  const diag = { views: [], bestLen: Infinity, best: null, totalNodes: 0 };
  const budget = { nodes: 0, cap: nodeCap, endpoints: 16 };
  for (let v = 0; v < ROTATIONS.length; v++) {
    if (budget.nodes >= budget.cap) break;
    const map = ROTATIONS[v].map;
    const relabeled = fromFacelets(relabelFacelets(toFacelets(cube), v));
    const before = budget.nodes;
    for (let inv = 0; inv < 2; inv++) {
      if (budget.nodes >= budget.cap) break;
      const target = inv === 0 ? relabeled : invertCube(relabeled);
      const sol = solveOriented(t, target, budget);
      if (sol === null) continue;
      let moves = inv === 0 ? sol : invertMoves(sol);
      moves = unmapMoves(moves, map);
      if (moves.length < diag.bestLen) {
        diag.bestLen = moves.length;
        diag.best = moves;
        if (diag.bestLen <= 16) break;
      }
    }
    diag.views.push({ v, nodes: budget.nodes - before, bestLen: diag.bestLen });
    if (diag.bestLen <= 16) break;
  }
  diag.totalNodes = budget.nodes;
  return diag;
}
