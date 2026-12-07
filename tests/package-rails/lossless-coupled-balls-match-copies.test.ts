import { test } from "bun:test"
import { buildCoupledPackageSpiceElements } from "../../lib"
import {
  assertPackageAcMatches,
  explicitPackageBall,
} from "../fixtures/package-ac"

test("lossless matrix balls match explicit copies with multiple neighbours", async () => {
  const ballCount = 3
  const input = {
    matrices: {
      R: [
        [0, 0, 0],
        [0, 0.2, 0],
        [0, 0, 0.4],
      ],
      L: [
        [2e-9, 0.8e-9, -0.2e-9],
        [0.8e-9, 3e-9, 0],
        [-0.2e-9, 0, 4e-9],
      ],
      C: [
        [1e-12, -0.2e-12, -0.1e-12],
        [-0.2e-12, 1.5e-12, 0],
        [-0.1e-12, 0, 1e-12],
      ],
    },
    terminals: ["a", "b", "c"],
    die: ["da", "db", "dc"],
    ground: "0",
  }
  const reference = [
    ...buildCoupledPackageSpiceElements(input),
    ...Array.from({ length: ballCount - 1 }, (_, index) =>
      explicitPackageBall({
        name: `copy${index}`,
        board: "a",
        die: "da",
        resistance: 0,
        inductance: 2e-9,
        capacitance: 0.7e-12,
      }),
    ).flat(),
  ]
  await assertPackageAcMatches({
    cards: buildCoupledPackageSpiceElements({
      ...input,
      ballCounts: [ballCount, 1, 1],
    }),
    reference,
    ports: [...input.terminals, ...input.die],
  })
})
