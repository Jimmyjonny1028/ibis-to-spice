import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { points } from "../fixtures/switching"
import { vendorSource } from "../vendor-fixtures"

for (const [unitInterval, duration] of [
  ["0.375ns", "0.75ns"],
  ["40ns", "80ns"],
]) {
  // The shorter interval trims a settled rising tail. The longer one retains it.
  test.failing(`keeps changing coefficient knots at least 1 ps apart at ${unitInterval}`, () => {
    const text = vendorSource("W631GG6MB-12.ibs")
    const converted = convertIbisModelToSpice(
      text,
      {
        source: { content: text },
        component: "W631GG6MB-12",
        pinMap: { E3: "DQ", A1: "VDD", B1: "GND" },
        modelSelections: { E3: "DATA_34" },
        corner: "typical",
        packagePolicy: "omit",
      },
      {
        duration,
        pinStates: { DQ: { mode: "output", enabled: true } },
        stimuli: {
          DQ: {
            unitInterval,
            startTime: "0ns",
            initialState: 0,
            pattern: { type: "bits", bits: "10", repeat: false },
          },
        },
      },
    )

    for (const label of ["KU", "KD"] as const) {
      const knots = points({ text: converted.source, label })
      for (let i = 1; i < knots.length; i++) {
        const [time, value] = knots[i]
        const [previousTime, previousValue] = knots[i - 1]
        if (value === previousValue) continue
        const spacingPs = (time - previousTime) * 1e12
        assert.ok(
          spacingPs >= 1,
          `${label} changes by ${value - previousValue} across ${spacingPs} ps at ${time} s`,
        )
      }
    }
  })
}
