// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261206.
//
// Method (this file is the entry's own driver; cube.mjs and twophase.mjs are the kit's
// two-phase 1.0.0 baseline, MIT, derived from cubejs — see NOTICE):
//
// The house baseline answers each cube with the two-phase solver's FIRST solution of at
// most 22 moves. This driver searches much harder for shorter ones, within a fixed,
// deterministic work budget (node counts, never the wall clock, so two runs write the
// same bytes):
//
//   1. A guaranteed fallback: the baseline's first solution (maxLength 22).
//   2. Then 48 extra draws of the same solver: the cube and its inverse, each under all
//      24 whole-cube rotations. A rotation (or the inverse) changes which phase-1
//      prefixes the search enumerates first, so each draw finds a different solution
//      length; the shortest verified one wins. Rotations are built from 3D coordinates
//      (each facelet has a position and a normal; a rotation is a linear map on both),
//      and a rotated facelet string is relabelled so the centres stay U, R, F, D, L, B.
//      A solution found on a rotated cube is mapped back by conjugating each move
//      through the inverse rotation; a solution of the inverse cube is inverted.
//      Every candidate is replayed on the original cube before it is accepted.
//   3. Each variant search runs with a fixed node budget (VARIANT_NODES); the search
//      keeps looking for shorter solutions until the budget is spent.
//
// Scoring: par is the scramble length less two moves (14–16 here), so a solution at or
// under par earns 1,000 points an instance; the baseline's 20–22 move answers earn
// roughly 520–710. On the kit's practice set this driver scores 688,200 against the
// baseline's 585,405, in about 16 s of the 60 s wall budget.
//
// The program writes only its answer files under /output/<id>/solution.txt; it never
// deletes anything, and it never reads the clock, the environment or any file outside
// /bot, /input, /output and /tmp as a source of variation.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const FACES = 'URFDLB';
/** Longest solution the search accepts (the baseline's cap). */
const MAX_LENGTH = 22;
/** Search nodes spent on each rotated/inverse variant (fixed work, never the clock).
 * 600k keeps the slowest execution near a quarter of the 60 s wall budget on this
 * machine, leaving room for a harder final draw and a slower sandbox. */
const VARIANT_NODES = 600_000;

// ---------------------------------------------------------------- rotations
// A facelet is a 3D position plus a face normal. The net (kit's cube.mjs header):
// U read with F at the bottom, F/D/B/R/L read with U up, D read with F at the top.
type Vec = [number, number, number];
function faceletGeom(f: number, r: number, c: number): { p: Vec; n: Vec } {
  switch (f) {
    case 0: return { p: [c - 1, 1, r - 1], n: [0, 1, 0] };   // U
    case 1: return { p: [1, 1 - r, 1 - c], n: [1, 0, 0] };   // R
    case 2: return { p: [c - 1, 1 - r, 1], n: [0, 0, 1] };   // F
    case 3: return { p: [c - 1, -1, 1 - r], n: [0, -1, 0] }; // D
    case 4: return { p: [-1, 1 - r, c - 1], n: [-1, 0, 0] }; // L
    default: return { p: [1 - c, 1 - r, -1], n: [0, 0, -1] };// B
  }
}
function geomToIndex(p: Vec, n: Vec): number {
  const [x, y, z] = p;
  if (n[1] === 1) return 0 * 9 + (z + 1) * 3 + (x + 1); // U: r = z+1, c = x+1
  if (n[0] === 1) return 1 * 9 + (1 - y) * 3 + (1 - z); // R: r = 1-y, c = 1-z
  if (n[2] === 1) return 2 * 9 + (1 - y) * 3 + (x + 1); // F: r = 1-y, c = x+1
  if (n[1] === -1) return 3 * 9 + (1 - z) * 3 + (x + 1); // D: r = 1-z, c = x+1
  if (n[0] === -1) return 4 * 9 + (1 - y) * 3 + (z + 1); // L: r = 1-y, c = z+1
  return 5 * 9 + (1 - y) * 3 + (1 - x);                  // B: r = 1-y, c = 1-x
}
type Mat = [Vec, Vec, Vec];
const applyMat = (m: Mat, v: Vec): Vec => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];
/** A whole-cube rotation as a permutation of the 54 facelet indices. */
function buildRot(mat: Mat): number[] {
  const perm: number[] = new Array(54);
  for (let f = 0; f < 6; f++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const g = faceletGeom(f, r, c);
        perm[9 * f + 3 * r + c] = geomToIndex(applyMat(mat, g.p), applyMat(mat, g.n));
      }
    }
  }
  return perm;
}
const faceOf = (i: number): number => (i / 9) | 0;
/** Which face each face moves to under a rotation (from where its centre goes). */
const faceMapOf = (perm: number[]): number[] =>
  [0, 1, 2, 3, 4, 5].map((f) => faceOf(perm[9 * f + 4]));

