# Deterministic Rubik's Cube solver v4b

Run `node main.ts`. Uses only Node's built-in `fs` and `path` modules.
`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` override `/input` and `/output`.
One invocation solves i001–i010.

## Changes from v4

Edits the existing two-phase IDA* solver, retaining its seven startup BFS
pattern databases, second twist/flip frame, three axes, inverse cubes,
short left prefixes, and ranked round-robin search schedule.

- Reduce the fixed global search cap from 103,000,000 to **85,000,000 nodes**.
- Precompute decreasing and non-increasing move masks for the phase-one
  databases. Adjacent distances differ by at most one, so intersecting
  these masks replaces repeated child heuristic lookups. The second frame's
  masks are translated back to the original move order. Surviving moves
  are visited in exactly the original order.
- Short-circuit phase-two bounds and remove the redundant bound evaluation
  at recursive entry; callers already checked each child's bound.

Every table is generated from the turn model at startup. No clock, network,
randomness, saved tables, scramble-specific answers, or extra dependencies.
Solutions are simplified and replayed before writing.

## Full ten-cube practice results

| Cube | HTM |
| --- | ---: |
| i001 | 16 |
| i002 | 17 |
| i003 | 16 |
| i004 | 15 |
| i005 | 17 |
| i006 | 16 |
| i007 | 16 |
| i008 | 17 |
| i009 | 18 |
| i010 | 17 |

Mean **16.5 HTM**. Practice total **8,356.150**, retaining the supplied v4
baseline's move counts and score, above v3's **8,134.540**.

Four full trials of the final solver, including table construction and all
output writes:

| Run | Wall seconds | Search nodes |
| --- | ---: | ---: |
| 1 | 41.561 | 85,000,000 |
| 2 | 39.672 | 85,000,000 |
| 3 | 43.900 | 85,000,000 |
| 4 | 41.286 | 85,000,000 |

**BETTER+FAST** on these trials. All forty outputs passed an independent
Python sticker-permutation replay. Every solution file and stdout matched
byte for byte across all four runs, and solutions also matched the original
search at the same 85M cap. Exhaustive coordinate-transition checks verified
the second frame's move correspondence. Peak child RSS: **212.6 MiB**.

Cap-only full trials at 90M and 85M retained the same score but took
97.441 s and 81.503 s on this host; the move masks provide the main speedup.
Timing varies with host contention; the solver itself uses only fixed budgets.

Measured with the available **Node v24.22.1**; Node 22 was unavailable for
execution testing. The source retains erasable TypeScript syntax compatible
with Node 22's native TypeScript execution. Repository files: `main.ts`,
this README, and the unchanged MIT `LICENSE` (under 1 MiB combined).
