import type { ExtendedPackage } from "./package-conversion"
import { packageBranchKey } from "./package-network"
import type {
  IbisConversionMetadata,
  IbisPackageDieRails,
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
    const physicalPin = mappedPins.find((pin) => pin.port === port)?.physicalPin
    if (physicalPin === undefined) return railPin
    railPin.physicalPin = physicalPin
    railPin.ballCount = ballCounts[physicalPin] || 1
    if (!extendedPackage) return railPin
    return withPackageBranch({ railPin, physicalPin, extendedPackage })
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

/** Add the stamped package branch of a mapped rail pin. */
function withPackageBranch({
  railPin,
  physicalPin,
  extendedPackage,
}: {
  railPin: IbisPackageRailPin
  physicalPin: string
  extendedPackage: ExtendedPackage
}): IbisPackageRailPin {
  const { network, coupled, elements } = extendedPackage
  const branchPin = packageBranchKey({ packagePinName: physicalPin, coupled })
  const branch = network.branches.get(branchPin)
  if (!branch) return railPin
  const packageElements = elements
    .filter((stamp) => stamp.branches.includes(branchPin))
    .map(({ card }) => card.slice(0, card.indexOf(" ")))
  const described: IbisPackageRailPin = {
    ...railPin,
    branchPin,
    boardNode: branch.boardSpiceNode,
    ballCount: extendedPackage.ballCounts.get(branchPin) || 1,
    packageElements,
  }
  const dieBiasSource = packageElements.find((name) =>
    name.startsWith("VDIE"),
  )
  if (dieBiasSource !== undefined) described.dieBiasSource = dieBiasSource
  return described
}
