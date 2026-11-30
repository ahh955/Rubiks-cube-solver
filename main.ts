// Rubik's Cube solver v2 — two-phase (Kociemba-style), written from scratch.
// Node 22, standard library only. No network, no wall clock, no files outside
// the repository. Deterministic: every search is bounded by NODE COUNT, never
// by the clock, so two runs write identical bytes.
//
// Method: phase 1 searches (IDA*) for a short sequence into the subgroup
// G1 = <U,D,R2,L2,F2,B2> using the twist/flip/slice coordinates with pair
// pruning tables; phase 2 searches inside G1 using the corner-permutation,
// UD-edge-permutation and slice-permutation coordinates, again with pair
// pruning tables. Several phase-1 paths are tried at several depths and the
// shortest total is kept. All move and pruning tables are built at startup
// by BFS; nothing is shipped as data.
import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------- cube model
// Faces U=0, R=1, F=2, D=3, L=4, B=5. A move number is face*3+power where
// power 0 is a quarter turn, 1 a half turn, 2 a counter-quarter turn.
// BASIC[face] is the clockwise quarter turn of that face as cubie
// permutations and orientation deltas (the kit's cube.mjs task spec).
const FACES = "URFDLB";
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// The 18 moves as cubie effects, composed from the quarter turns.
const MOVES: { cp: number[]; co: number[]; ep: number[]; eo: number[] }[] = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    const cp = [0, 1, 2, 3, 4, 5, 6, 7];
    const co = [0, 0, 0, 0, 0, 0, 0, 0];
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k <= p; k++) {
      const b = BASIC[f];
      const ncp = new Array<number>(8);
      const nco = new Array<number>(8);
      const nep = new Array<number>(12);
      const neo = new Array<number>(12);
      for (let t = 0; t < 8; t++) { const s = b.cp[t]; ncp[t] = cp[s]; nco[t] = (co[s] + b.co[t]) % 3; }
      for (let t = 0; t < 12; t++) { const s = b.ep[t]; nep[t] = ep[s]; neo[t] = (eo[s] + b.eo[t]) % 2; }
      for (let t = 0; t < 8; t++) { cp[t] = ncp[t]; co[t] = nco[t]; }
      for (let t = 0; t < 12; t++) { ep[t] = nep[t]; eo[t] = neo[t]; }
    }
    MOVES.push({ cp, co, ep, eo });
  }
}
const moveName = (m: number): string => FACES[(m / 3) | 0] + ["", "2", "'"][m % 3];
// Opposite face of f (U<->D, R<->L, F<->B).
const OPP = [3, 4, 5, 0, 1, 2];

// A cube in cubie form.
interface Cube { cp: number[]; co: number[]; ep: number[]; eo: number[] }
const solvedCube = (): Cube => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
function applyMove(c: Cube, m: number): Cube {
  const mv = MOVES[m];
  const cp = new Array<number>(8); const co = new Array<number>(8);
  const ep = new Array<number>(12); const eo = new Array<number>(12);
  for (let t = 0; t < 8; t++) { const s = mv.cp[t]; cp[t] = c.cp[s]; co[t] = (c.co[s] + mv.co[t]) % 3; }
  for (let t = 0; t < 12; t++) { const s = mv.ep[t]; ep[t] = c.ep[s]; eo[t] = (c.eo[s] + mv.eo[t]) % 2; }
  return { cp, co, ep, eo };
}
function isSolved(c: Cube): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Facelet order (Kociemba): faces U,R,F,D,L,B, nine facelets each.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ["URF", "UFL", "ULB", "UBR", "DFR", "DLF", "DBL", "DRB"];
const EDGE_COLOR = ["UR", "UF", "UL", "UB", "DR", "DF", "DL", "DB", "FR", "FL", "BL", "BR"];
function cubeFromFacelets(s: string): Cube | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== "U" && s[CORNER_FACELET[i][ori]] !== "D") ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j; c.eo[i] = o;
  }
  if (cubeToFacelets(c) !== s) return null;
  return c;
}
// The facelet string of a cube (round-trip check for the parser).
function cubeToFacelets(c: Cube): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join("");
}

