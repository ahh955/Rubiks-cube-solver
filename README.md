# Rubiks-cube-solver v2

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/ahh955/Rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/ahh955/Rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A stronger Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129 bounty ($175, 50 places). This is a from-scratch rebuild (v2) of the earlier entry: it finds shorter solutions by searching much harder.

## Method

Two-phase (Kociemba-style) solver, written from scratch in TypeScript, Node 22, standard library only, no dependencies.

- **Phase 1** — IDA* into the subgroup G1 = <U,D,R2,L2,F2,B2> over the twist (2187), flip (2048) and slice (495) coordinates, guided by pair pruning tables (flip+slice, twist+slice) built at startup by BFS.
- **Phase 2** — IDA* inside G1 over the corner-permutation (40320), UD-edge-permutation (40320) and slice-permutation (24) coordinates, guided by pair pruning tables (corner+slice, edge+slice), also built at startup by BFS.
- **Shortest total** — many phase-1 paths are tried at several depths (the move order rotates with depth so the paths differ in their early moves), each filtered cheaply by the phase-2 heuristic and only then given a full phase-2 search. The shortest total (phase-1 + phase-2) is kept, and a cube already at or under par stops early.
- **Deterministic** — every search is bounded by a node count, never by the wall clock, so two runs write identical bytes. The whole 10-cube set runs in ~29 s locally, inside the 60 s budget.

## Practice-set result

Verified by replaying every solution with the kit's own cube model (all 10 solved):

| cube | moves | par | points |
|------|------:|----:|-------:|
| i001 | 16 | 14 | 813 |
| i002 | 21 | 15 | 608 |
| i003 | 19 | 14 | 634 |
| i004 | 21 | 14 | 556 |
| i005 | 19 | 16 | 767 |
| i006 | 20 | 14 | 592 |
| i007 | 20 | 14 | 592 |
| i008 | 19 | 15 | 699 |
| i009 | 20 | 16 | 712 |
| i010 | 21 | 15 | 608 |

**Total 6,581 (mean 658.1)** — up from the v1 entry's 5,962 and well above the house baseline of 5,650 on the same practice set. Score = 200 + 800 × min(1, par/moves)² per cube, total = 1,000 × the mean.

## Run it

```sh
node main.ts
```

It reads `/input/<id>/cube.txt` for i001–i010 (or `MAKEFUN_INPUT_DIR` when set) and writes `/output/<id>/solution.txt` (or `MAKEFUN_OUTPUT_DIR` when set), one move string per cube, half-turn metric.

## Bounty

Entered on [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) — build the best Rubik's Cube solver; a reward needs a score strictly above make.fun's own two-phase 1.0.0 baseline. Closes 2 Dec 2026 19:00 WIB.
