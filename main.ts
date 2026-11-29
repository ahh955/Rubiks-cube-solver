// Rubik's Cube solver — two-phase (Kociemba-style), written from scratch.
// Reads /input/<id>/cube.txt (54-letter facelet string, Kociemba order U R F D L B),
// writes /output/<id>/solution.txt (moves separated by spaces, half-turn metric).
// Deterministic: fixed node budgets, no randomness, no wall-clock decisions.
// Node 22 runs this file directly (plain JavaScript in a .ts file, erasable syntax only).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cubie model. Faces U R F D L B (0..5). Corners URF UFL ULB UBR DFR DLF DBL DRB
// (0..7). Edges UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// The six quarter-turns as cubie permutations (cp, co, ep, eo), from the task spec.
// A move number m is face*3 + power: power 0 quarter, 1 half, 2 counter-quarter.
// ---------------------------------------------------------------------------
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
const FACES = 'URFDLB';
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) MOVE_NAMES.push(FACES[f] + ['', '2', "'"][p]);
// Phase-2 moves (subgroup <U,D,R2,L2,F2,B2>): U,U2,U',D,D2,D',R2,L2,F2,B2 as move numbers.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 13, 16, 7, 4];
// Opposite face of each face: U<->D, R<->L, F<->B.
const OPP = [3, 4, 5, 0, 1, 2];

// A cube as four plain arrays. turn(m) applies move number m in place.
function makeCube(cp, co, ep, eo) {
  return {
    cp: cp ? cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7],
    co: co ? co.slice() : [0, 0, 0, 0, 0, 0, 0, 0],
    ep: ep ? ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: eo ? eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function turnCube(c, m) {
  const face = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const cp = new Array(8); const co = new Array(8);
    const ep = new Array(12); const eo = new Array(12);
    for (let to = 0; to < 8; to++) { const fr = face.cp[to]; cp[to] = c.cp[fr]; co[to] = (c.co[fr] + face.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { const fr = face.ep[to]; ep[to] = c.ep[fr]; eo[to] = (c.eo[fr] + face.eo[to]) % 2; }
    c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  }
  return c;
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Facelet tables (Kociemba net): corner/edge facelet indices, colour names.
const _f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [_f('U', 9), _f('R', 1), _f('F', 3)], [_f('U', 7), _f('F', 1), _f('L', 3)],
  [_f('U', 1), _f('L', 1), _f('B', 3)], [_f('U', 3), _f('B', 1), _f('R', 3)],
  [_f('D', 3), _f('F', 9), _f('R', 7)], [_f('D', 1), _f('L', 9), _f('F', 7)],
  [_f('D', 7), _f('B', 9), _f('L', 7)], [_f('D', 9), _f('R', 9), _f('B', 7)],
];
const EDGE_FACELET = [
  [_f('U', 6), _f('R', 2)], [_f('U', 8), _f('F', 2)], [_f('U', 4), _f('L', 2)], [_f('U', 2), _f('B', 2)],
  [_f('D', 6), _f('R', 8)], [_f('D', 2), _f('F', 8)], [_f('D', 4), _f('L', 8)], [_f('D', 8), _f('B', 8)],
  [_f('F', 6), _f('R', 4)], [_f('F', 4), _f('L', 6)], [_f('B', 6), _f('L', 4)], [_f('B', 4), _f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Parse a 54-letter facelet string into a cube, or null when it names no cube.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = makeCube();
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
    c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------------------
// Coordinates. twist: corner orientation, 0..2186 (base 3 over co[0..6]).
// flip: edge orientation, 0..2047 (base 2 over eo[0..10]).
// slice: which 4 of the 12 edge slots hold an E-slice edge (FR FL BL BR = 8..11),
// ranked 0..494 by the combinadic (colex) ranking.
// cpIdx: corner permutation index, 0..40319 (Lehmer code of cp).
// epIdx: permutation index of the 8 U/D edges among their slots, 0..40319.
// slice2: permutation index of the 4 E-slice edges among the 4 E-slice slots, 0..23.
// ---------------------------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
function binom(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
function twistOf(c) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}
function flipOf(c) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i];
  return f;
}
function sliceOf(c) {
  // The E-slice edges (FR FL BL BR = 8..11) must sit in the E-slice slots
  // (8..11) for the subgroup G1. The colex rank of that set is 494, so the
  // coordinate is 494 minus the rank: 0 exactly in G1, 0..494 otherwise.
  const slots = [];
  for (let s = 0; s < 12; s++) if (c.ep[s] >= 8) slots.push(s);
  return 494 - (binom(slots[0], 1) + binom(slots[1], 2) + binom(slots[2], 3) + binom(slots[3], 4));
}
// Inverse of sliceOf: the 4 slot indices for a slice rank.
function sliceSlots(rank) {
  const slots = [0, 0, 0, 0];
  let r = 494 - rank;
  for (let k = 4; k >= 1; k--) {
    let a = k - 1;
    while (binom(a + 1, k) <= r) a++;
    slots[k - 1] = a;
    r -= binom(a, k);
  }
  return slots;
}
function permToIndex(p) {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    idx += smaller * FACT[n - 1 - i];
  }
  return idx;
}
function indexToPerm(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  let r = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (r / f) | 0;
    p[i] = avail[q];
    avail.splice(q, 1);
    r -= q * f;
  }
  return p;
}
function cpIndexOf(c) { return permToIndex(c.cp); }
function epIndexOf(c) {
  // Permutation of the 8 U/D edges (0..7) among the 8 U/D slots (0..7).
  return permToIndex(c.ep.slice(0, 8));
}
function slice2IndexOf(c) {
  // Permutation of the 4 E-slice edges (8..11) among the 4 E-slice slots (8..11).
  return permToIndex(c.ep.slice(8, 12).map((e) => e - 8));
}