// ---------------------------------------------------------------- coordinates
// twist 0..2186 = sum co[i]*3^i (i=0..6); flip 0..2047 = sum eo[i]*2^i
// (i=0..10); slice 0..494 = colex rank of the 4 positions holding the slice
// edges (FR,FL,BL,BR = edges 8..11); 494 means the slice edges sit in the
// four slice slots, i.e. the cube is in G1.
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const Cnk: number[][] = [];
for (let n = 0; n <= 12; n++) { Cnk.push([]); for (let k = 0; k <= 4; k++) Cnk[n][k] = k === 0 ? 1 : k > n ? 0 : Cnk[n - 1][k - 1] + Cnk[n - 1][k]; }
function twistOf(c: Cube): number { let t = 0; for (let i = 0; i < 7; i++) t += c.co[i] * POW3[i]; return t; }
function flipOf(c: Cube): number { let t = 0; for (let i = 0; i < 11; i++) t += c.eo[i] * (1 << i); return t; }
function sliceOf(c: Cube): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  return Cnk[pos[0]][1] + Cnk[pos[1]][2] + Cnk[pos[2]][3] + Cnk[pos[3]][4];
}
function cpOf(c: Cube): number {
  let idx = 0; const used = new Array<boolean>(8).fill(false);
  for (let i = 0; i < 8; i++) { let smaller = 0; for (let j = 0; j < c.cp[i]; j++) if (!used[j]) smaller++; idx += smaller * FACT[7 - i]; used[c.cp[i]] = true; }
  return idx;
}
function epUDOf(c: Cube): number {
  // Lehmer code of the 8 UD edges (0..7) over positions 0..7.
  let idx = 0; const used = new Array<boolean>(8).fill(false);
  for (let i = 0; i < 8; i++) { const e = c.ep[i]; let smaller = 0; for (let j = 0; j < e; j++) if (!used[j]) smaller++; idx += smaller * FACT[7 - i]; used[e] = true; }
  return idx;
}
function slicePermOf(c: Cube): number {
  let idx = 0; const used = new Array<boolean>(4).fill(false);
  for (let i = 0; i < 4; i++) { const e = c.ep[8 + i] - 8; let smaller = 0; for (let j = 0; j < e; j++) if (!used[j]) smaller++; idx += smaller * FACT[3 - i]; used[e] = true; }
  return idx;
}
// Decode a coordinate back into a cube (identity elsewhere).
function cubeFromTwist(t: number): Cube {
  const c = solvedCube(); let s = 0;
  for (let i = 0; i < 7; i++) { c.co[i] = t % 3; s += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (s % 3)) % 3;
  return c;
}
function cubeFromFlip(t: number): Cube {
  const c = solvedCube(); let s = 0;
  for (let i = 0; i < 11; i++) { c.eo[i] = t % 2; s += c.eo[i]; t = (t / 2) | 0; }
  c.eo[11] = s % 2;
  return c;
}
function cubeFromSlice(rank: number): Cube {
  const c = solvedCube();
  const pos: number[] = [];
  let r = rank;
  for (let k = 4; k >= 1; k--) { let n = k - 1; while (Cnk[n + 1][k] <= r) n++; pos.push(n); r -= Cnk[n][k]; }
  pos.sort((a, b) => a - b);
  // Place slice edges 8..11 at pos[], the other edges in order elsewhere.
  const ep2 = new Array<number>(12); let si = 0; let ni = 0;
  const nonSlice = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 12; i++) ep2[i] = pos.includes(i) ? 8 + si++ : nonSlice[ni++];
  c.ep = ep2;
  return c;
}
function cubeFromCp(idx: number): Cube {
  const c = solvedCube();
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) { const f = FACT[7 - i]; const q = (idx / f) | 0; idx -= q * f; c.cp[i] = avail.splice(q, 1)[0]; }
  return c;
}
function cubeFromEpUD(idx: number): Cube {
  const c = solvedCube();
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) { const f = FACT[7 - i]; const q = (idx / f) | 0; idx -= q * f; c.ep[i] = avail.splice(q, 1)[0]; }
  return c;
}
function cubeFromSlicePerm(idx: number): Cube {
  const c = solvedCube();
  const avail = [8, 9, 10, 11];
  for (let i = 0; i < 4; i++) { const f = FACT[3 - i]; const q = (idx / f) | 0; idx -= q * f; c.ep[8 + i] = avail.splice(q, 1)[0]; }
  return c;
}

