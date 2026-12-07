import createEngine from "@tscircuit/ngspice-spice-engine"
import type { SimulationTransientVoltageGraph } from "circuit-json"
import type {
  ConvertedGeneralIbisComponent,
  IbisModelDefinition,
  IbisRunConfig,
} from "../../lib"
import { source as switchingSource } from "./switching"

/** Number of outputs that switch together in the simultaneous switching noise run. */
export const SWITCHING_OUTPUT_COUNT = 4
/** Board supply voltage in volts, equal to the model's [Voltage Range]. */
export const SUPPLY_VOLTS = 1.5

/**
 * The switching fixture's driver model with four outputs and one POWER and one
 * GND pin. Every pin uses the [Package] R/L/C, so the supply and ground pins
 * have a lossy inductive package branch between the board and the die.
 */
export const dieRailSource = switchingSource
  .replace(
    "R_pkg 0 0 0\nL_pkg 0 0 0\nC_pkg 0 0 0",
    "R_pkg 0.2 0.2 0.2\nL_pkg 2n 2n 2n\nC_pkg 1p 1p 1p",
  )
  .replace(
    "1 DQ driver\n2 VDD POWER\n3 VSS GND",
    "1 DQ0 driver\n2 DQ1 driver\n3 DQ2 driver\n4 DQ3 driver\n5 VDD POWER\n6 VSS GND",
  )

/** Four outputs driven by one shared bit pattern, so they switch simultaneously. */
export function dieRailInput(): {
  definition: IbisModelDefinition
  run: IbisRunConfig
} {
  const pinMap: Record<string, string> = { "5": "VDD", "6": "VSS" }
  const pinStates: IbisRunConfig["pinStates"] = {}
  const stimuli: IbisRunConfig["stimuli"] = {}
  for (let i = 0; i < SWITCHING_OUTPUT_COUNT; i++) {
    pinMap[String(i + 1)] = `DQ${i}`
    pinStates[`DQ${i}`] = { mode: "output", enabled: true }
    stimuli[`DQ${i}`] = {
      unitInterval: "2.5ns",
      startTime: "0ns",
      initialState: 0,
      pattern: { type: "bits", bits: "10", repeat: true },
    }
  }
  return {
    definition: {
      source: { content: dieRailSource },
      component: "fixture",
      pinMap,
      corner: "typical",
      packagePolicy: "vendor",
    },
    run: { duration: "10ns", pinStates, stimuli },
  }
}

/**
 * Add a caller-chosen capacitor between two die rail nodes. Package cards sit
 * at the end of the component subcircuit, so the card goes before its `.ends`.
 */
export function withDieCapacitor({
  converted,
  power,
  ground,
  capacitanceFarads,
}: {
  converted: ConvertedGeneralIbisComponent
  power: string
  ground: string
  capacitanceFarads: number
}): ConvertedGeneralIbisComponent {
  const name = converted.source.split("\n")[1].split(" ")[1]
  const end = `.ends ${name}\n`
  return {
    ...converted,
    source: converted.source.replace(
      end,
      `CDIE ${power} ${ground} ${capacitanceFarads}\n${end}`,
    ),
  }
}

/** Minimum and maximum voltage of one node over a transient run. */
export interface VoltageSwing {
  node: string
  minimumVolts: number
  maximumVolts: number
}

/**
 * Run the converted component in ngspice with an ideal board supply and a
 * 50 ohm load on every output, and report the swing of the named nodes.
 * `nodes` are names inside the component instance `XU`, e.g. `DIE4`.
 */
export async function simulateDieRails({
  converted,
  nodes,
}: {
  converted: ConvertedGeneralIbisComponent
  nodes: string[]
}): Promise<VoltageSwing[]> {
  const name = converted.source.split("\n")[1].split(" ")[1]
  const terminals = Object.values(converted.spicePinMapping).map((port) => {
    if (port === "VDD") return "vdd"
    if (port === "VSS") return "0"
    return port.toLowerCase()
  })
  const loads = Object.values(converted.spicePinMapping)
    .filter((port) => port.startsWith("DQ"))
    .map((port) => `R${port} ${port.toLowerCase()} 0 50`)
  const probes = nodes.map((node) => `xu.${node.toLowerCase()}`)
  const deck = [
    "Simultaneous switching die rails",
    converted.source,
    `XU ${terminals.join(" ")} ${name}`,
    `VSUPPLY vdd 0 ${SUPPLY_VOLTS}`,
    ...loads,
    `.save ${probes.map((probe) => `v(${probe})`).join(" ")}`,
    ".tran 5p 10n",
    ".end",
  ].join("\n")
  const engine = await createEngine()
  const { simulationResultCircuitJson } = await engine.simulate(deck)
  return nodes.map((node, index) => {
    const graph = simulationResultCircuitJson.find(
      (item) =>
        item.type === "simulation_transient_voltage_graph" &&
        item.name.toLowerCase() === probes[index],
    ) as SimulationTransientVoltageGraph | undefined
    if (!graph) throw new Error(`Missing ngspice trace for ${probes[index]}`)
    return {
      node,
      minimumVolts: Math.min(...graph.voltage_levels),
      maximumVolts: Math.max(...graph.voltage_levels),
    }
  })
}

/** Per-pin [Pin] R/L/C strings for the POWER and GND pins of the die rail fixture. */
export function railPinSource({
  power,
  ground,
}: {
  power: string
  ground: string
}): string {
  const signal = "0.2 2n 1p"
  return dieRailSource
    .replace(
      "[Pin] signal_name model_name",
      "[Pin] signal_name model_name R_pin L_pin C_pin",
    )
    .replace(
      "1 DQ0 driver\n2 DQ1 driver\n3 DQ2 driver\n4 DQ3 driver\n5 VDD POWER\n6 VSS GND",
      [
        `1 DQ0 driver ${signal}`,
        `2 DQ1 driver ${signal}`,
        `3 DQ2 driver ${signal}`,
        `4 DQ3 driver ${signal}`,
        `5 VDD POWER ${power}`,
        `6 VSS GND ${ground}`,
      ].join("\n"),
    )
}

/** The value (last word) of the SPICE card named `name`. */
export function cardValue({
  source,
  name,
}: {
  source: string
  name: string
}): number {
  const card = source.split("\n").find((line) => line.startsWith(`${name} `))
  if (!card) throw new Error(`Missing SPICE card ${name}`)
  return Number(card.split(" ").at(-1))
}

/** Two differently modeled supply pins mapped to the same wrapper port. */
export function parallelPowerPinsInput(): ReturnType<typeof dieRailInput> & {
  source: string
} {
  const input = dieRailInput()
  const source = railPinSource({ power: "0.2 2n 1p", ground: "0.4 3n 2p" })
    .replace("6 VSS GND", "7 VDD POWER 0.7 4n 3p\n6 VSS GND")
  return {
    ...input,
    source,
    definition: {
      ...input.definition,
      source: { content: source },
      pinMap: { ...input.definition.pinMap, "7": "VDD" },
    },
  }
}