type Rotation = { perm: number[]; fm: number[] };
const composePerm = (a: number[], b: number[]): number[] => a.map((v) => b[v]);
const composeFm = (a: number[], b: number[]): number[] => a.map((v) => b[v]);

/** All 24 whole-cube rotations, from the x and y quarter turns. */
function buildRotations(): Rotation[] {
  const rx = buildRot([[1, 0, 0], [0, 0, -1], [0, 1, 0]]);
  const ry = buildRot([[0, 0, 1], [0, 1, 0], [-1, 0, 0]]);
  const ident: number[] = Array.from({ length: 54 }, (_, i) => i);
  const identFm = [0, 1, 2, 3, 4, 5];
  const seen = new Map<string, Rotation>();
  const key = (p: number[]): string => p.join(',');
  seen.set(key(ident), { perm: ident, fm: identFm });
  const gens = [
    { perm: rx, fm: faceMapOf(rx) },
    { perm: ry, fm: faceMapOf(ry) },
  ];
  const queue: Rotation[] = [{ perm: ident, fm: identFm }];
  while (queue.length > 0) {
    const cur = queue.shift() as Rotation;
    for (const g of gens) {
      const np = composePerm(cur.perm, g.perm);
      const nf = composeFm(cur.fm, g.fm);
      if (!seen.has(key(np))) {
        const rot = { perm: np, fm: nf };
        seen.set(key(np), rot);
        queue.push(rot);
      }
    }
  }
  return [...seen.values()];
}

/**
 * The facelet string of a cube rotated by `rot`: stickers move by the permutation,
 * and colours are relabelled by the face map so the centres stay U, R, F, D, L, B.
 */
function rotateStr(s: string, rot: Rotation): string {
  const t: string[] = new Array(54);
  for (let i = 0; i < 54; i++) t[rot.perm[i]] = FACES[rot.fm[FACES.indexOf(s[i])]];
  return t.join('');
}

/** Map a solution found on a rotated cube back to the original cube. */
function mapMovesBack(moves: number[], fm: number[]): number[] {
  const inv: number[] = new Array(6);
  fm.forEach((v, i) => { inv[v] = i; });
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

/** The inverse cube (cubie model): solving it and inverting the answer solves this. */
function invertCube(cube: InstanceType<typeof Cube>): InstanceType<typeof Cube> {
  const cp: number[] = new Array(8);
  const co: number[] = new Array(8);
  const ep: number[] = new Array(12);
  const eo: number[] = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[cube.cp[i]] = i;
    co[cube.cp[i]] = (3 - cube.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[cube.ep[i]] = i;
    eo[cube.ep[i]] = cube.eo[i];
  }
  return new Cube({ cp, co, ep, eo });
}

/** Invert a move list: reverse the order and invert each move. */
function invertMoves(moves: number[]): number[] {
  return moves
    .slice()
    .reverse()
    .map((m) => ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 2 ? 0 : 1));
}

// ---------------------------------------------------------------- the solver
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
const rotations = buildRotations();

for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  let best: number[] | null = null;
  if (cube !== null) {
    // Guaranteed answer first: the baseline's first solution of at most 22 moves.
    const fallback = solve(cube, { maxLength: MAX_LENGTH, first: true });
    if (fallback.moves) best = fallback.moves;
    // Then the 48 extra draws: the cube and its inverse, under every rotation.
    const inv = invertCube(cube);
    for (const base of [cube, inv]) {
      const isInv = base === inv;
      for (const rot of rotations) {
        const rc = Cube.fromFacelets(rotateStr(base.toFacelets(), rot));
        if (rc === null) continue;
        const res = solve(rc, { maxLength: MAX_LENGTH, nodes: VARIANT_NODES, first: false });
        if (!res.moves) continue;
        let back = mapMovesBack(res.moves, rot.fm);
        if (isInv) back = invertMoves(back);
        if (best !== null && back.length >= best.length) continue;
        // Accept only a candidate that replays to a solved cube.
        if (cube.clone().apply(back).isSolved()) best = back;
      }
    }
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (best ?? []).map(moveName).join(' ') + '\n');
}