// ---------------------------------------------------------------- move tables
// Built once at startup by decode -> apply move -> encode.
function buildMoveTable(n: number, fromCoord: (v: number) => Cube, toCoord: (c: Cube) => number): Uint16Array {
  const tab = new Uint16Array(n * 18);
  for (let v = 0; v < n; v++) {
    const c = fromCoord(v);
    for (let m = 0; m < 18; m++) tab[v * 18 + m] = toCoord(applyMove(c, m));
  }
  return tab;
}
const TWIST_N = 2187, FLIP_N = 2048, SLICE_N = 495;
const twistMove = buildMoveTable(TWIST_N, cubeFromTwist, twistOf);
const flipMove = buildMoveTable(FLIP_N, cubeFromFlip, flipOf);
const sliceMove = buildMoveTable(SLICE_N, cubeFromSlice, sliceOf);
// G1 moves (phase 2): U,U2,U',D,D2,D',R2,L2,F2,B2.
const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const CP_N = 40320, EP_N = 40320, SP_N = 24;
function buildMoveTableG1(n: number, fromCoord: (v: number) => Cube, toCoord: (c: Cube) => number): Uint16Array {
  const tab = new Uint16Array(n * 10);
  for (let v = 0; v < n; v++) {
    const c = fromCoord(v);
    for (let k = 0; k < 10; k++) tab[v * 10 + k] = toCoord(applyMove(c, G1_MOVES[k]));
  }
  return tab;
}
const cpMove = buildMoveTableG1(CP_N, cubeFromCp, cpOf);
const epMove = buildMoveTableG1(EP_N, cubeFromEpUD, epUDOf);
const spMove = buildMoveTableG1(SP_N, cubeFromSlicePerm, slicePermOf);

// ---------------------------------------------------------------- pruning tables
// BFS distances. Single-coordinate tables are tiny; the pair tables are the
// strong heuristic. A pair state (a,b) is indexed a*B+b.
function bfsSingle(n: number, move: Uint16Array, stride: number): Uint8Array {
  const dist = new Uint8Array(n).fill(255);
  const q = new Int32Array(n); let qh = 0, qt = 0;
  dist[0] = 0; q[qt++] = 0;
  while (qh < qt) {
    const s = q[qh++]; const d = dist[s] + 1;
    for (let m = 0; m < stride; m++) { const t = move[s * stride + m]; if (dist[t] === 255) { dist[t] = d; q[qt++] = t; } }
  }
  return dist;
}
function bfsPair(na: number, nb: number, moveA: Uint16Array, moveB: Uint16Array, stride: number, goalB: number): Uint8Array {
  const N = na * nb;
  const dist = new Uint8Array(N).fill(255);
  const q = new Int32Array(N); let qh = 0, qt = 0;
  const start = 0 * nb + goalB;
  dist[start] = 0; q[qt++] = start;
  while (qh < qt) {
    const s = q[qh++]; const d = dist[s] + 1;
    const a = (s / nb) | 0; const b = s % nb;
    for (let m = 0; m < stride; m++) {
      const t = moveA[a * stride + m] * nb + moveB[b * stride + m];
      if (dist[t] === 255) { dist[t] = d; q[qt++] = t; }
    }
  }
  return dist;
}
const twistDist = bfsSingle(TWIST_N, twistMove, 18);
const flipDist = bfsSingle(FLIP_N, flipMove, 18);
const sliceDist = bfsSingle(SLICE_N, sliceMove, 18);
const flipSliceDist = bfsPair(FLIP_N, SLICE_N, flipMove, sliceMove, 18, 494);
const twistSliceDist = bfsPair(TWIST_N, SLICE_N, twistMove, sliceMove, 18, 494);
const cpDist = bfsSingle(CP_N, cpMove, 10);
const epDist = bfsSingle(EP_N, epMove, 10);
const spDist = bfsSingle(SP_N, spMove, 10);
const cpSliceDist = bfsPair(CP_N, SP_N, cpMove, spMove, 10, 0);
const epSliceDist = bfsPair(EP_N, SP_N, epMove, spMove, 10, 0);

