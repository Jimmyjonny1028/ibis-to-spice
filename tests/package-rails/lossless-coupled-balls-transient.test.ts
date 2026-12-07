import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import {
  dieRailInput,
  dieRailSource,
  simulateDieRails,
  SUPPLY_VOLTS,
} from "../fixtures/die-rails"

const source = dieRailSource
  .replace("[Package]", "[Package Model] rails\n[Package]")
  .replace(
    "[End]",
    `[Define Package Model] rails
[Manufacturer] Test
[OEM] Test
[Description] Lossless coupled power and return
[Number Of Pins] 2
[Pin Numbers]
5
6
[Model Data]
[Inductance Matrix] Full_matrix
[Row] 5
0.5n 0.05n
[Row] 6
0.5n
[Capacitance Matrix] Full_matrix
[Row] 5
1p -0.3p
[Row] 6
1p
[End Model Data]
[End Package Model]
[End]`,
  )

test("three lossless coupled power balls reach a DC operating point and switch in ngspice", async () => {
  const { definition, run } = dieRailInput()
  const converted = convertIbisModelToSpice(
    source,
    {
      ...definition,
      source: { content: source },
      packageDieRails: "package",
      packageBallCounts: { "5": 3 },
    },
    run,
  )
  const { pullup } = converted.metadata.packageRails!.buffers[0].nodes
  const [power] = await simulateDieRails({ converted, nodes: [pullup] })
  // Some ngspice versions can recover from a singular DC matrix using a transient operating point.
  // Check the series path as well so that fallback does not mask the loop.
  assert.doesNotMatch(converted.source, /^LPKGB/m)
  assert.ok(
    Number.isFinite(power.minimumVolts) && power.minimumVolts < SUPPLY_VOLTS,
  )
  assert.ok(
    Number.isFinite(power.maximumVolts) && power.maximumVolts > SUPPLY_VOLTS,
  )
})
