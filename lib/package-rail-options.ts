import { IbisError } from "./parse-ibis"
import type {
  IbisConversionMetadata,
  IbisModelDefinition,
  IbisPackageDieRails,
} from "./types"

/** Validated die rail connection and ball counts, and whether they change the output. */
export interface PackageRailOptions {
  dieRails: IbisPackageDieRails
  ballCounts: Record<string, number>
  /** True when the options leave the output byte-identical to a definition without them. */
  isDefault: boolean
  identity: { dieRails: IbisPackageDieRails; ballCounts: Array<[string, number]> }
}

/**
 * Check packageDieRails and packageBallCounts. A ball count must be a positive
 * integer on a mapped rail pin.
 */
export function resolvePackageRailOptions({
  definition,
  packageData,
}: {
  definition: IbisModelDefinition
  packageData: IbisConversionMetadata["packageData"]
}): PackageRailOptions {
  const dieRails = definition.packageDieRails || "ideal-bias"
  if (dieRails !== "ideal-bias" && dieRails !== "package")
    throw new IbisError(
      "invalid_die_rails",
      `packageDieRails must be "ideal-bias" or "package", not ${String(dieRails)}`,
    )
  const ballCounts = definition.packageBallCounts || {}
  const entries = Object.entries(ballCounts).sort(([a], [b]) =>
    a.localeCompare(b),
  )
  for (const [physicalPin, count] of entries) {
    if (!Number.isSafeInteger(count) || count < 1)
      throw new IbisError(
        "invalid_ball_count",
        `${physicalPin}: ball count must be a positive integer, not ${count}`,
      )
    const mapped = packageData.mappedPins.find(
      (pin) => pin.physicalPin === physicalPin,
    )
    if (mapped?.role !== "reference")
      throw new IbisError(
        "invalid_ball_count",
        `${physicalPin}: ball counts apply to mapped power, ground or reference rail pins`,
      )
  }
  const isDefault = dieRails === "ideal-bias" && entries.length === 0
  return {
    dieRails,
    ballCounts,
    isDefault,
    identity: { dieRails, ballCounts: entries },
  }
}
