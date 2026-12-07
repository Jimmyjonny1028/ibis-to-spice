import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice, IbisError } from "../../lib"
import { dieRailInput, dieRailSource } from "../fixtures/die-rails"

test("ball counts must be positive integers on stamped rail pins", () => {
  const { definition, run } = dieRailInput()
  const invalid: Array<Record<string, number>> = [
    { "5": 0 },
    { "5": 1.5 },
    { "1": 2 },
    { "99": 2 },
  ]
  for (const packageBallCounts of invalid)
    assert.throws(
      () =>
        convertIbisModelToSpice(
          dieRailSource,
          { ...definition, packageBallCounts },
          run,
        ),
      (error) =>
        error instanceof IbisError && error.code === "invalid_ball_count",
    )
  const shared = convertIbisModelToSpice(
    dieRailSource.replace("6 VSS GND", "6 VSS GND\n7 VDD POWER"),
    {
      ...definition,
      source: {
        content: dieRailSource.replace("6 VSS GND", "6 VSS GND\n7 VDD POWER"),
      },
      pinMap: { ...definition.pinMap, "7": "VDD" },
      packageBallCounts: { "5": 2 },
    },
    run,
  )
  assert.equal(shared.metadata.packageRails!.railPins[0].ballCount, 2)
})