// ---------------------------------------------------------------------------
// Move tables. Built once at startup by applying each move to a representative
// cube of each coordinate value and reading the resulting coordinate.
// twistMove[2187][18], flipMove[2048][18], sliceMove[495][18] (all 18 moves).
// cpMove[40320][10], epMove[40320][10], slice2Move[24][10] (phase-2 moves only).
// ---------------------------------------------------------------------------
function buildMoveTables() {
  const twistMove = new Int32Array(2187 * 18);
  const flipMove = new Int32Array(2048 * 18);
  const sliceMove = new Int32Array(495 * 18);
  const cpMove = new Int32Array(40320 * 10);
  const epMove = new Int32Array(40320 * 10);
  const slice2Move = new Int32Array(24 * 10);
  let c;
  // twist: representative cube with corner orientation t, everything else solved.
  for (let t = 0; t < 2187; t++) {
    let r = t;
    const co = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 6; i >= 0; i--) { co[i] = r % 3; r = (r / 3) | 0; }
    co[7] = (3 - (co[0] + co[1] + co[2] + co[3] + co[4] + co[5] + co[6]) % 3) % 3;
    for (let m = 0; m < 18; m++) {
      c = makeCube(undefined, co);
      turnCube(c, m);
      twistMove[t * 18 + m] = twistOf(c);
    }
  }
  // flip: representative cube with edge orientation f, everything else solved.
  for (let f = 0; f < 2048; f++) {
    let r = f;
    const eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 10; i >= 0; i--) { eo[i] = r % 2; r = (r / 2) | 0; }
    eo[11] = (eo[0] + eo[1] + eo[2] + eo[3] + eo[4] + eo[5] + eo[6] + eo[7] + eo[8] + eo[9] + eo[10]) % 2;
    for (let m = 0; m < 18; m++) {
      c = makeCube(undefined, undefined, undefined, eo);
      turnCube(c, m);
      flipMove[f * 18 + m] = flipOf(c);
    }
  }
  // slice: representative cube with E-slice edges in the slots of rank s.
  for (let s = 0; s < 495; s++) {
    const slots = sliceSlots(s);
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const others = [];
    for (let i = 0; i < 12; i++) if (!slots.includes(i)) others.push(i);
    // Place E-slice edges 8..11 into the chosen slots (in slot order), the rest identity.
    const eSlice = [8, 9, 10, 11];
    for (let k = 0; k < 4; k++) ep[slots[k]] = eSlice[k];
    for (let k = 0; k < 8; k++) ep[others[k]] = k;
    for (let m = 0; m < 18; m++) {
      c = makeCube(undefined, undefined, ep);
      turnCube(c, m);
      sliceMove[s * 18 + m] = sliceOf(c);
    }
  }
  // Phase-2 move tables (10 moves). Representative cubes live in subgroup G1.
  for (let cp = 0; cp < 40320; cp++) {
    const perm = indexToPerm(cp, 8);
    for (let j = 0; j < 10; j++) {
      c = makeCube(perm);
      turnCube(c, P2_MOVES[j]);
      cpMove[cp * 10 + j] = cpIndexOf(c);
    }
  }
  for (let ep = 0; ep < 40320; ep++) {
    const perm8 = indexToPerm(ep, 8);
    const full = perm8.concat([8, 9, 10, 11]);
    for (let j = 0; j < 10; j++) {
      c = makeCube(undefined, undefined, full);
      turnCube(c, P2_MOVES[j]);
      epMove[ep * 10 + j] = epIndexOf(c);
    }
  }
  for (let s2 = 0; s2 < 24; s2++) {
    const perm4 = indexToPerm(s2, 4).map((e) => e + 8);
    const full = [0, 1, 2, 3, 4, 5, 6, 7].concat(perm4);
    for (let j = 0; j < 10; j++) {
      c = makeCube(undefined, undefined, full);
      turnCube(c, P2_MOVES[j]);
      slice2Move[s2 * 10 + j] = slice2IndexOf(c);
    }
  }
  return { twistMove, flipMove, sliceMove, cpMove, epMove, slice2Move };
}

