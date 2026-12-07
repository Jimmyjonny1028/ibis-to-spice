import { type IbisModelDefinition, type IbisRunConfig } from "../../lib"
export const source = `[IBIS Ver] 4.2
[Component] fixture
[Manufacturer] Test
[Package Model] coupled
[Package]
R_pkg 99 99 99
L_pkg 99n 99n 99n
C_pkg 99p 99p 99p
[Pin] signal_name model_name R_pin L_pin C_pin
A1 A input 9 9n 9p
B1 B input 8 8n 8p
V1 VDD POWER 7 7n 7p
G1 VSS GND 6 6n 6p
[Model] input
Model_type Input
C_comp 1p 1p 1p
[Voltage Range] 1.5 1.5 1.5
[Define Package Model] coupled
[Manufacturer] Test
[OEM] Test
[Description] Original coupled fixture
[Number Of Pins] 4
[Pin Numbers]
B1
G1
A1
V1
[Model Data]
[Resistance Matrix] Full_matrix
[Row] B1
2 .1 .2 0
[Row] G1
3 0 0
[Row] A1
1 0
[Row] V1
4
[Inductance Matrix] Full_matrix
[Row] B1
4n 0 -1n 0
[Row] G1
1n 0 0
[Row] A1
2n 0
[Row] V1
3n
[Capacitance Matrix] Full_matrix
[Row] B1
3p -.2p -.5p 0
[Row] G1
2p -.1p 0
[Row] A1
2p 0
[Row] V1
1p
[End Model Data]
[End Package Model]
[End]`

export function packageInput(isPowerBusMerged = false): {
  definition: IbisModelDefinition
  run: IbisRunConfig
} {
  const pinMap: Record<string, string> = {
    A1: "A",
    B1: "B",
    V1: "VDD",
    G1: "VSS",
  }
  if (isPowerBusMerged) pinMap.V2 = "VDD2"
  return {
    definition: {
      source: { file: "fixture.ibs" },
      component: "fixture",
      pinMap,
      corner: "typical",
      packagePolicy: "vendor",
    },
    run: {
      duration: "1ns",
      pinStates: { A: { mode: "input" }, B: { mode: "input" } },
      stimuli: {},
    },
  }
}

/**
 * The coupled fixture with a [Pin Mapping] rail bus: the matrix models V2 and
 * G2, and the mapped V1 and G1 merge into those matrix branches.
 */
export function mergedBusInput(): {
  mergedSource: string
  definition: IbisModelDefinition
  run: IbisRunConfig
} {
  const input = packageInput()
  const pinMap = input.definition.pinMap
  const busSource = source
    .replace(
      "[Model] input",
      `[Pin Mapping] pulldown_ref pullup_ref gnd_clamp_ref power_clamp_ref
A1 GND VDD GND VDD
B1 GND VDD GND VDD
G1 GND NC NC NC
G2 GND NC NC NC
V1 NC VDD NC NC
V2 NC VDD NC NC
[Model] input`,
    )
    .replace(
      "[Pin] signal_name model_name R_pin L_pin C_pin",
      "[Pin] signal_name model_name R_pin L_pin C_pin\nG2 VSS GND\nV2 VDD POWER",
    )
  const busStart = busSource.indexOf("[Define Package Model]")
  const mergedDefinition = busSource
    .slice(busStart)
    .replaceAll("G1", "G2")
    .replaceAll("V1", "V2")
  const mergedSource = `${busSource.slice(0, busStart)}${mergedDefinition}`
  const references = Object.fromEntries(
    ["A1", "B1"].map((pin) => [
      pin,
      {
        pullup: pinMap.V1,
        powerClamp: pinMap.V1,
        pulldown: pinMap.G1,
        groundClamp: pinMap.G1,
      },
    ]),
  )
  return {
    mergedSource,
    definition: { ...input.definition, references },
    run: input.run,
  }
}
