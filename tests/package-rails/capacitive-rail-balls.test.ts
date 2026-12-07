import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { cardValue, dieRailInput, railPinSource } from "../fixtures/die-rails"

test("a capacitor-only rail pin keeps its die rail on the terminal and multiplies both shunts by the ball count", () => {
  const text = railPinSource({ power: "0 0 1p", ground: "0 0 0" })
  const { definition, run } = dieRailInput()
  const converted = convertIbisModelToSpice(
    text,
    {
      ...definition,
      source: { content: text },
      packageDieRails: "package",
      packageBallCounts: { "5": 3 },
    },
    run,
  )
  const [power, ground] = converted.metadata.packageRails!.railPins
  assert.equal(power.ballCount, 3)
  assert.equal(power.dieNode, power.boardNode)
  assert.equal(power.dieNode, power.subcircuitPort)
  assert.deepEqual(power.packageElements, ["CPKG4a", "CPKG4b"])
  assert.equal(cardValue({ source: converted.source, name: "CPKG4a" }), 1.5e-12)
  assert.equal(cardValue({ source: converted.source, name: "CPKG4b" }), 1.5e-12)
  assert.deepEqual(ground.packageElements, [])
  assert.equal(ground.dieNode, ground.subcircuitPort)
})
