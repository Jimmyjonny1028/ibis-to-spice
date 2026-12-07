import { IbisError } from "./parse-ibis"
import type {
  IbisComponent,
  IbisConversionMetadata,
  IbisPackageDieRails,
} from "./types"
import {
  buildCoupledPackageStamps,
  type CoupledPackageModel,
  PI_SECTION_SHUNT_COUNT,
} from "./coupled-package"
import {
  buildPackageBranch,
  type PackageBranch,
  type PinPackageTerms,
} from "./package-branch"
import {
  DIE_VOLTAGE_TOLERANCE_VOLTS,
  type resolveRailReferences,
} from "./package-rails"

/** Physical pin label from the component [Pin] table. */
type PackagePinName = keyof IbisComponent["pins"]

/** Circuit JSON port and physical pin corresponding to a SPICE wrapper terminal. */
export interface PackageTerminal {
  boardSpiceNode: string
  port: string
  packagePinName?: PackagePinName
  terms?: PinPackageTerms
}

/** One SPICE card of the package network and the package branches it belongs to. */
export interface PackageStamp {
  card: string
  /** Branch keys: the physical pin, or the matrix pin of a merged bus. */
  branches: PackagePinName[]
}

/** Package branches and the node remapping for die buffers. */
export interface PackageNetwork {
  branches: Map<PackagePinName, PackageBranch>
  dieSpiceNodes: Map<string, string>
  elements: PackageStamp[]
}

/** The package branch a mapped physical pin uses: its own, or its merged matrix pin's. */
export function packageBranchKey({
  packagePinName,
  coupled,
}: {
  packagePinName: PackagePinName
  coupled?: CoupledPackageModel
}): PackagePinName {
  return coupled?.mergedPins[packagePinName] || packagePinName
}

/** Resolve wrapper terminals independently of physical package pins. */
export function resolvePackageTerminals(
  mapping: Record<string, string>,
  mappedPins: IbisConversionMetadata["packageData"]["mappedPins"],
): PackageTerminal[] {
  return Object.entries(mapping).map(([boardSpiceNode, port]) => {
    const terms = mappedPins.find((pin) => pin.port === port)
    return {
      boardSpiceNode,
      port,
      packagePinName: terms?.physicalPin,
      terms,
    }
  })
}

/** Pick one external terminal for each package branch, prioritizing its matrix pin. */
export function buildPackageNetwork({
  terminals,
  coupled,
  component,
  references,
  dieRails,
  ballCounts,
}: {
  terminals: PackageTerminal[]
  coupled?: CoupledPackageModel
  component: IbisComponent
  references: ReturnType<typeof resolveRailReferences>
  dieRails: IbisPackageDieRails
  /** Balls per branch key, from resolveBranchBallCounts. */
  ballCounts: Map<PackagePinName, number>
}): PackageNetwork {
  const branches = new Map<PackagePinName, PackageBranch>()
  const dieSpiceNodes = new Map<string, string>()
  const elements: PackageStamp[] = []
  const mergedVoltages = new Map<PackagePinName, number>()
  for (const [index, terminal] of terminals.entries()) {
    const { packagePinName, port, boardSpiceNode } = terminal
    if (packagePinName === undefined) {
      dieSpiceNodes.set(port, boardSpiceNode)
      continue
    }
    const matrixPinName = packageBranchKey({ packagePinName, coupled })
    const railVoltageVolts = references.get(port)?.voltageVolts
    const previous = mergedVoltages.get(matrixPinName)
    if (railVoltageVolts !== undefined) {
      if (
        previous !== undefined &&
        Math.abs(previous - railVoltageVolts) > DIE_VOLTAGE_TOLERANCE_VOLTS
      )
        throw new IbisError(
          "invalid_package",
          `${component.name}: incompatible die voltages on merged package pin ${matrixPinName}`,
        )
      mergedVoltages.set(matrixPinName, railVoltageVolts)
    }
    if (branches.has(matrixPinName)) continue
    const canonicalTerminal = terminals.find(
      (entry) => entry.packagePinName === matrixPinName,
    )
    let dieBiasVolts = railVoltageVolts
    if (dieRails === "package") dieBiasVolts = undefined
    const branch = buildPackageBranch({
      terminal: canonicalTerminal?.boardSpiceNode || boardSpiceNode,
      packagePinName: canonicalTerminal?.packagePinName || packagePinName,
      index,
      matrixPinName,
      terms: canonicalTerminal?.terms || terminal.terms,
      coupled,
      railVoltageVolts: dieBiasVolts,
      ballCount: ballCounts.get(matrixPinName),
    })
    branches.set(matrixPinName, branch)
    for (const card of branch.elements)
      elements.push({ card, branches: [matrixPinName] })
  }
  for (const { port, packagePinName } of terminals) {
    if (packagePinName === undefined) continue
    const branch = branches.get(packageBranchKey({ packagePinName, coupled }))
    if (!branch)
      throw new IbisError(
        "invalid_package",
        `${packagePinName}: missing package branch`,
      )
    dieSpiceNodes.set(port, branch.dieSpiceNode)
  }
  return { branches, dieSpiceNodes, elements }
}

