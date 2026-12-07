import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { dieRailInput, dieRailSource } from "../fixtures/die-rails"

test("a dedicated pin serving both clamps gets one package-fed die rail and no ideal bias", () => {
  const text = dieRailSource
    .replace(
      "[Voltage Range] 1.5 1.5 1.5",
      "[Voltage Range] 1.5 1.5 1.5\n[POWER Clamp Reference] 1.2 1.2 1.2\n[GND Clamp Reference] 1.2 1.2 1.2",
    )
    .replace("6 VSS GND", "6 VSS GND\n7 VCL POWER")
  const { definition, run } = dieRailInput()
  const references = Object.fromEntries(
    ["1", "2", "3", "4"].map((pin) => [
      pin,
      { pullup: "VDD", pulldown: "VSS", powerClamp: "VCL", groundClamp: "VCL" },
    ]),
  )
  const shared = {
    ...definition,
    source: { content: text },
    pinMap: { ...definition.pinMap, "7": "VCL" },
    references,
  }
  const biased = convertIbisModelToSpice(text, shared, run)
  const biasedClamp = biased.metadata.packageRails!.railPins.find(
    (rail) => rail.port === "VCL",
  )!
  assert.match(
    biased.source,
    new RegExp(`^${biasedClamp.dieBiasSource} \\S+ 0 1\\.2$`, "m"),
  )

  const packaged = convertIbisModelToSpice(
    text,
    { ...shared, packageDieRails: "package" },
    run,
  )
  assert.doesNotMatch(packaged.source, /^VDIE/m)
  const rails = packaged.metadata.packageRails!
  const clamp = rails.railPins.find((rail) => rail.port === "VCL")!
  assert.deepEqual(clamp.roles, ["powerClamp", "groundClamp"])
  assert.equal(clamp.physicalPin, "7")
  assert.deepEqual(clamp.packageElements, [
    "RPKG4",
    "LPKG4",
    "CPKG4a",
    "CPKG4b",
  ])
  for (const buffer of rails.buffers) {
    assert.equal(buffer.nodes.powerClamp, clamp.dieNode)
    assert.equal(buffer.nodes.groundClamp, clamp.dieNode)
  }
})