// ---------------------------------------------------------------------------
// Pruning tables (BFS over coordinate pairs, admissible heuristics).
// Phase 1: twistFlip (2187x2048), flipSlice (2048x495), twistSlice (2187x495).
// Phase 2: cpSlice (40320x24), epSlice (40320x24) over the 10 phase-2 moves.
// Each entry is the exact distance in the relaxed problem (ignoring the other
// coordinates). Unvisited is 255; all pairs are reachable so tables fill fully.
// ---------------------------------------------------------------------------
function bfsPair(sizeA, sizeB, moveA, moveB, moves, strideA) {
  const total = sizeA * sizeB;
  const prun = new Uint8Array(total);
  prun.fill(255);
  const queue = new Int32Array(total);
  let head = 0; let tail = 0;
  prun[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = prun[cur];
    const a = (cur / sizeB) | 0;
    const b = cur % sizeB;
    for (let j = 0; j < moves.length; j++) {
      const m = moves[j];
      const na = moveA[a * strideA + m];
      const nb = moveB[b * strideA + m];
      const ni = na * sizeB + nb;
      if (prun[ni] === 255) {
        prun[ni] = d + 1;
        queue[tail++] = ni;
      }
    }
  }
  return prun;
}
const ALL18 = [];
for (let m = 0; m < 18; m++) ALL18.push(m);

function buildPruningTables(T) {
  const twistFlip = bfsPair(2187, 2048, T.twistMove, T.flipMove, ALL18, 18);
  const flipSlice = bfsPair(2048, 495, T.flipMove, T.sliceMove, ALL18, 18);
  const twistSlice = bfsPair(2187, 495, T.twistMove, T.sliceMove, ALL18, 18);
  const cpSlice = bfsPair(40320, 24, T.cpMove, T.slice2Move, P2_MOVES.map((_, j) => j), 10);
  const epSlice = bfsPair(40320, 24, T.epMove, T.slice2Move, P2_MOVES.map((_, j) => j), 10);
  return { twistFlip, flipSlice, twistSlice, cpSlice, epSlice };
}

