import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { mergedBusInput } from "../fixtures/coupled-package"

test("a pin merged into a matrix bus reports and scales the shared matrix branch", () => {
  const { mergedSource, definition, run } = mergedBusInput()
  const converted = convertIbisModelToSpice(
    mergedSource,
    {
      ...definition,
      packageDieRails: "package",
      packageBallCounts: { V1: 3 },
    },
    run,
  )
  assert.doesNotMatch(converted.source, /^VDIE/m)
  const rails = converted.metadata.packageRails!
  const power = rails.railPins.find((rail) => rail.physicalPin === "V1")!
  assert.equal(power.branchPin, "V2")
  assert.equal(power.ballCount, 3)
  assert.equal(power.boardNode, "PKGM2")
  assert.equal(power.dieNode, "PKGD2")
  assert.deepEqual(power.packageElements, [
    "VPKGM2",
    "VPKGS2",
    "RPKG2",
    "LPKG2",
    "CPKG2a",
    "CPKG2b",
    "RPKGB2",
    "LPKGB2",
    "CPKGB2a",
    "CPKGB2b",
  ])
  assert.match(converted.source, /^RPKGB2 PKGM2 PKGB2 2$/m)
  assert.match(converted.source, /^LPKGB2 PKGB2 PKGD2 1\.5\d*e-9$/m)
  const ground = rails.railPins.find((rail) => rail.physicalPin === "G1")!
  assert.equal(ground.branchPin, "G2")
  assert.ok(ground.packageElements.includes("HPKG1_3"))
  for (const buffer of rails.buffers) {
    assert.equal(buffer.nodes.pullup, power.dieNode)
    assert.equal(buffer.nodes.pulldown, ground.dieNode)
  }
})
