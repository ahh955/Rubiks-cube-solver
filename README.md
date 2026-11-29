# Rubik's Cube Solver — two-phase (Kociemba-style)

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/ahh955/Rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/ahh955/Rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

Entry for the [rubiks-cube-solver-01-run-20261129 bounty on make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) ($175, 50 places, closes 2 Dec 2026 19:00 WIB).

## What it does

`main.ts` (Node 22, no dependencies) solves scrambled 3×3×3 Rubik's Cubes.
It reads every instance under the input dir (`<input>/<id>/cube.txt`, a 54-letter
facelet string in Kociemba order U R F D L B) and writes each answer as
`<output>/<id>/solution.txt` — moves separated by spaces, half-turn metric
(U, U2 and U' each count one move). One run answers all 10 cubes of a set.

## Method — two-phase (Kociemba-style)

- **Phase 1** reduces the cube to the subgroup G1 = ⟨U, D, R2, L2, F2, B2⟩
  (corners oriented, edges oriented, E-slice edges in the E-slice), using IDA*
  over the coordinates twist (2187), flip (2048) and slice (495), guided by
  three pair pruning tables (twist×flip, flip×slice, twist×slice).
- **Phase 2** solves within G1 using only the 10 subgroup moves, with IDA*
  over corner permutation (40320), U/D edge permutation (40320) and E-slice
  permutation (24), guided by two pair pruning tables (corner×slice,
  edge×slice).
- All move tables and pruning tables are built at startup by breadth-first
  search from the solved state — no tables are shipped, so the repo stays
  small. The search tries many phase-1 solutions at each depth and keeps the
  shortest total, with a fixed node budget per cube (deterministic: two runs
  write identical bytes) and a deeper fallback search so every cube always
  gets a valid solution.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

(Replace `practice/input` with the set's input dir; the grader runs
`node /bot/main.ts` with `/input` and `/output`.)

## Practice-set results

Solved on the kit's practice set (10 cubes, par 14–16), verified by replaying
every solution on the scrambled cube with the kit's own cube model:

| cube | par | moves | points |
|------|-----|-------|--------|
| i001 | 14 | 16 | 813 |
| i002 | 15 | 23 | 540 |
| i003 | 14 | 24 | 472 |
| i004 | 14 | 22 | 524 |
| i005 | 16 | 20 | 712 |
| i006 | 14 | 22 | 524 |
| i007 | 14 | 23 | 496 |
| i008 | 15 | 20 | 650 |
| i009 | 16 | 22 | 623 |
| i010 | 15 | 21 | 608 |

Mean 596.2 points per cube, total score 5,962 — above the house baseline
(make.fun's own two-phase 1.0.0), which scores 565.0 (5,650) on the same
practice set with 21–22-move solutions. All 10 solved, deterministic
(two runs, identical bytes), total wall ~11 s for the whole set (budget 60 s).

## Files

- `main.ts` — the solver (single entrypoint)
- `README.md` — this file
- `LICENSE` — MIT
