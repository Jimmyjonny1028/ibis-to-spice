# @tscircuit/ibis-to-spice

Deterministic IBIS electrical-table conversion to ngspice behavioral subcircuits. This source package lives in the normal tscircuit example's workspace; no LLM runs during conversion or simulation. The typed TSX adapter, extraction pipeline and examples are documented by the repository's root README.

From this repository:

```sh
npm install
npm run fixtures:fetch
npm run typecheck
npm test
npm run test:package
```

Git snapshots include the generated Node ESM API, CLI and bundled declarations
in `dist`. This makes nested Git installs usable before any lifecycle scripts
run: Bun can start a parent's `prepare` concurrently with its dependencies,
and bundling declarations from inside `node_modules` leaves relative imports.
The converter therefore needs no install-time `prepare` hook or dependency mutation.

`prepack` builds the same artifacts from source before `npm pack`/publication.
If development dependencies are absent, it installs the pinned build tools
locally with lifecycle scripts disabled. Packed artifacts need no build tools.
Declarations are bundled without relative imports for strict NodeNext consumers.
After changing source, run `npm run build` and commit `dist` with the source.
`npm run test:package` rebuilds a clean source copy and compares every generated
file with the committed distribution before exercising a packed consumer.

For consumers that should not rebuild, pin the prepared archive at
`https://api.github.com/repos/tscircuit/ibis-to-spice/tarball/<full-sha>`.
It contains the committed distribution and installs without lifecycle scripts.
Git/codeload pins contain the same artifacts, but some package managers choose
to run `prepack` for Git sources and require build approval. Source packing uses
Node/npm; Bun is needed only for development tests and vendor scripts.

The tests download original TI AM335x, TI SN65HVD72 RS485, TI SN74LVC1G04 CMOS and Winbond W631GG6MB files. Both archive and extracted-file hashes are pinned in `vendor-fixtures/models.lock.json`. Copyrighted vendor model files remain under ignored `.cache/vendors` and are not redistributed.

## General API

Keep reusable electrical definitions separate from experiment controls:

```ts
import {
  convertIbisModelToSpice,
  loadIbisDefinitionSource,
  type IbisModelDefinition,
} from "@tscircuit/ibis-to-spice"

const definition: IbisModelDefinition = {
  source: {
    url: "https://www.ti.com/lit/zip/sllm183",
    sha256: "935ce893dc388969a3e1319153daaa81e1486d786b87eed6a7d543b5f5dbfcba",
    archive: {
      member: "SN65HVD72_IBIS/sn65hvd72.ibs",
      memberSha256: "293f71f8d6c8764914a73564ebbb5b9e0e706d9dcc18d87aae91f1def06ca47e",
    },
  },
  component: "SN65HVD72D",
  pinMap: { "6": "A", "7": "B", "8": "VCC", "5": "GND" },
  corner: "typical",
  packagePolicy: "omit",
}
const source = await loadIbisDefinitionSource(definition.source)
const stimulus = {
  unitInterval: "4us", startTime: "4us", initialState: 0 as const,
  pattern: { type: "bits" as const, bits: "00111010", repeat: true },
}
const result = convertIbisModelToSpice(source, definition, {
  duration: "40us",
  pinStates: {
    A: { mode: "output", enabled: true },
    B: { mode: "output", enabled: true },
  },
  stimuli: { A: stimulus, B: { ...stimulus, inverted: true } },
})
// result.source: electrical wrapper and internal control PWLs
// result.spicePinMapping: wrapper terminal -> local TSX signal/reference port
// result.metadata: source hash, models, selectors, rails, run states and controls
```

`pinMap` maps physical vendor pins to local TSX ports. `modelSelections` chooses a permitted model for each ambiguous vendor selector. Per-pin `references` may explicitly name pullup, pulldown, power-clamp, ground-clamp and external-reference ports, including ports absent from `pinMap`. Otherwise, inference requires unambiguous mapped vendor power/ground pins or `[Pin Mapping]` networks. Independent rail terminals preserve different reference voltages; callers supply the actual rail sources. Die capacitance is modeled against the pulldown reference.

To inspect one signal pin's rail wiring, call
`resolveIbisReferences({ component, pin, pinToSourcePort, explicitReferences })`.
Pass the parsed component, physical pin name, physical-pin-to-port map and any
overrides for that pin. The result gives the drive and clamp ports and adds
`external` when mapped. Pass `voltageCheck: { buffer, corner }` to apply the
converter's selected-corner checks to the same wiring. Rail mapping errors use
the existing `IbisError.code` values in `IBIS_REFERENCE_ERROR_CODES`.
`IbisReferenceError.reason` distinguishes shorted drive rails from invalid
overrides.

