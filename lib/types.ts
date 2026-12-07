import type { CoupledPackageModel } from "./coupled-package"
import type { PackageModel } from "./package-model"
import type { WaveformTailTruncation } from "./switching-tail"

export type IbisCorner = "typical" | "minimum" | "maximum"
export type IbisRange<T = number> = [
  typical: T | null,
  minimum: T | null,
  maximum: T | null,
]
export type IbisTable = Array<[number, ...IbisRange]>

/** The voltage swing in volts and elapsed time between 20% and 80% of an edge. */
export interface IbisRampRatio {
  voltage: number
  timeSeconds: number
}

export interface IbisRamp {
  rising: IbisRange<IbisRampRatio>
  falling: IbisRange<IbisRampRatio>
  /** The load resistance in ohms, when explicitly specified by R_load. */
  loadOhms?: number
}

export interface IbisWaveform {
  kind: "rising" | "falling"
  resistance: number
  fixtureVoltage: IbisRange
  data: Array<
    [
      timeSeconds: number,
      typicalVoltage: number,
      minimumVoltage: number | null,
      maximumVoltage: number | null,
    ]
  >
}

export interface IbisBuffer {
  name: string
  type: string
  polarity?: "non-inverting" | "inverting"
  enable?: "active-high" | "active-low"
  /** The optional [Voltage Range] keyword. */
  voltage?: IbisRange
  capacitance: IbisRange
  pullup?: IbisTable
  pulldown?: IbisTable
  powerClamp?: IbisTable
  groundClamp?: IbisTable
  pullupReference?: IbisRange
  pulldownReference?: IbisRange
  powerClampReference?: IbisRange
  groundClampReference?: IbisRange
  externalReference?: IbisRange
  ramp?: IbisRamp
  waveforms: IbisWaveform[]
}

export interface IbisPackagePin {
  name: string
  signal: string
  model: string
  resistance?: number
  inductance?: number
  capacitance?: number
}

export interface IbisComponent {
  name: string
  pins: Record<string, IbisPackagePin>
  package: {
    resistance?: IbisRange
    inductance?: IbisRange
    capacitance?: IbisRange
  }
  coupledPackage?: string
  unsupportedFeatures?: string[]
  differentialPins: Array<{
    pin: string
    invertedPin: string
    voltage: number | null
    delay: IbisRange
  }>
  pinMapping: Record<
    string,
    {
      pullup?: string
      pulldown?: string
      powerClamp?: string
      groundClamp?: string
      external?: string
    }
  >
}

export interface IbisDocument {
  version: string
  components: Record<string, IbisComponent>
  selectors: Record<string, string[]>
  modelNames: string[]
  getBuffer(name: string): IbisBuffer
  getPackageModel(name: string): PackageModel
}

/** Clock values are seconds when numeric; strings use explicit time units. */
export interface IbisClock {
  type: "clock"
  period: number | string
  duration: number | string
  inverted?: boolean
}

export interface IbisPinBinding {
  pin: string
  model?: string
  mode: "input" | "output"
  stimulus?: IbisClock
}

/** TSX component port names are keys; `pin` selects the physical IBIS pin. */
export interface IbisModelConfig {
  source?: string
  sourceUrl?: string
  archivePath?: string
  /** Required for URL imports; hash is for the extracted .ibs bytes. */
  sha256?: string
  component: string
  pins: Record<string, IbisPinBinding>
  power: { vdd: string; vss: string }
  corner?: IbisCorner
  packageModel: "none" | "pin_rlc"
}

export interface ConvertedBuffer {
  source: string
  name: string
  buffer: IbisBuffer
  corner: IbisCorner
  weights?: Record<"rising" | "falling", Array<[number, number, number]>>
}

export interface ConvertedIbisComponent {
  source: string
  spicePinMapping: Record<string, string>
  sourceSha256?: string
  warnings: string[]
}

/** General API times are milliseconds when numeric; strings have explicit units. */
export type IbisTimeInput = number | string
export type IbisSource =
  | {
      url: string
      sha256: string
      archive?: { member: string; memberSha256?: string }
      file?: never
      content?: never
    }
  | {
      file: string
      sha256?: string
      archive?: { member: string; memberSha256?: string }
      url?: never
      content?: never
    }
  | {
      content: string
      sha256?: string
      url?: never
      file?: never
      archive?: never
    }
export interface IbisReferencePorts {
  pullup?: string
  pulldown?: string
  powerClamp?: string
  groundClamp?: string
  external?: string
}
/** Resolved source ports for the four drive and clamp rails and the optional external rail. */
export type ResolvedIbisReferencePorts = Required<
  Omit<IbisReferencePorts, "external">
> &
  Pick<IbisReferencePorts, "external">

