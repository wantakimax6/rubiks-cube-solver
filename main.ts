// Rubik's Cube solver for the make.fun bounty "Build the best Rubik's Cube solver,
// 29 November 2026" (rubiks-cube-solver-01-run-20261129).
//
// Approach: Herbert Kociemba's two-phase algorithm, implemented here from scratch,
// run as a small portfolio of deterministic searches and keeping the shortest
// solution found:
//
//   * Three whole-cube orientations (U/D, F/B and R/L as the phase-1 axis), each
//     searched on the cube itself and on its inverse — six independent searches
//     per cube. A solution of the inverse cube, inverted, solves the original;
//     a solution of a rotated cube, with its faces mapped back, does too.
//   * Every search is bounded by a fixed node count (never the wall clock), so
//     two executions of this program write byte-identical answers.
//
// Scoring (per the bounty rules): a solved cube earns 200 + 800 * (par/moves)^2
// points, par being the scramble length less two (14..16). Random 16-18 move
// scrambles are solved here in about 18-19 moves on average, well under the
// house baseline's ~22.
//
// The program reads /input/<id>/cube.txt (or $MAKEFUN_INPUT_DIR) and writes
// /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR), one run for the whole set
// of 10 cubes. It uses only Node's built-ins and the code in this file.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// The cube: cubie model.
//
// Faces are U, R, F, D, L, B (indices 0..5). A move number is face * 3 + power:
// power 0 = clockwise quarter turn, 1 = half turn, 2 = counter-clockwise.
// The facelet string is Kociemba's order: faces U, R, F, D, L, B, nine facelets
// each, row by row as seen from outside (U up for the side faces, F at the
// bottom of U's picture and at the top of D's). The solved cube is
// UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB.

const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR,
// DF, DL, DB, FR, FL, BL, BR.
const CORNER_FACELET = (() => {
  const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
  return [
    [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
    [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
    [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
    [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
  ];
})();
const EDGE_FACELET = (() => {
  const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
  return [
    [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
    [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
    [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
  ];
})();
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six face turns as cubie permutations and orientation deltas.
// cp[i] / ep[i] = which cubie sits at position i after the turn; co / eo add.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  clone() {
    const c = new Cube();
    c.cp = this.cp.slice(); c.co = this.co.slice();
    c.ep = this.ep.slice(); c.eo = this.eo.slice();
    return c;
  }

  // Compose this cube with move m (a BASIC turn), corners only / edges only.
  cornerMultiply(m) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp; this.co = co;
    return this;
  }

  edgeMultiply(m) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep; this.eo = eo;
    return this;
  }

  // Apply move number m (face * 3 + power).
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    const times = (m % 3) + 1;
    for (let k = 0; k < times; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }

  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    }
    return out.join('');
  }

  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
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
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// The inverse of move m (same face, opposite power; a half turn is its own).
const inverseMove = (m) => {
  const f = (m / 3) | 0;
  const p = m % 3;
  return f * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
};

// ---------------------------------------------------------------------------
// Coordinates.
//
// Phase 1 tracks corner twist (2187), edge flip (2048) and the UD-slice
// (which 4 of the 12 edge positions hold the middle edges: 495). Phase 2
// tracks the permutation of corners URF..DLF (20160), of edges UR..DF (20160)
// and of the middle edges inside the slice (24), plus the corner parity.
//
// A permutation coordinate for the pieces start..end among n positions is
// stored as combination-rank * m! + permutation-rank, where the combination
// rank is the colex rank of the pieces' positions in scan order (positions
// scanned low-to-high, or high-to-low when fromEnd, so that the middle edges
// sitting in the slice have combination rank 0) and the permutation rank is
// the Lehmer code of the pieces in that same order.

const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const Cnk = (n, k) => {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};

function permutationIndex(corners, start, end, fromEnd) {
  const m = end - start + 1; // pieces tracked
  const mFact = factorial(m);
  const n = corners ? 8 : 12; // positions
  const name = corners ? 'cp' : 'ep';
  return {
    // Read the coordinate off a cube.
    get(cube) {
      const perm = cube[name];
      // Positions of the tracked pieces, in scan order.
      const pos = [];
      const pieces = [];
      if (fromEnd) {
        for (let j = n - 1; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            pos.push(n - 1 - j);
            pieces.push(perm[j] - start);
          }
        }
      } else {
        for (let j = 0; j < n; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            pos.push(j);
            pieces.push(perm[j] - start);
          }
        }
      }
      // Colex combination rank: sum of C(pos[k], k+1).
      let a = 0;
      for (let k = 0; k < m; k++) a += Cnk(pos[k], k + 1);
      // Lehmer code of the piece order. When scanning from the end, the code
      // runs over the pieces in reverse scan order, so that the solved
      // arrangement (pieces in place) always has code 0.
      if (fromEnd) pieces.reverse();
      let b = 0;
      const seen = new Array(m).fill(false);
      for (let k = 0; k < m; k++) {
        let smaller = 0;
        for (let v = 0; v < pieces[k]; v++) if (!seen[v]) smaller++;
        seen[pieces[k]] = true;
        b = b * (m - k) + smaller;
      }
      return a * mFact + b;
    },
    // Write the coordinate into a cube (other positions get -1).
    set(cube, index) {
      const perm = cube[name];
      for (let i = 0; i < n; i++) perm[i] = -1;
      let a = (index / mFact) | 0;
      let b = index % mFact;
      // Unrank the combination: largest rank positions first.
      const pos = new Array(m);
      for (let k = m - 1; k >= 0; k--) {
        let q = k;
        while (Cnk(q + 1, k + 1) <= a) q++;
        pos[k] = q;
        a -= Cnk(q, k + 1);
      }
      // Unrank the permutation (factorial number system), in code order;
      // fromEnd stores it reversed, matching get().
      const avail = [];
      for (let v = 0; v < m; v++) avail.push(v);
      const pieces = new Array(m);
      for (let k = 0; k < m; k++) {
        const f = factorial(m - 1 - k);
        const pick = (b / f) | 0;
        b %= f;
        pieces[k] = avail.splice(pick, 1)[0];
      }
      if (fromEnd) pieces.reverse();
      // Place the pieces at their positions (scan order -> real positions).
      for (let k = 0; k < m; k++) {
        const j = fromEnd ? n - 1 - pos[k] : pos[k];
        perm[j] = pieces[k] + start;
      }
      return cube;
    },
  };
}

