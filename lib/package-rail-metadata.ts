import type { ExtendedPackage } from "./package-conversion"
import type {
  IbisConversionMetadata,
  IbisPackageDieRails,
  IbisPackageRailBranch,
  IbisPackageRailPin,
  IbisPackageRails,
  IbisRailRole,
  ResolvedIbisReferencePorts,
} from "./types"

/** Rail roles in the order buffers declare them. */
const RAIL_ROLES: IbisRailRole[] = [
  "pullup",
  "pulldown",
  "powerClamp",
  "groundClamp",
  "external",
]

/** Describe every rail port, its package branch and each buffer's die rail nodes. */
export function describePackageRails({
  rails,
  pins,
  mappedPins,
  extendedPackage,
  dieRails,
  ballCounts,
}: {
  /** Sorted rail ports; rail k is subcircuit terminal REF<k>. */
  rails: string[]
  pins: IbisConversionMetadata["pins"]
  mappedPins: IbisConversionMetadata["packageData"]["mappedPins"]
  extendedPackage?: ExtendedPackage
  dieRails: IbisPackageDieRails
  ballCounts: Record<string, number>
}): IbisPackageRails {
  const dieNode = (port: string) =>
    extendedPackage?.dieNodes.get(port) || `REF${rails.indexOf(port)}`
  const railPins = rails.map((port, index) => {
    const subcircuitPort = `REF${index}`
    const railPin: IbisPackageRailPin = {
      port,
      subcircuitPort,
      roles: RAIL_ROLES.filter((role) =>
        pins.some((pin) => pin.references[role] === port),
      ),
      buffers: pins.flatMap((pin, i) => {
        if (!Object.values(pin.references).includes(port)) return []
        return [`XBUF${i}`]
      }),
      boardNode: subcircuitPort,
      dieNode: dieNode(port),
      ballCount: 1,
      packageElements: [],
    }
    const portPins = mappedPins.filter((pin) => pin.port === port)
    const [first] = portPins
    if (first === undefined) return railPin
    railPin.physicalPin = first.physicalPin
    railPin.ballCount = ballCounts[first.physicalPin] || 1
    if (!extendedPackage) return railPin
    const physicalBranches = portPins.flatMap(({ physicalPin }) => {
      const branch = describePhysicalBranch({ physicalPin, extendedPackage })
      if (!branch) return []
      return [branch]
    })
    const [primary] = physicalBranches
    if (!primary) return railPin
    Object.assign(railPin, primary)
    const dieBiasSource = primary.packageElements.find((name) =>
      name.startsWith("VDIE"),
    )
    if (dieBiasSource !== undefined) railPin.dieBiasSource = dieBiasSource
    if (physicalBranches.length > 1) railPin.physicalBranches = physicalBranches
    return railPin
  })
  return {
    dieRails,
    railPins,
    buffers: pins.map((pin, i) => {
      const nodes: ResolvedIbisReferencePorts = {
        pullup: dieNode(pin.references.pullup),
        pulldown: dieNode(pin.references.pulldown),
        powerClamp: dieNode(pin.references.powerClamp),
        groundClamp: dieNode(pin.references.groundClamp),
      }
      if (pin.references.external !== undefined)
        nodes.external = dieNode(pin.references.external)
      return {
        instance: `XBUF${i}`,
        port: pin.port,
        physicalPin: pin.physicalPin,
        nodes,
      }
    }),
  }
}

/** Describe the stamped package branch for one mapped physical pin. */
function describePhysicalBranch({
  physicalPin,
  extendedPackage,
}: {
  physicalPin: string
  extendedPackage: ExtendedPackage
}): IbisPackageRailBranch | undefined {
  const { network, elements } = extendedPackage
  const branchPin = network.branchPins.get(physicalPin)
  if (branchPin === undefined) return undefined
  const branch = network.branches.get(branchPin)!
  const packageElements = elements
    .filter((stamp) => stamp.branches.includes(branchPin))
    .map(({ card }) => card.slice(0, card.indexOf(" ")))
  return {
    physicalPin,
    branchPin,
    boardNode: branch.boardSpiceNode,
    ballCount: branch.ballCount,
    packageElements,
  }
}