The optional external reference is wired through an independent `EXT_REF` terminal and retained in metadata. IBIS 4.2 defines `[External Reference]` as a receiver-threshold supply, rather than an I/V current return ([specification, section 6](https://ibis.org/ver4.2/ver4_2.txt)). It is a high-impedance terminal here: analog clamp currents and `C_comp` keep their own reference nodes. `[Pin Mapping]` `ext_ref` networks resolve through mapped POWER pins' `pullup_ref` bus, or callers can name the local reference port explicitly. Callers supply its voltage at the board terminal. With vendor package parasitics, a resistive physical VREF branch can also use the nominal `[External Reference]` value to bias its die terminal. Receiver thresholds are outside the conversion scope.

Source forms are exactly one of `url`, `file` or `content`. `source.sha256` verifies the original downloaded, read or inline UTF-8 bytes **before extraction**; URL sources require it. ZIP sources select `archive.member` and can additionally pin the extracted bytes with `archive.memberSha256`. The old `archive.sha256` key is rejected. File sources require a caller-owned `readFile(path)` callback so resolution is relative to the declaring project file. Strings preserve vendor bytes, including CRLF and UTF-8 BOM.

`convertIbisModelToSpice` accepts the already-resolved IBIS bytes: it checks `archive.memberSha256` for an archive definition, or `source.sha256` for a direct definition. The loader owns original archive verification. Returned `sourceSha256` and `metadata.sourceSha256` always identify the IBIS bytes used for conversion, even when `source.sha256` identifies a ZIP file. The legacy `loadIbisSource` API retains its existing checksum contract.

New numeric time inputs are **milliseconds**, matching tscircuit's transient API; strings accept explicit `s`, `ms`, `us`, `ns` and `ps`. Stimuli drive the selected electrical buffer's logical control. Explicit caller inversion applies to the initial state and all pattern bits once; declared vendor `Polarity` applies separately once. Repeated equal bits hold their state without another transition. Nonrepeating bits must cover the run. Missing vendor polarity uses an explicitly reported noninverting pad-control convention; this does not infer a chip's functional truth table. `[Diff Pin]` does not invent another driver or complement a separately controlled leg.

I/V tables use piecewise-linear interpolation and hold the endpoint **current** outside each vendor-supplied voltage domain, consistently in switching extraction and emitted SPICE. Metadata records `tableExtrapolation: "hold-endpoint-current"`. This numerical boundary policy does not clamp pad voltage or validate device behavior beyond the measured table domain. It avoids inventing distant DC roots by extrapolating a declining final segment; the LVC pulldown table, for example, otherwise extrapolates to a false zero-current root near 60.77V on a 3.3V supply. Raw startup and receiver ringing remain in solver output.

Every modeled signal requires a compatible fixed run state. Enabled output requires one stimulus; input and disabled output prohibit stimulus. Fixed drive-enable intent follows vendor `Enable` polarity and is recorded in metadata. Dynamic direction/enable transitions remain unsupported.

## Electrical scope and evidence

Supported selected models are table-based `Input`, `Output`, `I/O` and `3-state`, with clamp I/V tables, `C_comp`, explicit corners and lumped package R/L/C. Actual output transitions require two independent resistive V/T fixtures per edge. The converter derives switching weights from those tables, clamps, capacitance and fixture currents; the PWL sources control weights, never force output-pad voltages.

`packagePolicy: "vendor"` stamps scalar signal and supply/reference R/L/C. Shunt capacitance splits equally between the board and die ends of each branch. A rail with nonzero DC resistance gets a nominal die bias (`VDIE`) when IBIS declares one, unless `packageDieRails: "package"` is set. A lossless rail uses the board bias.

For a local `[Define Package Model]`, the converter reads full, banded or sparse R/L/C matrices in `[Pin Numbers]` order. The R/L series paths of unused pins are open. Capacitance on unused floating pins is eliminated with a charge-conserving Schur complement. Pins outside the matrix use scalar data or are associated with a matrix pin on a merged rail bus. The default output uses one package branch for a merged bus. With package rail modeling enabled, each mapped pin has a branch to the common die rail. The result records the reduced matrices and reports any conversion of positive coupling magnitudes to Maxwell signs. `parseIbis(source).getPackageModel(name)` returns the declared matrices and pins on demand. External package files and distributed package sections are outside this scope.

### Package die rails and parallel balls

Simultaneous switching noise (SSN) is the dip of a chip's internal (die) supply and the rise of its die ground when many outputs switch at once: the supply current changes quickly through the package inductance between the board and the die. Two optional definition fields let callers model it without editing SPICE text. Leaving both options out preserves the default output byte for byte.

| Field | Type | Default | Effect under `packagePolicy: "vendor"` |
|---|---|---|---|
| `packageDieRails` | `"ideal-bias" \| "package"` | `"ideal-bias"` | `"package"` emits no `VDIE` sources. Every die pullup, pulldown, power-clamp and ground-clamp rail reaches the board only through its package R/L/C, including a pin shared by both clamps, a merged rail bus, and zero-R, zero-L or capacitor-only branches. A rail port that maps no physical pin is a direct terminal. No die capacitance is added; callers choose it. |
| `packageBallCounts` | `Record<physicalPin, number>` | `{}` | A mapped rail pin stands for N ≥ 1 identical balls in parallel. A scalar branch becomes R/N, L/N and N times the board-side and die-side shunt C. Extra balls add reference capacitance. The converter folds lossless copies into the inductance matrix and keeps a parallel series branch for resistive copies. Each physical pin has its own count, which defaults to one. |

```ts
const result = convertIbisModelToSpice(source, {
  ...definition,
  packagePolicy: "vendor",
  packageDieRails: "package",
  packageBallCounts: { E5: 12, A1: 16 },
}, run)
const { railPins, buffers } = result.metadata.packageRails!
// railPins[i]: { port, subcircuitPort: "REF0", physicalPin, roles, buffers: ["XBUF0"],
//   boardNode, dieNode, branchPin, ballCount, packageElements: ["RPKG4", ...], dieBiasSource? }
// buffers[i]: { instance: "XBUF0", port, physicalPin, nodes: { pullup, pulldown, powerClamp, groundClamp, external? } }
```

`metadata.packageRails` is present for every conversion. Package cards are the last cards before the component's `.ends`, so a caller can add its own die decoupling there between the reported die nodes.

Setting `packageDieRails: "package"` or supplying a ball count enables per-pin package branches under `packagePolicy: "vendor"`. If two physical pins map to one port, their branches meet at the same board node and at the same die node. Each count expands only the named pin, using that pin's package values. A merged matrix bus also shares a die node, even when its mapped pins have separate board ports. The listed matrix pin carries the couplings to neighboring pins. If it is unmapped, the first mapped member represents it. Other mapped members use its self resistance, self inductance and reference capacitance as uncoupled branches. The reference capacitance is the sum of the matrix row, after accounting for the capacitances to neighboring pins.

Lossless series paths on the same board port and die rail share an equivalent inductor. If a pin already shorts these nodes, the converter folds any inductive coupling into the remaining matrix. All pins still contribute their specified shunt capacitance. For lossless pins that meet at the same node on the board, map them to the same port so the converter can reduce their shared path. Separate mapped ports describe separate board inputs to the package.

For ports with several stamped pins, `railPins[i].physicalBranches` lists the pin, branch key, board node, ball count and SPICE element names for each branch. The existing singular fields describe the first mapped physical pin. For a scalar ground pin that is its own shunt reference, each half of the package capacitance connects across the board-to-die path. This works with ground rails that float relative to SPICE node zero.

**Coupled matrix pins with N balls.** One ball has the mutual resistance, inductance and capacitance in the matrix. Each extra ball contributes its self resistance, self inductance and reference capacitance. The mutual capacitance stays in place once.

For a pin with zero resistance and a nonzero self inductance L, the emitted matrix uses L/N for the pin and M/N for each mutual inductance M to a neighbor. The inductance terms between neighbors j and k decrease by (1 − 1/N) M<sub>j</sub>M<sub>k</sub>/L, including each neighbor's self term. This gives one series path and removes the circulating current that can make ngspice's DC operating point singular. A pin with zero resistance and inductance already shorts its board and die ends. Its extra balls contribute reference capacitance at the shared node.

For a resistive pin, the converter keeps one parallel branch for its N − 1 uncoupled copies and uses R/(N − 1) and L/(N − 1) for the series values. This preserves the full frequency response when eliminating the parallel branch would give a frequency-dependent impedance. Extra-ball shunts scale with N − 1 in either case.

`packagePolicy: "omit"` excludes the package and records its omission. Metadata keeps the declared scalar terms, using null for an unavailable value.

Adjacent transitions may share a PWL knot when the coefficients agree within 0.01. If a measured edge overlaps the next transition, conversion trims its tail only when both fixture voltages have settled within 1% of their final swings and the held switching coefficients stay within 0.01. The result records each cutoff and its measured error in `metadata.switchingTails`. A capture ending within an edge gets one final sample, interpolated when it falls between measured knots.

The real SN74LVC1G04 general-API fixture regression measured maximum RMS error **0.0031010076412668944 V** across its original two rising and two falling fixtures. The real SN65HVD72 test executes nonalternating repeated data through two complementary electrical output legs and a 54-ohm differential load. Existing TI/Winbond tests check vendor selectors, static currents, package mapping and local-ground offsets. Fixture agreement establishes consistency with the vendor data used for reconstruction; it does not independently validate silicon, board extraction or protocol compliance.

The lower-level `parseIbis`, `convertIbisBuffer`, `logicalBitSchedule` and `bitWeights` helpers are exported. Legacy `convertIbisComponentToSpice`, `resolveIbisModel` and the CLI remain compatible with the earlier clock configuration; **legacy numeric times remain seconds**. New TSX examples use the general definition/run API.
