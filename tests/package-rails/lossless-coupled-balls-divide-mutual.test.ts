import { test } from "bun:test"
import assert from "node:assert/strict"
import { buildCoupledPackageSpiceElements } from "../../lib"
import { acPortCurrents } from "../fixtures/package-ac"

const BALL_COUNT = 3
const SELF_HENRIES = 2e-9
const NEIGHBOUR_HENRIES = 3e-9
const MUTUAL_HENRIES = 0.8e-9
/** The 1 MHz point of the AC sweep. */
const OMEGA = 2 * Math.PI * 1e6

test("three lossless balls give self L/3, mutual M/3 and a neighbour self term reduced by (2/3) M^2 / L", async () => {
  const cards = buildCoupledPackageSpiceElements({
    matrices: {
      R: [
        [0, 0],
        [0, 0],
      ],
      L: [
        [SELF_HENRIES, MUTUAL_HENRIES],
        [MUTUAL_HENRIES, NEIGHBOUR_HENRIES],
      ],
      C: [
        [0, 0],
        [0, 0],
      ],
    },
    terminals: ["a", "b"],
    die: ["0", "0"],
    ground: "0",
    ballCounts: [BALL_COUNT, 1],
  })
  // Admittance columns from driving each terminal with the other at 0 V.
  const fromA = await acPortCurrents({ cards, ports: ["a", "b"], driven: "a" })
  const fromB = await acPortCurrents({ cards, ports: ["a", "b"], driven: "b" })
  // Source currents flow into the + node, so the admittance is minus the source current.
  const y = [
    [-fromA.a[0].im, -fromB.a[0].im],
    [-fromA.b[0].im, -fromB.b[0].im],
  ]
  // Purely inductive: Y = 1 / (j omega L), so L = inverse(-Im(Y)) / omega.
  const determinant = y[0][0] * y[1][1] - y[0][1] * y[1][0]
  const inductance = [
    [y[1][1] / determinant, -y[0][1] / determinant],
    [-y[1][0] / determinant, y[0][0] / determinant],
  ].map((row) => row.map((value) => -value / OMEGA))
  const expected = [
    [SELF_HENRIES / BALL_COUNT, MUTUAL_HENRIES / BALL_COUNT],
    [
      MUTUAL_HENRIES / BALL_COUNT,
      NEIGHBOUR_HENRIES -
        ((1 - 1 / BALL_COUNT) * MUTUAL_HENRIES ** 2) / SELF_HENRIES,
    ],
  ]
  console.table({ measured: inductance.flat(), expected: expected.flat() })
  for (const [i, row] of expected.entries())
    for (const [j, value] of row.entries())
      assert.ok(
        Math.abs(inductance[i][j] - value) < 1e-6 * NEIGHBOUR_HENRIES,
        `L[${i}][${j}] ${inductance[i][j]} != ${value}`,
      )
})
