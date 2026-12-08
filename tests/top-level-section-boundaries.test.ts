import { expect, test } from "bun:test"
import { parseIbis } from "../lib/parse-ibis"

const ibisWithFollowingTopLevelSections = `[IBIS Ver] 5.0
[File Name] top_level_sections.ibs
[Component] TEST_IC
[Manufacturer] TestCorp
[Package]
R_pkg 0.1 0.05 0.2
L_pkg 1.0n 0.5n 2.0n
C_pkg 1.0p 0.5p 2.0p
[Pin] signal_name model_name R_pin L_pin C_pin
1 DQ DRIVER_A 0.1 1.0n 1.0p
2 DQ_SUB DRIVER_WITH_SUB 0.1 1.0n 1.0p
3 VDD POWER NA NA NA
4 VSS GND NA NA NA

[Model] DRIVER_A
Model_type Output
C_comp 1.0p 0.8p 1.2p
[Voltage Range] 3.3 3.0 3.6
[Pullup]
-3.3 0.0 0.0 0.0
0.0 0.0 0.0 0.0
3.3 -0.05 -0.04 -0.06
[Pulldown]
-3.3 0.0 0.0 0.0
0.0 0.0 0.0 0.0
3.3 0.05 0.04 0.06
[Ramp]
dV/dt_r 1.0/1.0n 0.9/1.1n 1.1/0.9n
dV/dt_f 1.0/1.0n 0.9/1.1n 1.1/0.9n

[Submodel] BUS_HOLD
Submodel_type Dynamic_clamp
[GND Pulse Table]
0.0 0.0 0.0 0.0
1.0n 1.0 1.0 1.0

[Test Data] TD_1
Test_data_type Single_ended
[Test Load] TL_1
Test_load_type Single_ended

[Model] DRIVER_WITH_SUB
Model_type Output
C_comp 1.0p 0.8p 1.2p
[Voltage Range] 3.3 3.0 3.6
[Add Submodel]
BUS_HOLD Non-Driving
[Pullup]
-3.3 0.0 0.0 0.0
3.3 -0.05 -0.04 -0.06
[Pulldown]
-3.3 0.0 0.0 0.0
3.3 0.05 0.04 0.06

[End]
`

test("top-level [Submodel], [Test Data], and [Test Load] sections do not bleed into preceding [Model]", () => {
  const document = parseIbis(ibisWithFollowingTopLevelSections)
  const buffer = document.getBuffer("DRIVER_A")
  expect(buffer.name).toBe("DRIVER_A")
  expect(buffer.type).toBe("output")
  expect(buffer.pullup).toHaveLength(3)
  expect(buffer.pulldown).toHaveLength(3)
})

test("a [Model] that explicitly declares [Add Submodel] is still rejected", () => {
  const document = parseIbis(ibisWithFollowingTopLevelSections)
  expect(() => document.getBuffer("DRIVER_WITH_SUB")).toThrow(
    "DRIVER_WITH_SUB: [add submodel] is not supported",
  )
})