// ---------------------------------------------------------------- search
// Shared deterministic node budget (counts node expansions, never the clock).
const budget = { left: 0 };
function h1(tw: number, fl: number, sl: number): number {
  const a = flipSliceDist[fl * SLICE_N + sl];
  const b = twistSliceDist[tw * SLICE_N + sl];
  return a > b ? a : b;
}
function h2(cp: number, ep: number, sp: number): number {
  const a = cpSliceDist[cp * SP_N + sp];
  const b = epSliceDist[ep * SP_N + sp];
  return a > b ? a : b;
}
// Phase-2 IDA*: shortest G1 sequence from (cp,ep,sp), length <= maxLen.
// Returns the move list (G1 move indices 0..9) or null.
function phase2(cp0: number, ep0: number, sp0: number, maxLen: number): number[] | null {
  if (cp0 === 0 && ep0 === 0 && sp0 === 0) return [];
  if (!(maxLen >= 0)) return null;
  if (maxLen > 24) maxLen = 24;
  const path = new Array<number>(maxLen);
  let found: number[] | null = null;
  const dfs = (cp: number, ep: number, sp: number, depth: number, bound: number, prevFace: number, prev2Face: number): boolean => {
    if (budget.left <= 0) return false;
    budget.left--;
    const h = h2(cp, ep, sp);
    if (h === 0) { found = path.slice(0, depth); return true; }
    if (depth + h > bound) return false;
    for (let k = 0; k < 10; k++) {
      const m = G1_MOVES[k]; const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (face === prev2Face && prevFace === OPP[prev2Face]) continue;
      path[depth] = k;
      if (dfs(cpMove[cp * 10 + k], epMove[ep * 10 + k], spMove[sp * 10 + k], depth + 1, bound, face, prevFace)) return true;
      if (budget.left <= 0) return false;
    }
    return false;
  };
  for (let bound = h2(cp0, ep0, sp0); bound <= maxLen; bound++) {
    found = null;
    if (dfs(cp0, ep0, sp0, 0, bound, -1, -1)) return found;
    if (budget.left <= 0) return null;
  }
  return null;
}
// Phase-1 DFS enumerating up to maxCount distinct sequences reaching G1
// with length <= bound. Calls onFound(seq, cubeAfter) for each; stops early
// when onFound returns false. The move order rotates with depth (a fixed,
// deterministic rotation) so the solutions found at one depth differ in
// their early moves from those found at another — otherwise consecutive
// solutions share long prefixes and lead to near-identical phase-2 lengths.
function enumPhase1(tw0: number, fl0: number, sl0: number, bound: number, maxCount: number, onFound: (seq: number[], tw: number, fl: number, sl: number) => boolean): number {
  let count = 0;
  const path = new Array<number>(bound);
  const dfs = (tw: number, fl: number, sl: number, depth: number, prevFace: number, prev2Face: number): boolean => {
    if (budget.left <= 0) return false;
    budget.left--;
    const h = h1(tw, fl, sl);
    if (h === 0) {
      count++;
      if (!onFound(path.slice(0, depth), tw, fl, sl)) return false;
      return count < maxCount;
    }
    if (depth + h > bound) return true;
    if (depth >= bound) return true;
    const rot = (depth * 7) % 18;
    for (let k = 0; k < 18; k++) {
      const m = (k + rot) % 18;
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (face === prev2Face && prevFace === OPP[prev2Face]) continue;
      path[depth] = m;
      if (!dfs(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], depth + 1, face, prevFace)) return false;
      if (budget.left <= 0) return false;
    }
    return true;
  };
  dfs(tw0, fl0, sl0, 0, -1, -1);
  return count;
}

