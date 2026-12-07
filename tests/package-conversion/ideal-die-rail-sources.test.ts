import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import {
  dieRailInput,
  dieRailSource,
  SUPPLY_VOLTS,
  simulateDieRails,
  withDieCapacitor,
} from "../fixtures/die-rails"

/** A die rail that moves by less than this is pinned. */
const PINNED_RAIL_TOLERANCE_VOLTS = 1e-9
/** Four outputs switching through 2 nH must move each die rail by at least this. */
const MINIMUM_NOISE_VOLTS = 0.01
/** On-die decoupling a caller might choose; the converter adds none. */
const DIE_CAPACITANCE_FARADS = 1e-9

test("die rails stay pinned by VDIE by default and move through the package when packageDieRails is package", async () => {
  const { definition, run } = dieRailInput()
  const pinned = convertIbisModelToSpice(dieRailSource, definition, run)
  const pinnedRails = pinned.metadata.packageRails!.buffers[0].nodes
  assert.ok(
    pinned.metadata.packageRails!.railPins.every((rail) => rail.dieBiasSource),
  )
  const [pinnedPullup, pinnedPulldown] = await simulateDieRails({
    converted: pinned,
    nodes: [pinnedRails.pullup, pinnedRails.pulldown],
  })

  const packaged = convertIbisModelToSpice(
    dieRailSource,
    { ...definition, packageDieRails: "package" },
    run,
  )
  assert.doesNotMatch(packaged.source, /^VDIE/m)
  const rails = packaged.metadata.packageRails!.buffers[0].nodes
  const [pullup, pulldown] = await simulateDieRails({
    converted: packaged,
    nodes: [rails.pullup, rails.pulldown],
  })
  const [decoupledPullup, decoupledPulldown] = await simulateDieRails({
    converted: withDieCapacitor({
      converted: packaged,
      power: rails.pullup,
      ground: rails.pulldown,
      capacitanceFarads: DIE_CAPACITANCE_FARADS,
    }),
    nodes: [rails.pullup, rails.pulldown],
  })
  const cases = ["ideal-bias", "package", "package + 1 nF caller die cap"]
  console.table(
    [
      pinnedPullup,
      pinnedPulldown,
      pullup,
      pulldown,
      decoupledPullup,
      decoupledPulldown,
    ].map((swing, index) => ({
      case: cases[Math.floor(index / 2)],
      ...swing,
      swingMillivolts: (swing.maximumVolts - swing.minimumVolts) * 1e3,
    })),
  )
  for (const volts of [pinnedPullup.minimumVolts, pinnedPullup.maximumVolts])
    assert.ok(Math.abs(volts - SUPPLY_VOLTS) < PINNED_RAIL_TOLERANCE_VOLTS)
  for (const volts of [
    pinnedPulldown.minimumVolts,
    pinnedPulldown.maximumVolts,
  ])
    assert.ok(Math.abs(volts) < PINNED_RAIL_TOLERANCE_VOLTS)
  assert.ok(SUPPLY_VOLTS - pullup.minimumVolts > MINIMUM_NOISE_VOLTS)
  assert.ok(pulldown.maximumVolts > MINIMUM_NOISE_VOLTS)
  assert.ok(SUPPLY_VOLTS - decoupledPullup.minimumVolts > MINIMUM_NOISE_VOLTS)
  assert.ok(
    decoupledPullup.maximumVolts - decoupledPullup.minimumVolts <
      pullup.maximumVolts - pullup.minimumVolts,
  )
})