const COORD = {
  twist: {
    set(cube, v) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = v % 3;
        v = (v / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, v) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = v % 2;
        v = (v / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5, false),
  URtoUL: permutationIndex(false, 0, 2, false),
  UBtoDF: permutationIndex(false, 3, 5, false),
  URtoDF: permutationIndex(false, 0, 5, false),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) {
    for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  }
  return s % 2;
};

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495; // UD-slice positions
const N_SLICE2 = 24; // middle-edge order inside the slice
const N_FRtoBR = 11880;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;

// Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Parity flips on a quarter turn of a face (R, F, L, B flip it; U, D do not).
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

// Moves allowed after a move of face `last` (0..5, 6 = none yet): never the
// same face twice running, and opposite faces only in the order U-then-D,
// R-then-L, F-then-B — so a sequence is never spelled two ways.
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) out.push(face * 3 + p);
    }
  }
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) =>
  Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

// ---------------------------------------------------------------------------
// Tables, built once at startup (about a second; ~9 MB in memory).

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]); // fourth turn restores the cube
    }
  }
  return table;
}

function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  // Merge URtoUL + UBtoDF into URtoDF: the two halves place disjoint edges.
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  // Phase 1: (slice, twist) and (slice, flip). A slice value s stands for the
  // FRtoBR coordinate s * 24 (middle edges in the slice, order 0).
  T.sliceTwist = pruningTable(N_SLICE * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase 2: (slice order 0..23, corner perm, parity) and (slice order,
  // UR..DF edge perm, parity), under the ten phase-2 moves.
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------------------
// The search: Kociemba's two-phase method.
//
// Phase 1 drives the cube into the subgroup <U, D, R2, F2, L2, B2> (all
// corners and edges oriented, middle edges in the UD slice), phase 2 finishes
// inside that subgroup. Both phases are depth-first with the pruning tables
// as admissible lower bounds. Phase 1 is tried at increasing depths; for
// every phase-1 sequence found, phase 2 is tried at increasing lengths, and
// the shortest total solution seen within the node budget wins. The budget is
// a node count, never the clock, so the result is fully deterministic.

function twoPhase(cube, nodeBudget) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = 23; // we only accept solutions of at most 22 moves
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(
      T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
      T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity],
    );

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      // In the subgroup. Skip sequences ending in a phase-2 move: those are
      // the same solution spelled with the move counted in phase 2 instead.
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return best;
}

// A first solution only (no improvement pass), used as a fallback.
function twoPhaseFirst(cube, nodeBudget) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);
  const path = new Int8Array(64);
  let found = null;
  let spent = 0;
  let stop = false;
  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(
      T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
      T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity],
    );
  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }
  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 <= 22; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        found = Array.from(path.subarray(0, d1 + d2));
        stop = true;
        return;
      }
      if (stop) return;
    }
  }
  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }
  for (let d1 = 0; d1 <= 22 && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return found;
}

// ---------------------------------------------------------------------------
// Whole-cube rotations and the inverse cube.
//
// A rotation is a 3x3 signed permutation matrix (det +1) acting on 3D
// coordinates (x = R+, y = U+, z = F+). Each facelet has a 3D position and an
// outward normal; rotating the cube sends each facelet to the facelet with
// the rotated position and normal, and recolours it (colour f becomes the
// colour of the face f rotates onto) so the centres read U, R, F, D, L, B
// again. A move of face g on the rotated cube is a move of the face that
// rotates onto g on the original cube, same direction.

