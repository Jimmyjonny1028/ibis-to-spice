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
import type { Matrix } from "./package-model"
import {
  reduceLosslessMatrixBalls,
  reduceParallelLosslessPaths,
  type LosslessPackagePath,
} from "./lossless-package-inductance"
import { sumReferenceCapacitance } from "./reduce-package-matrices"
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
  branchPins: Map<PackagePinName, PackagePinName>
  dieSpiceNodes: Map<string, string>
  elements: PackageStamp[]
  matrixInductance?: Matrix
  sharedInductors?: Map<PackagePinName, PackagePinName[]>
}

/** The pin itself or the matrix pin representing its merged bus. */
function packageBranchKey({
  packagePinName,
  coupled,
}: {
  packagePinName: PackagePinName
  coupled?: CoupledPackageModel
}): PackagePinName {
  return coupled?.mergedPins[packagePinName] || packagePinName
}

/** Resolve wrapper terminals independently of physical package pins. */
export function resolvePackageTerminals({
  mapping,
  mappedPins,
  usePhysicalRails,
}: {
  mapping: Record<string, string>
  mappedPins: IbisConversionMetadata["packageData"]["mappedPins"]
  usePhysicalRails: boolean
}): PackageTerminal[] {
  return Object.entries(mapping).flatMap(([boardSpiceNode, port]) => {
    const pins = mappedPins.filter((pin) => pin.port === port)
    if (pins.length === 0) return [{ boardSpiceNode, port }]
    if (!usePhysicalRails) pins.length = 1
    return pins.map((terms) => ({
      boardSpiceNode,
      port,
      packagePinName: terms.physicalPin,
      terms,
    }))
  })
}

