import assert from "node:assert/strict"
import createEngine from "@tscircuit/ngspice-spice-engine"
import type { SimulationAcSweepCurrentGraph } from "circuit-json"

/** Complex current of one source at one frequency. */
export interface ComplexCurrent {
  re: number
  im: number
}

/**
 * AC currents through 0 V sources on `ports` when `driven` carries a 1 V AC
 * source and every other port is held at 0 V. Frequencies are 1 MHz, 10 MHz,
 * 100 MHz and 1 GHz. Port names must be SPICE node names; the result is keyed
 * by node and lists one current per frequency.
 */
export async function acPortCurrents({
  cards,
  ports,
  driven,
}: {
  cards: string[]
  ports: string[]
  driven: string
}): Promise<Record<string, ComplexCurrent[]>> {
  const sources = ports.map((port, index) => {
    let amplitude = 0
    if (port === driven) amplitude = 1
    return `VPORT${index} ${port} 0 dc 0 ac ${amplitude}`
  })
  const deck = [
    "Package two-port oracle",
    ...cards,
    ...sources,
    // Package networks are linear; lossless loops through 0 V sources have no DC operating point.
    ".options noopac",
    ".ac dec 1 1Meg 1G",
    ".end",
  ].join("\n")
  const engine = await createEngine()
  const { simulationResultCircuitJson } = await engine.simulate(deck)
  const currents: Record<string, ComplexCurrent[]> = {}
  for (const [index, port] of ports.entries()) {
    const graph = simulationResultCircuitJson.find(
      (item) =>
        item.type === "simulation_ac_sweep_current_graph" &&
        item.name.toLowerCase() === `vport${index}`,
    ) as SimulationAcSweepCurrentGraph | undefined
    if (!graph) throw new Error(`Missing AC current for ${port}`)
    currents[port] = graph.complex_currents
  }
  return currents
}

/** Largest error between two current sets, relative to the largest magnitude. */
export function relativeCurrentError({
  actual,
  expected,
}: {
  actual: Record<string, ComplexCurrent[]>
  expected: Record<string, ComplexCurrent[]>
}): number {
  let scale = 0
  let error = 0
  for (const [port, currents] of Object.entries(expected))
    for (const [index, current] of currents.entries()) {
      const other = actual[port][index]
      scale = Math.max(scale, Math.hypot(current.re, current.im))
      error = Math.max(
        error,
        Math.hypot(current.re - other.re, current.im - other.im),
      )
    }
  return error / scale
}

/** Check every port's AC response against the same ports of an explicit circuit. */
export async function assertPackageAcMatches({
  cards,
  reference,
  ports,
}: {
  cards: string[]
  reference: string[]
  ports: string[]
}): Promise<void> {
  for (const driven of ports) {
    const error = relativeCurrentError({
      actual: await acPortCurrents({ cards, ports, driven }),
      expected: await acPortCurrents({ cards: reference, ports, driven }),
    })
    assert.ok(error < 1e-9, `${driven}: relative AC error ${error}`)
  }
}

/** Extract a package branch and refer its shunts to the AC test bench's ground. */
export function packageCards({
  source,
  names,
  ground,
}: {
  source: string
  names: string[]
  ground?: string
}): string[] {
  return source.split("\n").flatMap((line) => {
    if (!names.includes(line.split(" ")[0])) return []
    if (ground === undefined) return [line]
    return [line.replaceAll(` ${ground} `, " 0 ")]
  })
}

/** One explicit package ball with resistance, inductance and two half shunts. */
export function explicitPackageBall({
  name,
  board,
  die,
  resistance,
  inductance,
  capacitance,
}: {
  name: string
  board: string
  die: string
  resistance: number
  inductance: number
  capacitance: number
}): string[] {
  const cards: string[] = []
  let node = board
  if (resistance > 0) {
    node = `mid${name}`
    cards.push(`R${name} ${board} ${node} ${resistance}`)
  }
  cards.push(
    `L${name} ${node} ${die} ${inductance}`,
    `C${name}a ${board} 0 ${capacitance / 2}`,
    `C${name}b ${die} 0 ${capacitance / 2}`,
  )
  return cards
}
