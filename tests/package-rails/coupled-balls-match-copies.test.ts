import { test } from "bun:test"
import assert from "node:assert/strict"
import { buildCoupledPackageSpiceElements } from "../../lib"
import { acPortCurrents, relativeCurrentError } from "../fixtures/package-ac"

/** Balls the rail pin (matrix pin 0) stands for. */
const BALL_COUNT = 4
/** Rail pin a and its signal neighbour b, with mutual R, mutual L and mutual C. */
const MATRICES = {
  R: [
    [0.3, 0.05],
    [0.05, 0.5],
  ],
  L: [
    [2e-9, 0.6e-9],
    [0.6e-9, 3e-9],
  ],
  C: [
    [1e-12, -0.2e-12],
    [-0.2e-12, 1.5e-12],
  ],
}
const PORTS = ["a", "b", "da", "db"]

/**
 * The reference: the original coupled branch for ball 0, plus BALL_COUNT - 1
 * separate copies of pin a's self R, L and reference shunt C. Only ball 0 is
 * next to pin b, so only it keeps the mutual terms.
 */
function explicitCopies(): string[] {
  const original = buildCoupledPackageSpiceElements({
    matrices: MATRICES,
    terminals: ["a", "b"],
    die: ["da", "db"],
    ground: "0",
  })
  const shuntFarads = (MATRICES.C[0][0] + MATRICES.C[0][1]) / 2
  const copies = Array.from({ length: BALL_COUNT - 1 }, (_, copy) => [
    `RCOPY${copy} a mid${copy} ${MATRICES.R[0][0]}`,
    `LCOPY${copy} mid${copy} da ${MATRICES.L[0][0]}`,
    `CCOPY${copy}a a 0 ${shuntFarads}`,
    `CCOPY${copy}b da 0 ${shuntFarads}`,
  ]).flat()
  return [...original, ...copies]
}

test("a coupled rail pin with four balls matches four explicit copies, mutual R/L/C included", async () => {
  const reduced = buildCoupledPackageSpiceElements({
    matrices: MATRICES,
    terminals: ["a", "b"],
    die: ["da", "db"],
    ground: "0",
    ballCounts: [BALL_COUNT, 1],
  })
  assert.ok(reduced.some((card) => card.startsWith("HPKG0_1 ")))
  assert.ok(reduced.some((card) => card.startsWith("KPKG0_1 ")))
  assert.ok(reduced.some((card) => card.startsWith("LPKGB0 ")))
  for (const driven of PORTS) {
    const error = relativeCurrentError({
      actual: await acPortCurrents({ cards: reduced, ports: PORTS, driven }),
      expected: await acPortCurrents({
        cards: explicitCopies(),
        ports: PORTS,
        driven,
      }),
    })
    assert.ok(error < 1e-9, `${driven}: relative AC error ${error}`)
  }
})
