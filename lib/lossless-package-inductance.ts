import type { Matrix, PackageModel } from "./package-model"

/** Fold a parallel uncoupled inductor (or an ideal short at zero henries) into one matrix pin. */
function withParallelUncoupledInductor({
  L,
  pin,
  inductanceHenries,
}: {
  L: Matrix
  pin: number
  inductanceHenries: number
}): Matrix {
  const loopInductance = L[pin][pin] + inductanceHenries
  const remainingFraction = inductanceHenries / loopInductance
  return L.map((row, i) =>
    row.map((entry, j) => {
      if (i === pin || j === pin) return entry * remainingFraction
      return entry - (L[i][pin] / loopInductance) * L[pin][j]
    }),
  )
}

/** Replace two matrix inductors across the same terminals with one carrying their total current. */
function withParallelCoupledInductors({
  L,
  kept,
  removed,
}: {
  L: Matrix
  kept: number
  removed: number
}): Matrix {
  // Write I_kept = I_total - I_removed and eliminate the circulating current
  // using V_removed - V_kept = 0. This is a Schur complement of that loop mode.
  const loopColumn = L.map((row) => row[removed] - row[kept])
  const loopInductance = loopColumn[removed] - loopColumn[kept]
  const keptCurrentFraction = loopColumn[removed] / loopInductance
  const removedCurrentFraction = -loopColumn[kept] / loopInductance
  return L.map((row, i) =>
    row.map((entry, j) => {
      if (i === removed || j === removed) return 0
      // Use the weighted series terms at the retained pin to avoid subtracting
      // nearly equal entries when a large ball count makes one branch much smaller.
      if (i === kept && j === kept)
        return (
          (entry / loopInductance) * L[removed][removed] -
          (L[kept][removed] / loopInductance) * L[removed][kept]
        )
      if (i === kept)
        return (
          entry * keptCurrentFraction + L[removed][j] * removedCurrentFraction
        )
      if (j === kept)
        return (
          entry * keptCurrentFraction + L[i][removed] * removedCurrentFraction
        )
      return entry - (loopColumn[i] / loopInductance) * loopColumn[j]
    }),
  )
}

/** Combine the extra lossless balls of each matrix pin before emitting series elements. */
export function reduceLosslessMatrixBalls({
  matrices,
  ballCounts,
}: {
  matrices: Pick<PackageModel, "R" | "L">
  ballCounts: number[]
}): Matrix {
  let L = matrices.L
  for (const [pin, count] of ballCounts.entries()) {
    if (!(count > 1) || matrices.R[pin][pin] !== 0 || L[pin][pin] === 0)
      continue
    L = withParallelUncoupledInductor({
      L,
      pin,
      inductanceHenries: matrices.L[pin][pin] / (count - 1),
    })
  }
  return L
}

/** A physical lossless branch, with a negative matrix index for a scalar pin. */
export interface LosslessPackagePath {
  index: number
  port: string
  branchPin: PackageModel["pins"][number]
  matrixIndex: number
  inductanceHenries: number
}

type BranchPin = LosslessPackagePath["branchPin"]
type BranchIndex = LosslessPackagePath["index"]
type Port = LosslessPackagePath["port"]

/** Inductances to stamp and pins sharing each remaining equivalent inductor. */
interface PhysicalInductance {
  matrixInductance: Matrix
  scalarInductances: Map<BranchIndex, number>
  sharedInductors: Map<BranchPin, BranchPin[]>
}

/** Merge lossless paths sharing both their board port and die rail. */
export function reduceParallelLosslessPaths({
  L,
  paths,
}: {
  L: Matrix
  paths: LosslessPackagePath[]
}): PhysicalInductance {
  const losslessByPort = new Map<Port, LosslessPackagePath[]>()
  for (const entry of paths) {
    const parallels = losslessByPort.get(entry.port) || []
    parallels.push(entry)
    losslessByPort.set(entry.port, parallels)
  }

  let matrixInductance = L
  const scalarInductances = new Map<BranchIndex, number>()
  const sharedInductors = new Map<BranchPin, BranchPin[]>()
  for (const parallels of losslessByPort.values()) {
    if (parallels.length < 2) continue
    const direct = parallels.find(
      ({ inductanceHenries }) => inductanceHenries === 0,
    )
    const kept =
      direct ||
      parallels.find(({ matrixIndex }) => matrixIndex >= 0) ||
      parallels[0]
    let scalarHenries = kept.inductanceHenries
    for (const entry of parallels) {
      const { matrixIndex, inductanceHenries, index } = entry
      if (entry === kept || inductanceHenries === 0) continue
      if (matrixIndex >= 0) {
        if (direct)
          matrixInductance = withParallelUncoupledInductor({
            L: matrixInductance,
            pin: matrixIndex,
            inductanceHenries: 0,
          })
        else
          matrixInductance = withParallelCoupledInductors({
            L: matrixInductance,
            kept: kept.matrixIndex,
            removed: matrixIndex,
          })
        continue
      }
      scalarInductances.set(index, 0)
      if (direct) continue
      if (kept.matrixIndex >= 0)
        matrixInductance = withParallelUncoupledInductor({
          L: matrixInductance,
          pin: kept.matrixIndex,
          inductanceHenries,
        })
      else scalarHenries /= 1 + scalarHenries / inductanceHenries
    }
    if (direct) continue
    if (kept.matrixIndex < 0) scalarInductances.set(kept.index, scalarHenries)
    sharedInductors.set(
      kept.branchPin,
      parallels.map(({ branchPin }) => branchPin),
    )
  }
  return { matrixInductance, scalarInductances, sharedInductors }
}
