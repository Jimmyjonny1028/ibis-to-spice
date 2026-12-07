import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import {
  dieRailInput,
  dieRailSource,
  SUPPLY_VOLTS,
  simulateDieRails,
} from "../fixtures/die-rails"

/** A die rail that moves by less than this is pinned. */
const PINNED_RAIL_TOLERANCE_VOLTS = 1e-9

test("ideal VDIE sources pin both die rails while four outputs switch together", async () => {
  const { definition, run } = dieRailInput()
  const converted = convertIbisModelToSpice(dieRailSource, definition, run)
  // XBUF0 PAD PU_REF PD_REF PC_REF GC_REF KU KD name
  const [, , pullupNode, pulldownNode] = converted.source
    .split("\n")
    .find((line) => line.startsWith("XBUF0 "))!
    .split(" ")
  assert.match(
    converted.source,
    new RegExp(`^VDIE\\d+ ${pullupNode} 0 1\\.5$`, "m"),
  )
  assert.match(
    converted.source,
    new RegExp(`^VDIE\\d+ ${pulldownNode} 0 0$`, "m"),
  )

  const swings = await simulateDieRails({
    converted,
    nodes: [pullupNode, pulldownNode],
  })
  console.table(
    swings.map((swing) => ({
      ...swing,
      swingMillivolts: (swing.maximumVolts - swing.minimumVolts) * 1e3,
    })),
  )
  const [pullup, pulldown] = swings
  assert.ok(
    Math.abs(pullup.minimumVolts - SUPPLY_VOLTS) < PINNED_RAIL_TOLERANCE_VOLTS,
  )
  assert.ok(
    Math.abs(pullup.maximumVolts - SUPPLY_VOLTS) < PINNED_RAIL_TOLERANCE_VOLTS,
  )
  assert.ok(Math.abs(pulldown.minimumVolts) < PINNED_RAIL_TOLERANCE_VOLTS)
  assert.ok(Math.abs(pulldown.maximumVolts) < PINNED_RAIL_TOLERANCE_VOLTS)
})
