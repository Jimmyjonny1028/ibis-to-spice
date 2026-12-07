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