/** Obtain a shared pulldown node when one exists. The matrix reference is global for multiple banks. */
function resolveCapacitanceGround(
  groundSpiceNodes: Array<string | undefined>,
): string {
  const nodes = new Set(groundSpiceNodes)
  const [groundSpiceNode] = nodes
  if (nodes.size === 1 && groundSpiceNode !== undefined) return groundSpiceNode
  return "0"
}

/** Attach the matrix and pin-level shunts to their electrical reference. */
export function buildPackageCapacitances({
  terminals,
  network,
  pins,
  coupled,
  railReferences,
  ballCounts,
}: {
  terminals: PackageTerminal[]
  network: PackageNetwork
  pins: IbisConversionMetadata["pins"]
  coupled?: CoupledPackageModel
  railReferences: ReturnType<typeof resolveRailReferences>
  ballCounts: Map<PackagePinName, number>
}): PackageStamp[] {
  const { dieSpiceNodes, branches } = network
  const ground = resolveCapacitanceGround(
    pins.map((pin) => dieSpiceNodes.get(pin.references.pulldown)),
  )
  const elements: PackageStamp[] = []
  for (const [index, { packagePinName, port }] of terminals.entries()) {
    if (packagePinName === undefined) continue
    const branch = branches.get(packagePinName)
    if (!branch || branch.capacitanceFarads === 0) continue
    const signalPin = pins.find((pin) => pin.port === port)
    const pulldownPorts = railReferences.get(port)?.pulldownPorts
    let reference = ground
    if (signalPin)
      reference = resolveCapacitanceGround([
        dieSpiceNodes.get(signalPin.references.pulldown),
      ])
    if (pulldownPorts)
      reference = resolveCapacitanceGround(
        [...pulldownPorts].map((id) => dieSpiceNodes.get(id)),
      )
    let prefix = "CPKG"
    if (coupled) prefix = "CPKGU"
    const halfCapacitanceFarads =
      branch.capacitanceFarads / PI_SECTION_SHUNT_COUNT
    elements.push(
      {
        card: `${prefix}${index}a ${branch.boardSpiceNode} ${reference} ${halfCapacitanceFarads}`,
        branches: [packagePinName],
      },
      {
        card: `${prefix}${index}b ${branch.seriesEndSpiceNode} ${reference} ${halfCapacitanceFarads}`,
        branches: [packagePinName],
      },
    )
  }
  if (!coupled) return elements
  const matrixBranches = coupled.activePins.map((pin) => {
    const branch = branches.get(pin)
    if (!branch)
      throw new IbisError(
        "invalid_package",
        `${pin}: missing package matrix branch`,
      )
    return branch
  })
  const matrixStamps = buildCoupledPackageStamps({
    matrices: coupled,
    terminals: matrixBranches.map((branch) => branch.boardSpiceNode),
    die: matrixBranches.map((branch) => branch.seriesEndSpiceNode),
    ground,
    ballCounts: coupled.activePins.map((pin) => ballCounts.get(pin) || 1),
  })
  return [
    ...elements,
    ...matrixStamps.map(({ card, pins: matrixPins }) => ({
      card,
      branches: matrixPins.map((index) => coupled.activePins[index]),
    })),
  ]
}

/**
 * Ball counts per package branch. Pins sharing one branch (a merged bus) must
 * agree; a pin without a count takes its branch's count.
 */
export function resolveBranchBallCounts({
  terminals,
  coupled,
  ballCounts,
}: {
  terminals: PackageTerminal[]
  coupled?: CoupledPackageModel
  ballCounts: Record<PackagePinName, number>
}): Map<PackagePinName, number> {
  const counts = new Map<PackagePinName, number>()
  for (const { packagePinName } of terminals) {
    if (packagePinName === undefined) continue
    const count = ballCounts[packagePinName]
    if (count === undefined) continue
    const key = packageBranchKey({ packagePinName, coupled })
    const previous = counts.get(key)
    if (previous !== undefined && previous !== count)
      throw new IbisError(
        "invalid_ball_count",
        `${packagePinName}: ball count ${count} differs from ${previous} on the shared package branch ${key}`,
      )
    counts.set(key, count)
  }
  return counts
}
