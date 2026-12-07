import { test } from "bun:test"
import assert from "node:assert/strict"
import {
  buildCoupledPackageSpiceElements,
  convertIbisModelToSpice,
} from "../../lib"
import { mergedBusInput } from "../fixtures/coupled-package"
import {
  assertPackageAcMatches,
  explicitPackageBall,
  packageCards,
} from "../fixtures/package-ac"

test("one port folds lossless alias or matrix branches into its coupled inductor", async () => {
  const { mergedSource, definition, run } = mergedBusInput()
  const source = mergedSource
    .replace("[Row] V2\n4", "[Row] V2\n0")
    .replace("[Row] A1\n2n 0", "[Row] A1\n2n 0.5n")
    .replace("[Row] B1\n2 .1 .2 0", "[Row] B1\n2 0 0 0")
    .replace("[Row] B1\n4n 0 -1n 0", "[Row] B1\n4n 0 0 0")
    .replace("[Row] B1\n3p -.2p -.5p 0", "[Row] B1\n3p 0 0 0")
    .replace("[Row] G2\n2p -.1p 0", "[Row] G2\n2p 0 0")
  const twoMatrixPins = source
    .replace("[Number Of Pins] 4", "[Number Of Pins] 5")
    .replace("V2\n[Model Data]", "V2\nV1\n[Model Data]")
    .replace(
      "2 0 0 0\n[Row] G2\n3 0 0\n[Row] A1\n1 0\n[Row] V2\n0",
      "2 0 0 0 0\n[Row] G2\n3 0 0 0\n[Row] A1\n1 0 0\n[Row] V2\n0 0\n[Row] V1\n0",
    )
    .replace(
      "4n 0 0 0\n[Row] G2\n1n 0 0\n[Row] A1\n2n 0.5n\n[Row] V2\n3n",
      "4n 0 0 0 0\n[Row] G2\n1n 0 0 0\n[Row] A1\n2n 0.5n 0\n[Row] V2\n3n 0\n[Row] V1\n3n",
    )
    .replace(
      "3p 0 0 0\n[Row] G2\n2p 0 0\n[Row] A1\n2p 0\n[Row] V2\n1p",
      "3p 0 0 0 0\n[Row] G2\n2p 0 0 0\n[Row] A1\n2p 0 0\n[Row] V2\n1p 0\n[Row] V1\n1p",
    )
  for (const text of [source, twoMatrixPins]) {
    const converted = convertIbisModelToSpice(
      text,
      {
        ...definition,
        pinMap: { ...definition.pinMap, V2: "VDD" },
        packageDieRails: "package",
        packageBallCounts: { V1: 2, V2: 3 },
      },
      run,
    )
    const rails = converted.metadata.packageRails!
    const power = rails.railPins.find(({ port }) => port === "VDD")!
    if (text === twoMatrixPins) {
      assert.equal(
        converted.metadata.packageData.matrices?.activePins.length,
        5,
      )
    }
    for (const pin of power.physicalBranches!) {
      assert.equal(
        pin.packageElements.filter((name) => name.startsWith("LPKG")).length,
        1,
      )
    }
    const { subcircuitPort: board, dieNode: die } = power
    const ground = rails.buffers[0].nodes.pulldown
    const cards = packageCards({
      source: converted.source,
      names: [
        ...power.physicalBranches!.flatMap(
          ({ packageElements }) => packageElements,
        ),
        "VPKGS0",
        "RPKG0",
        "LPKG0",
        "CPKG0a",
        "CPKG0b",
      ],
      ground,
    })
    assert.equal(cards.filter((card) => card.startsWith("L")).length, 2)
    const reference = [
      ...buildCoupledPackageSpiceElements({
        matrices: {
          R: [
            [1, 0],
            [0, 0],
          ],
          L: [
            [2e-9, 0.5e-9],
            [0.5e-9, 3e-9],
          ],
          C: [
            [2e-12, 0],
            [0, 1e-12],
          ],
        },
        terminals: ["PAD0", board],
        die: ["PKGD0", die],
        ground: "0",
      }),
      ...Array.from({ length: 4 }, (_, index) =>
        explicitPackageBall({
          name: `copy${index}`,
          board,
          die,
          resistance: 0,
          inductance: 3e-9,
          capacitance: 1e-12,
        }),
      ).flat(),
    ]

    await assertPackageAcMatches({
      cards,
      reference,
      ports: [board, die, "PAD0", "PKGD0"],
    })
  }
})