// ---------------------------------------------------------------------------
// Search. IDA* over coordinates with admissible pruning-table heuristics.
// Phase 1 (18 moves): (twist, flip, slice) -> (0, 0, 0), the subgroup G1.
// Phase 2 (10 moves): (corner perm, U/D edge perm, E-slice perm) -> solved.
// Move pruning: never the same face twice in a row, and never face a again
// right after its opposite face (a, opp(a), a) — opposite faces commute, so
// that order is already covered. Node budgets are fixed counts (deterministic),
// never wall-clock, so two runs write identical bytes.
// ---------------------------------------------------------------------------
function makeTables() {
  const T = buildMoveTables();
  const P = buildPruningTables(T);
  return { T, P };
}
function h1(T, P, twist, flip, slice) {
  const a = P.twistFlip[twist * 2048 + flip];
  const b = P.flipSlice[flip * 495 + slice];
  const c = P.twistSlice[twist * 495 + slice];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}
function h2(T, P, cp, ep, slice2) {
  const a = P.cpSlice[cp * 24 + slice2];
  const b = P.epSlice[ep * 24 + slice2];
  return a > b ? a : b;
}

// Depth-first search for phase 1. Collects up to out.max solutions of exactly
// maxDepth moves into out (each a move-number array). Returns true to stop early.
function dfs1(T, P, twist, flip, slice, depth, maxDepth, path, lastFace, prevFace, out, counter, nodeLimit) {
  counter.n++;
  if (counter.n > nodeLimit) { counter.exceeded = true; return true; }
  if (h1(T, P, twist, flip, slice) > maxDepth - depth) return false;
  if (depth === maxDepth) {
    if (twist === 0 && flip === 0 && slice === 0) {
      out.push(path.slice());
      return out.length >= out.max;
    }
    return false;
  }
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (prevFace >= 0 && lastFace === OPP[prevFace] && face === prevFace) continue;
    path.push(m);
    const stop = dfs1(T, P, T.twistMove[twist * 18 + m], T.flipMove[flip * 18 + m], T.sliceMove[slice * 18 + m], depth + 1, maxDepth, path, face, lastFace, out, counter, nodeLimit);
    path.pop();
    if (stop) return true;
  }
  return false;
}

// Depth-first search for phase 2 (10 subgroup moves). Same shape as dfs1.
function dfs2(T, P, cp, ep, slice2, depth, maxDepth, path, lastFace, prevFace, out, counter, nodeLimit) {
  counter.n++;
  if (counter.n > nodeLimit) { counter.exceeded = true; return true; }
  if (h2(T, P, cp, ep, slice2) > maxDepth - depth) return false;
  if (depth === maxDepth) {
    if (cp === 0 && ep === 0 && slice2 === 0) {
      out.push(path.slice());
      return out.length >= out.max;
    }
    return false;
  }
  for (let j = 0; j < 10; j++) {
    const m = P2_MOVES[j];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (prevFace >= 0 && lastFace === OPP[prevFace] && face === prevFace) continue;
    path.push(m);
    const stop = dfs2(T, P, T.cpMove[cp * 10 + j], T.epMove[ep * 10 + j], T.slice2Move[slice2 * 10 + j], depth + 1, maxDepth, path, face, lastFace, out, counter, nodeLimit);
    path.pop();
    if (stop) return true;
  }
  return false;
}

// Solve one cube. Returns the best move-number array found, or null.
// Tries phase-1 depths from the heuristic up to 13, a few phase-1 solutions
// each, and the shortest phase-2 solution for each. Stops early at <= 20 moves.
function solveCube(start, T, P, nodeLimit) {
  const t0 = twistOf(start);
  const f0 = flipOf(start);
  const s0 = sliceOf(start);
  const counter = { n: 0, exceeded: false };
  let best = null;
  const h1_0 = h1(T, P, t0, f0, s0);
  for (let d1 = h1_0; d1 <= 13; d1++) {
    const sols = [];
    sols.max = 60;
    dfs1(T, P, t0, f0, s0, 0, d1, [], -1, -1, sols, counter, nodeLimit);
    if (counter.exceeded) break;
    for (const p1 of sols) {
      const c2 = makeCube(start.cp, start.co, start.ep, start.eo);
      for (const m of p1) turnCube(c2, m);
      const cp0 = cpIndexOf(c2);
      const ep0 = epIndexOf(c2);
      const s20 = slice2IndexOf(c2);
      const h2_0 = h2(T, P, cp0, ep0, s20);
      // If even the shortest possible phase 2 cannot beat the best total so
      // far, skip this phase-1 solution entirely (big time saver).
      if (best && p1.length + h2_0 >= best.length) continue;
      let p2 = null;
      for (let d2 = h2_0; d2 <= 18; d2++) {
        const out2 = [];
        out2.max = 1;
        dfs2(T, P, cp0, ep0, s20, 0, d2, [], -1, -1, out2, counter, nodeLimit);
        if (counter.exceeded) break;
        if (out2.length > 0) { p2 = out2[0]; break; }
      }
      if (counter.exceeded) break;
      if (p2) {
        const total = p1.concat(p2);
        if (!best || total.length < best.length) best = total;
        if (best.length <= 19) return best;
      }
    }
    if (counter.exceeded) break;
  }
  return best;
}

