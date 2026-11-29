# Cube Portfolio — Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/wantakimax6/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/wantakimax6/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A 3x3x3 Rubik's Cube solver for the [make.fun bounty "Build the best Rubik's Cube solver, 29 November 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) ($175, closes 2 December 2026 19:00 WIB).

One run of `main.ts` answers all 10 cubes of a set. Each instance is a
scrambled cube (`cube.txt`, a 54-letter Kociemba facelet string); the program
writes the solving moves to `solution.txt`, as short as it can in the
half-turn metric.

## How it works

Herbert Kociemba's two-phase algorithm, implemented from scratch in a single
file with no dependencies:

- **Coordinates and tables** — corner twist (2187), edge flip (2048), the
  UD-slice (495), corner/edge permutations (20160) and the middle-edge order
  (24), with move tables and BFS pruning tables built at startup (~1 second).
- **Two-phase search** — phase 1 drives the cube into the subgroup
  `<U, D, R2, F2, L2, B2>`, phase 2 finishes inside it. Both phases are
  depth-first with the pruning tables as admissible bounds, and the search
  keeps the shortest solution found within a fixed **node budget** — never
  the wall clock — so two runs write byte-identical answers.
- **A portfolio of six searches per cube** — three whole-cube orientations
  (U/D, F/B and R/L as the phase-1 axis), each searched on the cube itself
  and on its inverse. A solution of the inverse cube, inverted, solves the
  original; a solution of a rotated cube, with its faces mapped back, does
  too. The shortest verified solution wins, with a plain first-solution
  search as a fallback.

## Results

| Set | Solved | Avg. length | Official score |
| --- | ------ | ----------: | -------------: |
| Practice set (kit) | 10/10 | 18.5 moves | **715,552** / 1,000,000 |
| 30 fresh random scrambles (3 sets) | 30/30 | 18.7 moves | 699,966 – 748,842 |
| House baseline (two-phase, first ≤ 22) | 10/10 | 22.0 moves | ~558,000 |

Edge cases verified: an already-solved cube (empty solution), 1-move and
3-move scrambles (solved in 1 and 3 moves), a 25-move scramble (solved in
20). Whole-set runtime is about 11 seconds on one CPU, well inside the
60-second wall budget; memory use is about 9 MB of tables.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/solution.txt` (or `$MAKEFUN_OUTPUT_DIR`) for every instance.
Node 22+, no install step, no network, no clock reads.

## License

MIT — see [LICENSE](LICENSE).
