import { test } from "bun:test"
import assert from "node:assert/strict"
import { convertIbisModelToSpice } from "../../lib"
import { dieRailInput, railPinSource } from "../fixtures/die-rails"
import { acPortCurrents, relativeCurrentError } from "../fixtures/package-ac"

/** Balls the VDD pin stands for. */
const BALL_COUNT = 3

test("a scalar rail pin with three balls matches three explicit package copies in ngspice AC", async () => {
  const text = railPinSource({ power: "0.2 2n 1p", ground: "0.2 2n 1p" })
  const { definition, run } = dieRailInput()
  const converted = convertIbisModelToSpice(
    text,
    {
      ...definition,
      source: { content: text },
      packageDieRails: "package",
      packageBallCounts: { "5": BALL_COUNT },
    },
    run,
  )
  const rails = converted.metadata.packageRails!
  const power = rails.railPins.find((rail) => rail.physicalPin === "5")!
  assert.equal(power.ballCount, BALL_COUNT)
  assert.deepEqual(power.roles, ["pullup", "powerClamp"])
  assert.deepEqual(power.buffers, ["XBUF0", "XBUF1", "XBUF2", "XBUF3"])
  assert.equal(power.dieBiasSource, undefined)
  const shuntReference = rails.buffers[0].nodes.pulldown
  const cards = converted.source
    .split("\n")
    .filter((line) => power.packageElements.includes(line.split(" ")[0]))
    .map((line) => line.replaceAll(` ${shuntReference} `, " 0 "))
  assert.equal(cards.length, 4)

  const copies = Array.from({ length: BALL_COUNT }, (_, copy) => [
    `RCOPY${copy} board${copy} mid${copy} 0.2`,
    `LCOPY${copy} mid${copy} die 2e-9`,
    `CCOPY${copy}a board${copy} 0 5e-13`,
    `CCOPY${copy}b die 0 5e-13`,
    `VTIE${copy} board board${copy} 0`,
  ]).flat()
  const converterPorts = [power.boardNode, power.dieNode]
  for (const driven of [0, 1]) {
    const actual = await acPortCurrents({
      cards,
      ports: converterPorts,
      driven: converterPorts[driven],
    })
    const expected = await acPortCurrents({
      cards: copies,
      ports: ["board", "die"],
      driven: ["board", "die"][driven],
    })
    const error = relativeCurrentError({
      actual: {
        board: actual[converterPorts[0]],
        die: actual[converterPorts[1]],
      },
      expected,
    })
    assert.ok(error < 1e-9, `relative AC error ${error}`)
  }
})