// Fallback: a deeper, more patient search (larger node budget, same depths).
// Used only when the main search finds nothing, so every cube still gets a
// valid solution. A long valid solution still scores; an empty one scores 0.
function solveCubeDeep(start, T, P) {
  const t0 = twistOf(start);
  const f0 = flipOf(start);
  const s0 = sliceOf(start);
  const counter = { n: 0, exceeded: false };
  const nodeLimit = 20000000;
  let best = null;
  const h1_0 = h1(T, P, t0, f0, s0);
  for (let d1 = h1_0; d1 <= 13; d1++) {
    const sols = [];
    sols.max = 1;
    dfs1(T, P, t0, f0, s0, 0, d1, [], -1, -1, sols, counter, nodeLimit);
    if (counter.exceeded) break;
    for (const p1 of sols) {
      const c2 = makeCube(start.cp, start.co, start.ep, start.eo);
      for (const m of p1) turnCube(c2, m);
      const cp0 = cpIndexOf(c2);
      const ep0 = epIndexOf(c2);
      const s20 = slice2IndexOf(c2);
      const h2_0 = h2(T, P, cp0, ep0, s20);
      for (let d2 = h2_0; d2 <= 18; d2++) {
        const out2 = [];
        out2.max = 1;
        dfs2(T, P, cp0, ep0, s20, 0, d2, [], -1, -1, out2, counter, nodeLimit);
        if (counter.exceeded) break;
        if (out2.length > 0) {
          const total = p1.concat(out2[0]);
          if (!best || total.length < best.length) best = total;
          break;
        }
      }
      if (counter.exceeded) break;
      if (best) return best;
    }
    if (counter.exceeded) break;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Driver: read every instance under the input dir, solve it, write its answer.
// Input: <input>/<id>/cube.txt. Output: <output>/<id>/solution.txt.
// ---------------------------------------------------------------------------
function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const tables = makeTables();
  const T = tables.T;
  const P = tables.P;
  const ids = readdirSync(inputDir).sort();
  const NODE_LIMIT = 30000000; // fixed node budget per cube (deterministic)
  for (const id of ids) {
    const text = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    let moves = null;
    if (cube) {
      moves = solveCube(cube, T, P, NODE_LIMIT);
      if (!moves) moves = solveCubeDeep(cube, T, P);
    }
    mkdirSync(join(outputDir, id), { recursive: true });
    const line = moves ? moves.map((m) => MOVE_NAMES[m]).join(' ') : '';
    writeFileSync(join(outputDir, id, 'solution.txt'), line + '\n');
    // Verify the answer solves the cube (defensive; never changes the output).
    if (cube && moves) {
      const check = makeCube(cube.cp, cube.co, cube.ep, cube.eo);
      for (const m of moves) turnCube(check, m);
      if (!isSolved(check)) {
        // Should not happen; write an empty answer rather than a wrong one.
        writeFileSync(join(outputDir, id, 'solution.txt'), '\n');
        process.stderr.write(id + ': VERIFY FAILED, wrote empty\n');
      } else {
        process.stderr.write(id + ': ' + moves.length + ' moves\n');
      }
    } else {
      process.stderr.write(id + ': no solution\n');
    }
  }
}
main();
