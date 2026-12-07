import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { parallelPowerPinsInput } from "../fixtures/die-rails"
import {
  assertPackageAcMatches,
  explicitPackageBall,
  packageCards,
} from "../fixtures/package-ac"

test("a ball count on the second physical pin scales only that pin's branch", async () => {
  const { source, definition, run } = parallelPowerPinsInput()
  const converted = convertIbisModelToSpice(
    source,
    { ...definition, packageDieRails: "package", packageBallCounts: { "7": 3 } },
    run,
  )
  const power = converted.metadata.packageRails!.railPins.find(
    ({ port }) => port === "VDD",
  )!
  const branches = power.physicalBranches!
  assert.deepEqual(
    branches.map(({ physicalPin, ballCount }) => [physicalPin, ballCount]),
    [["5", 1], ["7", 3]],
  )
  const { boardNode: board, dieNode: die } = power
  const reference = [
    explicitPackageBall({
      name: "first", board, die, resistance: 0.2, inductance: 2e-9, capacitance: 1e-12,
    }),
    ...["second1", "second2", "second3"].map((name) =>
      explicitPackageBall({
        name, board, die, resistance: 0.7, inductance: 4e-9, capacitance: 3e-12,
      }),
    ),
  ].flat()
  await assertPackageAcMatches({
    cards: packageCards({
      source: converted.source,
      names: branches.flatMap(({ packageElements }) => packageElements),
      ground: converted.metadata.packageRails!.buffers[0].nodes.pulldown,
    }),
    reference,
    ports: [board, die],
  })
})
