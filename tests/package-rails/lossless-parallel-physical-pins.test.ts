import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { parallelPowerPinsInput, simulateDieRails } from "../fixtures/die-rails"
import {
  assertPackageAcMatches,
  explicitPackageBall,
  packageCards,
} from "../fixtures/package-ac"

test("one rail port folds parallel lossless pins and shorts their inductors when a direct pin is present", async () => {
  const { source, definition, run } = parallelPowerPinsInput()
  for (const inductance of ["2n", "0"]) {
    const text = source
      .replace("5 VDD POWER 0.2 2n", `5 VDD POWER 0 ${inductance}`)
      .replace("7 VDD POWER 0.7 4n", "7 VDD POWER 0 4n")
    const converted = convertIbisModelToSpice(
      text,
      {
        ...definition,
        source: { content: text },
        packageDieRails: "package",
        packageBallCounts: { "7": 3 },
      },
      run,
    )
    const rails = converted.metadata.packageRails!
    const power = rails.railPins.find(({ port }) => port === "VDD")!
    const { subcircuitPort: board, dieNode: die } = power
    const cards = packageCards({
      source: converted.source,
      names: power.physicalBranches!.flatMap(
        ({ packageElements }) => packageElements,
      ),
      ground: rails.buffers[0].nodes.pulldown,
    })
    if (inductance === "0") {
      assert.equal(board, die)
      assert.ok(cards.every((card) => !card.startsWith("L")))
      continue
    }
    const [swing] = await simulateDieRails({ converted, nodes: [die] })
    assert.ok(Number.isFinite(swing.minimumVolts))
    assert.equal(cards.filter((card) => card.startsWith("L")).length, 1)
    const reference = [
      ...explicitPackageBall({
        name: "first",
        board,
        die,
        resistance: 0,
        inductance: 2e-9,
        capacitance: 1e-12,
      }),
      ...Array.from({ length: 3 }, (_, index) =>
        explicitPackageBall({
          name: `second${index}`,
          board,
          die,
          resistance: 0,
          inductance: 4e-9,
          capacitance: 3e-12,
        }),
      ).flat(),
    ]
    await assertPackageAcMatches({ cards, reference, ports: [board, die] })
  }
})
