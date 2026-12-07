import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { dieRailInput, railPinSource } from "../fixtures/die-rails"
import { assertPackageAcMatches, packageCards } from "../fixtures/package-ac"

test("a floating ground pin's two shunts both contribute across its series path", async () => {
  const source = railPinSource({ power: "0 0 0", ground: "0.2 2n 1p" })
  const { definition, run } = dieRailInput()
  const converted = convertIbisModelToSpice(
    source,
    { ...definition, source: { content: source }, packageDieRails: "package" },
    run,
  )
  const ground = converted.metadata.packageRails!.railPins.find(
    ({ physicalPin }) => physicalPin === "6",
  )!
  const { boardNode: board, dieNode: die } = ground
  const cards = packageCards({ source: converted.source, names: ground.packageElements })
  const capacitors = cards.filter((card) => card.startsWith("C"))
  assert.equal(capacitors.length, 2)
  for (const card of capacitors)
    assert.deepEqual(new Set(card.split(" ").slice(1, 3)), new Set([board, die]))
  await assertPackageAcMatches({
    cards,
    reference: [
      `RREF ${board} mid 0.2`,
      `LREF mid ${die} 2e-9`,
      `CREF ${board} ${die} 1e-12`,
    ],
    ports: [board, die],
  })
})