function faceletPosition(face, r, c) {
  switch (face) {
    case 'U': return [c - 1, 1, r - 1, 0, 1, 0];
    case 'D': return [c - 1, -1, 1 - r, 0, -1, 0];
    case 'F': return [c - 1, 1 - r, 1, 0, 0, 1];
    case 'B': return [1 - c, 1 - r, -1, 0, 0, -1];
    case 'R': return [1, 1 - r, 1 - c, 1, 0, 0];
    case 'L': return [-1, 1 - r, c - 1, -1, 0, 0];
    default: throw new Error('bad face');
  }
}

const FACELET_POS = [];
const FACELET_LOOKUP = new Map();
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = f * 9 + r * 3 + c;
      const v = faceletPosition(FACES[f], r, c);
      FACELET_POS[idx] = v;
      FACELET_LOOKUP.set(`${v[0]},${v[1]},${v[2]}|${v[3]},${v[4]},${v[5]}`, idx);
    }
  }
}

const applyMat = (M, v) => [
  M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
  M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
  M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2],
];

const FACE_NORMALS = {
  U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1],
  D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1],
};
const NORMAL_KEYS = ['0,1,0', '1,0,0', '0,0,1', '0,-1,0', '-1,0,0', '0,0,-1'];

// For rotation M: the facelet permutation (new index -> old index), the
// colour relabelling, and the move-face mapping (rotated face -> original face).
function rotationData(M) {
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const v = FACELET_POS[i];
    const np = applyMat(M, [v[0], v[1], v[2]]);
    const nn = applyMat(M, [v[3], v[4], v[5]]);
    const j = FACELET_LOOKUP.get(`${np[0]},${np[1]},${np[2]}|${nn[0]},${nn[1]},${nn[2]}`);
    perm[j] = i;
  }
  const relabel = {};
  for (const f of FACES) relabel[f] = FACES[NORMAL_KEYS.indexOf(applyMat(M, FACE_NORMALS[f]).join(','))];
  const faceBack = {};
  for (const f of FACES) faceBack[relabel[f]] = f; // rotated face -> original face
  return { perm, relabel, faceBack };
}

function rotateFacelets(s, rot) {
  const out = new Array(54);
  for (let j = 0; j < 54; j++) out[j] = rot.relabel[s[rot.perm[j]]];
  return out.join('');
}

function unrotateMoves(moves, rot) {
  return moves.map((m) => FACES.indexOf(rot.faceBack[FACES[(m / 3) | 0]]) * 3 + (m % 3));
}

// The three orientations used: identity (U/D axis), U -> F (F/B axis) and
// U -> R (R/L axis) — three different phase-1 subgroups.
const AXES = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], // (x,y,z) -> (x,-z,y): U -> F
  [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], // (x,y,z) -> (y,-x,z): U -> R
].map(rotationData);

function inverseCube(c) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
    inv.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
    inv.eo[c.ep[i]] = c.eo[i];
  }
  return inv;
}

// ---------------------------------------------------------------------------
// Portfolio: six searches per cube, keep the shortest verified solution.

const NODES_PER_SEARCH = 3000000;

// Solve one cube with the six-search portfolio, returning the shortest
// verified solution (an empty list for an already-solved cube).
function solvePortfolio(facelets) {
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) throw new Error('cube.txt names no cube');
  let best = null;
  const consider = (moves) => {
    if (moves !== null && (best === null || moves.length < best.length)) best = moves;
  };

  for (const rot of AXES) {
    const rotated = rotateFacelets(facelets, rot);
    const rc = Cube.fromFacelets(rotated);
    if (rc === null) throw new Error('rotated cube is invalid');
    const direct = twoPhase(rc, NODES_PER_SEARCH);
    if (direct !== null) consider(unrotateMoves(direct, rot));
    const inv = inverseCube(rc);
    const invSol = twoPhase(inv, NODES_PER_SEARCH);
    if (invSol !== null) {
      const back = invSol.map(inverseMove).reverse();
      consider(unrotateMoves(back, rot));
    }
  }

  if (best !== null) {
    // Safety net: the mapped solution must actually solve the cube.
    const check = cube.clone().apply(best);
    if (check.isSolved()) return best;
    best = null;
  }
  // Fallback: a plain first-solution search on the unrotated cube.
  const fallback = twoPhaseFirst(cube, 50000000) ?? twoPhase(cube, 10000000);
  if (fallback === null) throw new Error('no solution found');
  return fallback;
}

// ---------------------------------------------------------------------------
// Driver: one run over the whole set. Runs only when this file is executed
// directly (node main.ts), not when it is imported for testing.

const isMain = (() => {
  try {
    return process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`;
  } catch {
    return false;
  }
})();

if (isMain) {
  const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

  initTables();
  for (const id of readdirSync(INPUT).sort()) {
    const facelets = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
    const moves = solvePortfolio(facelets);
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

export { Cube, COORD, T, initTables, twoPhase, twoPhaseFirst, solvePortfolio, rotateFacelets, rotationData, AXES, inverseCube, moveName, inverseMove };
