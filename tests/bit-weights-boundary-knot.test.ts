import { expect, test } from "bun:test"
import { bitWeights, logicalBitSchedule } from "../lib/general"
import type { ConvertedBuffer } from "../lib/types"

const mockConvertedBuffer = {
  name: "TEST_BUF",
  source: "",
  corner: "typical",
  buffer: {} as ConvertedBuffer["buffer"],
  weights: {
    rising: [
      [0, 0, 1],
      [0.5e-9, 0.4, 0.6],
      [1.0e-9, 1, 0],
    ],
    falling: [
      [0, 1, 0],
      [0.5e-9, 0.6, 0.4],
      [1.0e-9, 0, 1],
    ],
  },
} satisfies ConvertedBuffer

test("bitWeights does not emit a duplicate timestamp when duration lands exactly on an interior waveform knot", () => {
  const schedule = logicalBitSchedule(
    {
      initialState: 0,
      startTime: "1ns",
      unitInterval: "2ns",
      pattern: { type: "bits", bits: "1", repeat: false },
    },
    "1.5ns",
  )

  const samples = bitWeights(mockConvertedBuffer, schedule)

  for (let i = 1; i < samples.length; i++) {
    expect(samples[i][0]).toBeGreaterThan(samples[i - 1][0])
  }
  const last = samples.at(-1)!
  expect(last[0]).toBeCloseTo(1.5e-9, 18)
  expect(last[1]).toBe(0.4)
  expect(last[2]).toBe(0.6)
})

test("bitWeights still interpolates cleanly when duration falls strictly between waveform knots", () => {
  const schedule = logicalBitSchedule(
    {
      initialState: 0,
      startTime: "1ns",
      unitInterval: "2ns",
      pattern: { type: "bits", bits: "1", repeat: false },
    },
    "1.25ns",
  )

  const samples = bitWeights(mockConvertedBuffer, schedule)

  for (let i = 1; i < samples.length; i++) {
    expect(samples[i][0]).toBeGreaterThan(samples[i - 1][0])
  }
  const last = samples.at(-1)!
  expect(last[0]).toBeCloseTo(1.25e-9, 18)
  expect(last[1]).toBeCloseTo(0.2, 12)
  expect(last[2]).toBeCloseTo(0.8, 12)
})
