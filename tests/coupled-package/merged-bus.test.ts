import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { mergedBusInput } from "../fixtures/coupled-package"

test("maps unlisted rail pins to the modeled package bus", () => {
  const { mergedSource, definition, run } = mergedBusInput()
  const merged = convertIbisModelToSpice(mergedSource, definition, run)
  assert.deepEqual(merged.metadata.packageData.matrices?.activePins, [
    "A1",
    "B1",
    "V2",
    "G2",
  ])
  assert.deepEqual(merged.metadata.packageData.matrices?.mergedPins, {
    V1: "V2",
    G1: "G2",
  })
  assert.match(merged.source, /VPKGM2 REF0 PKGM2 0/)
  assert.match(merged.source, /VPKGM3 REF1 PKGM3 0/)
  assert.doesNotMatch(merged.source, /RPKGU|LPKGU|CPKGU/)
})
