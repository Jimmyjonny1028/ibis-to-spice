import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { dieRailInput, dieRailSource } from "../fixtures/die-rails"

test("a rail port without a mapped physical pin stays a direct subcircuit terminal", () => {
  const { definition, run } = dieRailInput()
  const converted = convertIbisModelToSpice(
    dieRailSource,
    {
      ...definition,
      references: { "1": { powerClamp: "VCLAMP" } },
      packageDieRails: "package",
    },
    run,
  )
  const rails = converted.metadata.packageRails!
  const clamp = rails.railPins.find((rail) => rail.port === "VCLAMP")!
  assert.equal(clamp.physicalPin, undefined)
  assert.equal(clamp.branchPin, undefined)
  assert.deepEqual(clamp.roles, ["powerClamp"])
  assert.deepEqual(clamp.buffers, ["XBUF0"])
  assert.equal(clamp.boardNode, clamp.subcircuitPort)
  assert.equal(clamp.dieNode, clamp.subcircuitPort)
  assert.deepEqual(clamp.packageElements, [])
  assert.equal(converted.spicePinMapping[clamp.subcircuitPort], "VCLAMP")
  assert.equal(rails.buffers[0].nodes.powerClamp, clamp.subcircuitPort)
})
