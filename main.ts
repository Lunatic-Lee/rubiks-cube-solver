// Entry point for the make.fun Rubik's Cube solver bounty.
// Reads every instance under /input/<id>/cube.txt (or $MAKEFUN_INPUT_DIR)
// and writes the solving move string to /output/<id>/solution.txt
// (or $MAKEFUN_OUTPUT_DIR). One run, one wall budget, deterministic:
// no clock, no randomness, node-count budgets only.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { solve } from './solver.js';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Total node budget for the whole set of 10 cubes, shared across cubes:
// the search counts nodes, never the clock, so two runs write the same bytes.
// 45M nodes per cube: the 10-cube practice set runs in ~10s here, with
// headroom inside the 60s wall budget on the grading machine's single CPU.
const TOTAL_NODE_CAP = 450000000;

const ids = readdirSync(I).sort();
const perCube = Math.floor(TOTAL_NODE_CAP / Math.max(ids.length, 1));
for (const id of ids) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const moves = solve(facelets, perCube);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves + '\n');
}