/** Scalar reference voltages in volts for the drive and clamp tables. */
export type IbisReferenceVoltages = Record<
  keyof Omit<ResolvedIbisReferencePorts, "external">,
  number
>

export interface IbisModelDefinition {
  source: IbisSource
  component: string
  pinMap: Record<string, string>
  modelSelections?: Record<string, string>
  references?: Record<string, IbisReferencePorts>
  corner: IbisCorner
  packagePolicy: "vendor" | "omit"
  /**
   * How die rails connect under packagePolicy="vendor". "ideal-bias" (default)
   * pins each die rail behind a resistive package branch with an ideal VDIE
   * source. "package" emits no die bias sources: every die rail reaches the
   * board only through its package R/L/C, so the rails move with switching
   * current. Rail ports without a mapped physical pin stay direct terminals.
   */
  packageDieRails?: IbisPackageDieRails
  /**
   * Physical rail pin name -> number N >= 1 of identical package balls the pin
   * stands for. The pin's package branch becomes N balls in parallel.
   */
  packageBallCounts?: Record<string, number>
}
export type IbisPackageDieRails = "ideal-bias" | "package"
export type IbisPinRunState =
  | { mode: "input" }
  | { mode: "output"; enabled: boolean }
export interface IbisBitsStimulus {
  unitInterval: IbisTimeInput
  startTime: IbisTimeInput
  initialState: 0 | 1
  inverted?: boolean
  pattern: { type: "bits"; bits: string; repeat: boolean }
}
export interface IbisRunConfig {
  duration: IbisTimeInput
  pinStates: Record<string, IbisPinRunState>
  stimuli: Record<string, IbisBitsStimulus>
}
export interface IbisConversionMetadata {
  tableExtrapolation: "hold-endpoint-current"
  converterVersion: string
  sourceSha256: string
  packagePolicy: "vendor" | "omit"
  omissions: string[]
  packageData: {
    coupledModel?: string
    matrices?: CoupledPackageModel
    unusedPinPolicy?: "open-series-floating-capacitance"
    mappedPins: Array<{
      physicalPin: string
      port: string
      role: "signal" | "reference"
      resistanceOhms: number | null
      inductanceHenries: number | null
      capacitanceFarads: number | null
    }>
  }
  switchingTails?: WaveformTailTruncation[]
  packageRails?: IbisPackageRails
  differentialPins: IbisComponent["differentialPins"]
  pins: Array<{
    physicalPin: string
    port: string
    model: string
    selector: string
    selectorChoices: string[]
    modelType: string
    polarity: string
    polarityDeclared: boolean
    enable?: string
    enableControlLevel?: 0 | 1
    runState: IbisPinRunState
    references: ResolvedIbisReferencePorts
    stimulusHash?: string
  }>
}
/** IBIS rail roles a reference port can serve for one buffer. */
export type IbisRailRole = keyof IbisReferencePorts

/** One reference rail port of the converted subcircuit and the package branch feeding its die rail. */
export interface IbisPackageRailPin {
  port: string
  /** Subcircuit terminal of this port, e.g. REF0. */
  subcircuitPort: string
  /** Physical [Pin] name; absent when the port maps no physical pin and is a direct terminal. */
  physicalPin?: string
  roles: IbisRailRole[]
  /** Buffer instances (XBUF<i>) that use this rail. */
  buffers: string[]
  /** Subcircuit node where the package branch starts. */
  boardNode: string
  /** Die-side node the buffers connect to. */
  dieNode: string
  /** Pin whose package branch carries this rail: itself, or the matrix pin of a merged bus. */
  branchPin?: string
  ballCount: number
  /** Names of the SPICE elements of the branch: series, shunts, couplings and die bias. */
  packageElements: string[]
  /** The ideal VDIE source pinning the die rail, when packageDieRails is "ideal-bias". */
  dieBiasSource?: string
  /** All physical branches when several pins connect the same port to the die rail. */
  physicalBranches?: IbisPackageRailBranch[]
}

/** Package branch of one physical pin on a shared rail port. */
export interface IbisPackageRailBranch {
  physicalPin: string
  branchPin: string
  boardNode: string
  ballCount: number
  packageElements: string[]
}

/** Die-side rail nodes of one buffer instance. */
export interface IbisBufferDieRails {
  instance: string
  port: string
  physicalPin: string
  /** Node of each rail role inside the subcircuit. */
  nodes: ResolvedIbisReferencePorts
}

/** Structured package rail data so callers never parse SPICE text. */
export interface IbisPackageRails {
  dieRails: IbisPackageDieRails
  railPins: IbisPackageRailPin[]
  buffers: IbisBufferDieRails[]
}

export interface ConvertedGeneralIbisComponent extends ConvertedIbisComponent {
  metadata: IbisConversionMetadata
}
