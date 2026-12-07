import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { parallelPowerPinsInput } from "../fixtures/die-rails"
import {
  assertPackageAcMatches,
  explicitPackageBall,
  packageCards,
} from "../fixtures/package-ac"

test("two physical pins feeding one port each stamp their own package branch", async () => {
  const { source, definition, run } = parallelPowerPinsInput()
  const converted = convertIbisModelToSpice(
    source,
    { ...definition, packageDieRails: "package" },
    run,
  )
  const power = converted.metadata.packageRails!.railPins.find(
    ({ port }) => port === "VDD",
  )!
  const branches = power.physicalBranches!
  assert.deepEqual(branches.map(({ branchPin }) => branchPin), ["5", "7"])
  const { boardNode: board, dieNode: die } = power
  await assertPackageAcMatches({
    cards: packageCards({
      source: converted.source,
      names: branches.flatMap(({ packageElements }) => packageElements),
      ground: converted.metadata.packageRails!.buffers[0].nodes.pulldown,
    }),
    reference: [
      ...explicitPackageBall({
        name: "first", board, die, resistance: 0.2, inductance: 2e-9, capacitance: 1e-12,
      }),
      ...explicitPackageBall({
        name: "second", board, die, resistance: 0.7, inductance: 4e-9, capacitance: 3e-12,
      }),
    ],
    ports: [board, die],
  })
})
