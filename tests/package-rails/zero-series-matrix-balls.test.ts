import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { packageInput, source } from "../fixtures/coupled-package"
import { assertPackageAcMatches, packageCards } from "../fixtures/package-ac"

test("zero-series matrix balls add shunt copies and keep mutual capacitance once", async () => {
  const { definition, run } = packageInput()
  const ballCount = 3
  for (const shunt of [1e-12, 0]) {
    const text = source
      .replace("[Row] V1\n4", "[Row] V1\n0")
      .replace("[Row] V1\n3n", "[Row] V1\n0")
      .replace("3p -.2p -.5p 0", "3p -.2p -.5p -.2p")
      .replace("[Row] V1\n1p", `[Row] V1\n${shunt + 0.2e-12}`)
    const converted = convertIbisModelToSpice(
      text,
      { ...definition, packageBallCounts: { V1: ballCount }, packageDieRails: "package" },
      run,
    )
    const rails = converted.metadata.packageRails!
    const power = rails.railPins.find(({ physicalPin }) => physicalPin === "V1")!
    const { boardNode: board, dieNode: die } = power
    assert.equal(die, board)
    assert.equal(power.ballCount, ballCount)
    assert.ok(power.packageElements.every((name) => name.startsWith("C")))
    const cards = packageCards({
      source: converted.source,
      names: power.packageElements,
      ground: rails.buffers[0].nodes.pulldown,
    })
    const reference = [
      `CBOARD PAD1 ${board} 1e-13`,
      `CDIE PKGD1 ${die} 1e-13`,
    ]
    if (shunt > 0) {
      for (let copy = 0; copy < ballCount; copy++) {
        reference.push(
          `CCOPY${copy}a ${board} 0 ${shunt / 2}`,
          `CCOPY${copy}b ${die} 0 ${shunt / 2}`,
        )
      }
    }
    await assertPackageAcMatches({
      cards,
      reference,
      ports: [board, "PAD1", "PKGD1"],
    })
  }
})