/** Preserve the default network and its original branch order. */
export function buildDefaultPackageNetwork({
  terminals,
  coupled,
  component,
  references,
}: {
  terminals: PackageTerminal[]
  coupled?: CoupledPackageModel
  component: IbisComponent
  references: ReturnType<typeof resolveRailReferences>
}): PackageNetwork {
  const branches = new Map<PackagePinName, PackageBranch>()
  const branchPins = new Map<PackagePinName, PackagePinName>()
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
    branchPins.set(packagePinName, matrixPinName)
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
    const branch = buildPackageBranch({
      terminal: canonicalTerminal?.boardSpiceNode || boardSpiceNode,
      packagePinName: canonicalTerminal?.packagePinName || packagePinName,
      index,
      matrixPinName,
      terms: canonicalTerminal?.terms || terminal.terms,
      coupled,
      railVoltageVolts,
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
  return { branches, branchPins, dieSpiceNodes, elements }
}

/** One physical branch before its die endpoint is joined to the other pins on its rail. */
interface PhysicalBranch extends LosslessPackagePath {
  matrixPin: PackagePinName
  branch: PackageBranch
}

/** Stamp every mapped pin, with one coupled branch per matrix pin and uncoupled copies for its aliases. */
export function buildPhysicalPackageNetwork({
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
  ballCounts: Record<PackagePinName, number>
}): PackageNetwork {
  const representatives = new Map<PackagePinName, PackagePinName>()
  for (const { packagePinName } of terminals) {
    if (packagePinName === undefined) continue
    const key = packageBranchKey({ packagePinName, coupled })
    if (!representatives.has(key) || packagePinName === key)
      representatives.set(key, packagePinName)
  }
  const branches = new Map<PackagePinName, PackageBranch>()
  const branchPins = new Map<PackagePinName, PackagePinName>()
  const dieSpiceNodes = new Map<string, string>()
  const physicalBranches: PhysicalBranch[] = []
  for (const [index, terminal] of terminals.entries()) {
    const { packagePinName, port, boardSpiceNode } = terminal
    if (packagePinName === undefined) {
      dieSpiceNodes.set(port, boardSpiceNode)
      continue
    }
    const matrixPin = packageBranchKey({ packagePinName, coupled })
    let branchPin = matrixPin
    let terms = terminal.terms
    if (representatives.get(matrixPin) !== packagePinName && coupled && terms) {
      const row = coupled.activePins.indexOf(matrixPin)
      branchPin = packagePinName
      terms = {
        ...terms,
        resistanceOhms: coupled.R[row][row],
        inductanceHenries: coupled.L[row][row],
        capacitanceFarads: sumReferenceCapacitance(coupled.C[row]),
      }
    }
    const branch = buildPackageBranch({
      terminal: boardSpiceNode,
      packagePinName,
      matrixPinName: branchPin,
      index,
      terms,
      coupled,
      ballCount: ballCounts[packagePinName],
    })
    branches.set(branchPin, branch)
    branchPins.set(packagePinName, branchPin)
    physicalBranches.push({
      index,
      port,
      branchPin,
      matrixPin,
      matrixIndex: coupled?.activePins.indexOf(branchPin) ?? -1,
      inductanceHenries: branch.inductanceHenries,
      branch,
    })
  }
  let L: Matrix = []
  if (coupled)
    L = reduceLosslessMatrixBalls({
      matrices: coupled,
      ballCounts: coupled.activePins.map((pin) => branches.get(pin)!.ballCount),
    })
  const { matrixInductance, scalarInductances, sharedInductors } =
    reduceParallelLosslessPaths({
      L,
      paths: physicalBranches.filter(
        ({ branch }) => branch.resistanceOhms === 0,
      ),
    })
  const elements: PackageStamp[] = []
  for (const group of groupDieBranches(physicalBranches)) {
    const { node, biasSource } = resolvePhysicalDieNode({
      group,
      component,
      references,
      dieRails,
    })
    if (biasSource) elements.push(biasSource)
    const joined = new Set([node])
    for (const { index, port, branchPin, branch } of group) {
      dieSpiceNodes.set(port, node)
      for (const card of physicalSeriesCards({
        branch,
        inductanceHenries: scalarInductances.get(index),
      }))
        elements.push({
          card,
          branches: sharedInductors.get(branchPin) || [branchPin],
        })
      if (joined.has(branch.seriesEndSpiceNode)) continue
      joined.add(branch.seriesEndSpiceNode)
      elements.push({
        card: `VPKG${index} ${branch.seriesEndSpiceNode} ${node} 0`,
        branches: [branchPin],
      })
    }
  }
  return {
    branches,
    branchPins,
    dieSpiceNodes,
    elements,
    matrixInductance,
    sharedInductors,
  }
}

/** Keep each pin's die endpoint for its shunt even when its series inductor is folded away. */
function physicalSeriesCards({
  branch,
  inductanceHenries,
}: {
  branch: PackageBranch
  inductanceHenries?: number
}): string[] {
  if (inductanceHenries === undefined) return branch.elements
  const { scalarInductorName, boardSpiceNode, seriesEndSpiceNode } = branch
  if (inductanceHenries === 0) return []
  return [
    `${scalarInductorName} ${boardSpiceNode} ${seriesEndSpiceNode} ${inductanceHenries}`,
  ]
}

/** Group branches that touch the same reference port or the same merged matrix bus. */
function groupDieBranches(branches: PhysicalBranch[]): Set<PhysicalBranch>[] {
  const byPort = new Map<string, Set<PhysicalBranch>>()
  const byMatrixPin = new Map<string, Set<PhysicalBranch>>()
  for (const entry of branches) {
    const portGroup = byPort.get(entry.port)
    const matrixGroup = byMatrixPin.get(entry.matrixPin)
    const group = portGroup || matrixGroup || new Set<PhysicalBranch>()
    group.add(entry)
    byPort.set(entry.port, group)
    byMatrixPin.set(entry.matrixPin, group)
    if (!matrixGroup || matrixGroup === group) continue
    for (const member of matrixGroup) {
      group.add(member)
      byPort.set(member.port, group)
      byMatrixPin.set(member.matrixPin, group)
    }
  }
  return [...new Set(byPort.values())]
}

/** Shared die node and optional nominal bias for a group of parallel package branches. */
interface PhysicalDieNode {
  node: string
  biasSource?: PackageStamp
}

/** Use an existing series endpoint or, if every branch has DC resistance, one ideal bias source. */
function resolvePhysicalDieNode({
  group,
  component,
  references,
  dieRails,
}: {
  group: Set<PhysicalBranch>
  component: IbisComponent
  references: ReturnType<typeof resolveRailReferences>
  dieRails: IbisPackageDieRails
}): PhysicalDieNode {
  const [first] = group
  let direct: string | undefined
  let hasDcPath = false
  let voltage: number | undefined
  for (const { port, branch } of group) {
    if (branch.seriesEndSpiceNode === branch.boardSpiceNode)
      direct = branch.seriesEndSpiceNode
    if (branch.resistanceOhms === 0) hasDcPath = true
    const next = references.get(port)?.voltageVolts
    if (next === undefined) continue
    if (
      voltage !== undefined &&
      Math.abs(voltage - next) > DIE_VOLTAGE_TOLERANCE_VOLTS
    )
      throw new IbisError(
        "invalid_package",
        `${component.name}: incompatible die voltages on shared package rail ${first.branchPin}`,
      )
    voltage = next
  }
  if (dieRails === "package" || hasDcPath || voltage === undefined)
    return { node: direct || first.branch.seriesEndSpiceNode }
  const node = `DIE${first.index}`
  return {
    node,
    biasSource: {
      card: `VDIE${first.index} ${node} 0 ${voltage}`,
      branches: [...group].map(({ branchPin }) => branchPin),
    },
  }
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
  usePhysicalRails,
}: {
  terminals: PackageTerminal[]
  network: PackageNetwork
  pins: IbisConversionMetadata["pins"]
  coupled?: CoupledPackageModel
  railReferences: ReturnType<typeof resolveRailReferences>
  usePhysicalRails: boolean
}): PackageStamp[] {
  const { dieSpiceNodes, branches, branchPins } = network
  const ground = resolveCapacitanceGround(
    pins.map((pin) => dieSpiceNodes.get(pin.references.pulldown)),
  )
  const elements: PackageStamp[] = []
  for (const [index, { packagePinName, port }] of terminals.entries()) {
    if (packagePinName === undefined) continue
    let branchPin = packagePinName
    if (usePhysicalRails) branchPin = branchPins.get(packagePinName)!
    const branch = branches.get(branchPin)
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
    // On a ground branch the die end is the reference for the board shunt.
    // Refer the other half to that pin's board end to keep the rail floating.
    let dieReference = reference
    if (usePhysicalRails && dieSpiceNodes.get(port) === reference)
      dieReference = branch.boardSpiceNode
    if (!usePhysicalRails || branch.boardSpiceNode !== reference)
      elements.push({
        card: `${prefix}${index}a ${branch.boardSpiceNode} ${reference} ${halfCapacitanceFarads}`,
        branches: [branchPin],
      })
    if (!usePhysicalRails || branch.seriesEndSpiceNode !== dieReference)
      elements.push({
        card: `${prefix}${index}b ${branch.seriesEndSpiceNode} ${dieReference} ${halfCapacitanceFarads}`,
        branches: [branchPin],
      })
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
    ballCounts: matrixBranches.map((branch) => branch.ballCount),
    L: network.matrixInductance,
  })
  return [
    ...elements,
    ...matrixStamps.map(({ card, pins: matrixPins }) => ({
      card,
      branches: matrixPins.flatMap((index) => {
        const pin = coupled.activePins[index]
        if (card.startsWith("LPKG") || card.startsWith("KPKG"))
          return network.sharedInductors?.get(pin) || [pin]
        return [pin]
      }),
    })),
  ]
}
