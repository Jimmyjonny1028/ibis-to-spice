import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { cardValue, dieRailInput, railPinSource } from "../fixtures/die-rails"

test("zero-R and zero-L rail branches divide L or R and multiply both package shunts by the ball count", () => {
  const text = railPinSource({ power: "0 2n 1p", ground: "0.2 0 1p" })
  const { definition, run } = dieRailInput()
  const converted = convertIbisModelToSpice(
    text,
    {
      ...definition,
      source: { content: text },
      packageDieRails: "package",
      packageBallCounts: { "5": 2, "6": 4 },
    },
    run,
  )
  const [power, ground] = converted.metadata.packageRails!.railPins
  assert.deepEqual(power.packageElements, ["LPKG4", "CPKG4a", "CPKG4b"])
  assert.equal(power.dieNode, "PKGL4")
  assert.equal(cardValue({ source: converted.source, name: "LPKG4" }), 1e-9)
  assert.equal(cardValue({ source: converted.source, name: "CPKG4a" }), 1e-12)
  assert.equal(cardValue({ source: converted.source, name: "CPKG4b" }), 1e-12)
  assert.deepEqual(ground.packageElements, ["RPKG5", "CPKG5a", "CPKG5b"])
  assert.equal(ground.dieNode, "PKGR5")
  assert.equal(cardValue({ source: converted.source, name: "RPKG5" }), 0.05)
  assert.equal(cardValue({ source: converted.source, name: "CPKG5a" }), 2e-12)
  assert.equal(cardValue({ source: converted.source, name: "CPKG5b" }), 2e-12)
  assert.doesNotMatch(converted.source, /^V(?:DIE|PKG)/m)
})
