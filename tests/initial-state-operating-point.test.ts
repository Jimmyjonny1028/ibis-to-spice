import { expect, test } from "bun:test"
import createEngine from "@tscircuit/ngspice-spice-engine"
import { convertIbisModelToSpice } from "../lib"
import { vendorSource } from "./vendor-fixtures"

// A driver into a DC-floating net (series R, load C) has only rshunt at DC.
// Gmin and source stepping are off so the deck must solve by plain Newton.
// Fails until the converter seeds the pad at its initial drive level.
for (const [initialState, expected] of [[1, 3.3], [0, 0]] as const) {
  test.failing(`operating point starts at the driver's initial level ${initialState}`, async () => {
    const source = vendorSource("sn74lvc1g04.ibs")
    const converted = convertIbisModelToSpice(source, { source: { content: source }, component: "LVC1G04_DCK", pinMap: { "4": "Y", "5": "VCC", "3": "GND" }, modelSelections: { "4": "LVC1G04_OUT_33" }, corner: "typical", packagePolicy: "omit" }, { duration: "500ns", pinStates: { Y: { mode: "output", enabled: true } }, stimuli: { Y: { unitInterval: "50ns", startTime: "0ns", initialState, pattern: { type: "bits", bits: String(initialState), repeat: true } } } })
    const name = converted.source.match(/\.subckt (\S+)/)![1]
    const deck = `Initial state operating point\n.options rshunt=1e10 gminsteps=0 srcsteps=0\n${converted.source}\nVdd dd 0 3.3\nX1 y 0 dd ${name}\nRs y far 0.5\nCl far 0 2p\n.op\n.end`
    const engine = await createEngine()
    const { simulationResultCircuitJson: json } = await engine.simulate(deck)
    const voltage = json.find((item: any) => item.type === "simulation_dc_operating_point_voltage" && item.name === "far")!.voltage
    expect(Math.abs(voltage - expected)).toBeLessThan(0.01)
  }, 60000)
}