// Solve one cube. Returns the move list (move numbers 0..17).
// perCubeNodes bounds the whole search for this cube.
function solveCube(cube: Cube, par: number, perCubeNodes: number): number[] {
  budget.left = perCubeNodes;
  const tw0 = twistOf(cube), fl0 = flipOf(cube), sl0 = sliceOf(cube);
  if (tw0 === 0 && fl0 === 0 && sl0 === 494 && isSolved(cube)) return [];
  let bestLen = Infinity;
  let bestSeq: number[] = [];
  const h0 = h1(tw0, fl0, sl0);
  // Fallback: a plain first solution, so we always have something valid.
  const first = ((): number[] | null => {
    let seq: number[] | null = null;
    enumPhase1(tw0, fl0, sl0, h0 + 2, 1, (p1) => {
      const g1 = p1.reduce((c, m) => applyMove(c, m), cube);
      const p2 = phase2(cpOf(g1), epUDOf(g1), slicePermOf(g1), 18);
      if (p2) { seq = [...p1, ...p2.map((k) => G1_MOVES[k])]; return false; }
      return true;
    });
    return seq;
  })();
  if (first) { bestSeq = first; bestLen = first.length; }
  if (bestLen <= par) return bestSeq;
  // Improve: more phase-1 paths at increasing depths, phase-2 each.
  // Many phase-1 paths are needed: their phase-2 lengths vary by several
  // moves, and the shortest total comes from a lucky short phase-2. The
  // phase-2 heuristic filters cheaply: only run the full phase-2 search
  // when this state could beat the current best. A longer phase-1 can
  // reach a state with a much shorter phase-2, so search deep.
  const maxP1PerDepth = 6500;
  for (let d1 = h0; d1 <= h0 + 8 && budget.left > 0 && bestLen > par; d1++) {
    enumPhase1(tw0, fl0, sl0, d1, maxP1PerDepth, (p1) => {
      const g1 = p1.reduce((c, m) => applyMove(c, m), cube);
      const cp = cpOf(g1), ep = epUDOf(g1), sp = slicePermOf(g1);
      // Cheap filter: even an optimal phase-2 cannot beat the best.
      if (p1.length + h2(cp, ep, sp) >= bestLen) return true;
      // While no solution exists yet, allow a full-length phase-2 search.
      const maxP2 = bestLen === Infinity ? 18 : bestLen - p1.length - 1;
      if (maxP2 < 0) return true;
      const p2 = phase2(cp, ep, sp, maxP2);
      if (p2) {
        const total = p1.length + p2.length;
        if (total < bestLen) {
          bestLen = total;
          bestSeq = [...p1, ...p2.map((k) => G1_MOVES[k])];
        }
      }
      return budget.left > 0 && bestLen > par;
    });
  }
  // Last resort: if nothing was found (should not happen), return a long but
  // valid solution via a generous phase-1 + phase-2.
  if (bestSeq.length === 0) {
    budget.left = perCubeNodes;
    enumPhase1(tw0, fl0, sl0, h0 + 6, 1, (p1) => {
      const g1 = p1.reduce((c, m) => applyMove(c, m), cube);
      const p2 = phase2(cpOf(g1), epUDOf(g1), slicePermOf(g1), 20);
      if (p2) { bestSeq = [...p1, ...p2.map((k) => G1_MOVES[k])]; return false; }
      return true;
    });
  }
  return bestSeq;
}

// ---------------------------------------------------------------- main
function main(): void {
  const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const ids = ["i001", "i002", "i003", "i004", "i005", "i006", "i007", "i008", "i009", "i010"];
  // Node budget per cube. Tuned so the whole set stays well inside 60 s.
  const perCubeNodes = 135000000;
  for (const id of ids) {
    const text = fs.readFileSync(path.join(inDir, id, "cube.txt"), "utf8").trim();
    const cube = cubeFromFacelets(text);
    if (!cube) throw new Error("bad cube.txt for " + id);
    const seq = solveCube(cube, 14, perCubeNodes);
    const outPath = path.join(outDir, id);
    fs.mkdirSync(outPath, { recursive: true });
    fs.writeFileSync(path.join(outPath, "solution.txt"), seq.map(moveName).join(" ") + "\n");
  }
}
main();
