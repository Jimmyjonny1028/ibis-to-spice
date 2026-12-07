import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { mergedBusInput } from "../fixtures/coupled-package"
import {
  assertPackageAcMatches,
  explicitPackageBall,
  packageCards,
} from "../fixtures/package-ac"

test("each mapped merged-bus port has a board branch to the common die rail", async () => {
  const { mergedSource, definition, run } = mergedBusInput()
  const converted = convertIbisModelToSpice(
    mergedSource,
    {
      ...definition,
      pinMap: { ...definition.pinMap, V2: "VDD2" },
      packageDieRails: "package",
      packageBallCounts: { V1: 2, V2: 3 },
    },
    run,
  )
  const rails = converted.metadata.packageRails!
  const alias = rails.railPins.find(({ physicalPin }) => physicalPin === "V1")!
  const matrix = rails.railPins.find(({ physicalPin }) => physicalPin === "V2")!
  assert.equal(alias.branchPin, "V1")
  assert.equal(matrix.branchPin, "V2")
  assert.equal(alias.dieNode, matrix.dieNode)
  assert.equal(alias.ballCount, 2)
  assert.equal(matrix.ballCount, 3)
  assert.equal(converted.spicePinMapping[matrix.subcircuitPort], "VDD2")
  assert.deepEqual(matrix.buffers, [])
  const reference = [alias, matrix].flatMap(
    ({ physicalPin, subcircuitPort: board, dieNode: die, ballCount }) =>
      Array.from({ length: ballCount }, (_, copy) =>
        explicitPackageBall({
          name: `${physicalPin}${copy}`, board, die,
          resistance: 4, inductance: 3e-9, capacitance: 1e-12,
        }),
      ).flat(),
  )
  await assertPackageAcMatches({
    cards: packageCards({
      source: converted.source,
      names: [...alias.packageElements, ...matrix.packageElements],
      ground: rails.buffers[0].nodes.pulldown,
    }),
    reference,
    ports: [alias.subcircuitPort, matrix.subcircuitPort, matrix.dieNode],
  })
})
