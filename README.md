[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Lhj1-552/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Lhj1-552/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

# Rubik's Cube Solver — 6 December 2026

Entry for [make.fun's `rubiks-cube-solver-01-run-20261206` bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206): one program that answers 10 scrambled 3×3×3 cubes in a single run, with the shortest solutions it can find in the half-turn metric.

## How it works

`main.ts` (Node 22, no network, no randomness) reads each instance's `cube.txt` from `MAKEFUN_INPUT_DIR` (default `/input`) and writes its answer to `MAKEFUN_OUTPUT_DIR` (default `/output`) as `<id>/solution.txt`. The search core is the kit's two-phase 1.0.0 baseline (`cube.mjs`, `twophase.mjs` — Herbert Kociemba's two-phase algorithm as cubejs implements it, MIT, see `NOTICE`); this entry's own contribution is the driver in `main.ts`, which searches much harder for shorter solutions:

1. **Guaranteed answer.** Each cube is first solved the baseline's way: the two-phase solver's first solution of at most 22 moves, so no instance is ever left unanswered.
2. **48 extra draws.** The same solver is then run on the cube and on its inverse, each under all 24 whole-cube rotations. A rotation (or the inverse) changes which phase-1 prefixes the search enumerates first, so each draw finds a different solution length, and the shortest verified one wins. Rotations are built from 3D coordinates — every facelet has a position and a normal, and a rotation is a linear map on both — and a rotated facelet string is relabelled so the centres stay U, R, F, D, L, B. A solution found on a rotated cube is mapped back by conjugating each move through the inverse rotation; a solution of the inverse cube is inverted. Every candidate is replayed on the original cube before it is accepted.
3. **Fixed work budget, never the clock.** Each variant search spends at most 600,000 search nodes looking for shorter solutions. Node counts are deterministic, so two executions write the same bytes; the program never reads the wall clock as a source of variation.

Scoring: par is the scramble length less two moves (14–16 here), so a solution at or under par earns 1,000 points an instance, while the baseline's 20–22 move answers earn roughly 520–710.

## Verification (kit's own grader, `grade-local --driver process`)

- **Score 688,253 on the practice set** (baseline: 585,405). All 10 instances answered, gate passed. Per-instance points: i001 767, i002 592, i003 608, i004 592, i005 767, i006 592, i007 712, i008 699, i009 650, i010 903. Solution lengths: 19, 20, 21, 20, 19, 20, 20, 19, 20, 16 moves (pars 16, 14, 15, 14, 16, 14, 16, 15, 15, 15).
- **Deterministic:** two runs on the practice set write byte-identical outputs; the local grade's L1 regrade reproduced byte for byte.
- **Runtime:** about 16.6 s per execution on this machine, of the 60 s wall budget.
- **Size:** 31,467 bytes over 6 files, far under the 1 MiB repository cap.

## Run it

```sh
MAKEFUN_INPUT_DIR=./in MAKEFUN_OUTPUT_DIR=./out node main.ts
```

## License

MIT (see `LICENSE`). `cube.mjs` and `twophase.mjs` are the competition kit's two-phase 1.0.0 baseline, derived from cubejs 1.3.2 (MIT) — see `NOTICE` for its copyright and licence.
