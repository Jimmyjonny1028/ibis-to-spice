import type { IbisComponent, IbisDocument } from "./types"
import { IbisError } from "./parse-ibis"
import {
  type ReducedPackageMatrices,
  reducePackageMatrices,
  sumReferenceCapacitance,
} from "./reduce-package-matrices"

/** A lumped pi section splits shunt capacitance between its two ends. */
export const PI_SECTION_SHUNT_COUNT = 2

/** [Pin Mapping] roles shared by POWER or GND pins. */
type PackageRailRole = "pullup" | "powerClamp" | "pulldown" | "groundClamp"

/** Find the bus labels that apply to this package pin's POWER or GND model. */
function packagePinBuses({
  component,
  packagePinName,
}: {
  component: IbisComponent
  packagePinName: string
}): string[] {
  const pin = component.pins[packagePinName]
  const mapping = component.pinMapping[packagePinName]
  if (!pin || !mapping) return []
  const pinModelName = pin.model.toLowerCase()
  let roles: PackageRailRole[] = []
  if (pinModelName === "power") roles = ["pullup", "powerClamp"]
  if (pinModelName === "gnd") roles = ["pulldown", "groundClamp"]
  return roles.flatMap((role) => {
    const bus = mapping[role]
    if (bus === undefined) return []
    return [bus]
  })
}

/** Merged pins must share both the [Pin] model role and a [Pin Mapping] bus. */
function sharePackageBus({
  component,
  packagePinName,
  matrixPinName,
}: {
  component: IbisComponent
  packagePinName: string
  matrixPinName: string
}): boolean {
  const packagePinModel = component.pins[packagePinName]?.model.toLowerCase()
  if (packagePinModel !== component.pins[matrixPinName]?.model.toLowerCase())
    return false
  const buses = packagePinBuses({ component, packagePinName })
  return packagePinBuses({ component, packagePinName: matrixPinName }).some(
    (bus) => buses.includes(bus),
  )
}

/** Selected package matrices and aliases for physical pins sharing a package bus. */
export interface CoupledPackageModel extends ReducedPackageMatrices {
  mergedPins: Record<string, string>
}

/** Format the source evidence for an IBIS capacitance sign conversion. */
export function formatCapacitanceSignWarnings({
  selected,
  file,
  sourceSha256,
}: {
  selected: ReducedPackageMatrices | undefined
  file: string
  sourceSha256: string
}): string[] {
  const correction = selected?.capacitanceSignCorrection
  if (!correction) return []
  const model = `package model ${correction.packageModel}`
  const entries = `negated ${correction.negatedEntries} off-diagonal capacitance entries`
  const reason =
    "(uniform positive magnitudes, diagonally dominant rows) before Maxwell sign/passivity validation"
  const warning = `${file} SHA-256 ${sourceSha256}: ${model}: ${entries} ${reason}`
  return [warning]
}

/** IBIS [Pin Numbers]: unlisted pins use scalar data unless their rail bus is merged. */
export function resolveCoupledPackage({
  document,
  component,
  pins,
}: {
  document: IbisDocument
  component: IbisComponent
  pins: ReducedPackageMatrices["activePins"]
}): CoupledPackageModel | undefined {
  if (component.coupledPackage === undefined) return undefined
  const model = document.getPackageModel(component.coupledPackage)
  const mergedPins: Record<string, string> = {}
  for (const [packagePinName, matrixPinName] of Object.entries(
    model.mergedPins || {},
  )) {
    if (!sharePackageBus({ component, packagePinName, matrixPinName }))
      throw new IbisError(
        "invalid_package",
        `${model.name}: merged pins ${packagePinName} and ${matrixPinName} must share a [Pin Mapping] bus`,
      )
  }
  for (const packagePinName of pins) {
    if (!component.pins[packagePinName])
      throw new IbisError(
        "invalid_package",
        `${model.name}: physical pin ${packagePinName} missing from [Pin]`,
      )
    if (model.pins.includes(packagePinName)) continue
    const matrixPinName =
      model.mergedPins?.[packagePinName] ||
      model.pins.find((candidate) =>
        sharePackageBus({
          component,
          packagePinName,
          matrixPinName: candidate,
        }),
      )
    if (matrixPinName) mergedPins[packagePinName] = matrixPinName
  }
  const activePins = [
    ...new Set(
      pins
        .map((pin) => mergedPins[pin] || pin)
        .filter((pin) => model.pins.includes(pin)),
    ),
  ]
  return { ...reducePackageMatrices({ model, pins: activePins }), mergedPins }
}

/** Report exact [Pin] self-term differences without substituting scalar package values. */
export function comparePinPackageTerms({
  component,
  selected,
}: {
  component: IbisComponent
  selected: ReducedPackageMatrices
}): string[] {
  const { R, L, C } = selected.selfTerms
  const terms = [
    ["resistance", R],
    ["inductance", L],
    ["capacitance", C],
  ] as const
  const differences: string[] = []
  for (const [i, pin] of selected.activePins.entries()) {
    for (const [field, diagonalEntries] of terms) {
      const scalar = component.pins[pin]?.[field]
      const matrixEntry = diagonalEntries[i]
      if (scalar === undefined || scalar === matrixEntry) continue
      const detail = `[Package Model] self term ${matrixEntry} (matrix takes precedence before unused-pin reduction)`
      differences.push(`${pin}: [Pin] ${field} ${scalar}; ${detail}`)
    }
  }
  return differences
}

/** One SPICE card of a coupled package and the matrix pin indexes it belongs to. */
export interface CoupledPackageStamp {
  card: string
  pins: number[]
}

/**
 * Board-to-die currents define the signs of R and mutual L. Self resistors plus
 * CCVS terms realize the entire R matrix; signed K realizes L. Maxwell C is split
 * equally at board/die ends as one lumped pi section, relative to ideal die ground.
 * `ballCounts[i]` is the number of identical balls matrix pin i stands for.
 */
export function buildCoupledPackageSpiceElements(
  args: CoupledPackageStampInput,
): string[] {
  return buildCoupledPackageStamps(args).map((stamp) => stamp.card)
}

/** Matrices, board and die nodes, shunt reference and ball counts of a coupled package. */
export interface CoupledPackageStampInput {
  matrices: Pick<ReducedPackageMatrices, "R" | "L" | "C">
  terminals: string[]
  die: string[]
  ground: string
  ballCounts?: number[]
}

/** Coupled package cards tagged with the matrix pins they belong to. */
export function buildCoupledPackageStamps({
  matrices,
  terminals,
  die,
  ground,
  ballCounts = [],
}: CoupledPackageStampInput): CoupledPackageStamp[] {
  const stamps: CoupledPackageStamp[] = []
  for (let i = 0; i < terminals.length; i++) {
    const own = (card: string) => stamps.push({ card, pins: [i] })
    let node = `PKGS${i}`
    const hasSeriesImpedance = matrices.R[i][i] > 0 || matrices.L[i][i] > 0
    if (hasSeriesImpedance) own(`VPKGS${i} ${terminals[i]} ${node} 0`)
    else if (terminals[i] !== die[i])
      own(`VPKGS${i} ${terminals[i]} ${die[i]} 0`)
    if (matrices.R[i][i] > 0) {
      own(`RPKG${i} ${node} PKGR${i} ${matrices.R[i][i]}`)
      node = `PKGR${i}`
    }
    for (let j = 0; j < terminals.length; j++) {
      if (i === j || matrices.R[i][j] === 0) continue
      const next = `PKGR${i}_${j}`
      stamps.push({
        card: `HPKG${i}_${j} ${node} ${next} VPKGS${j} ${matrices.R[i][j]}`,
        pins: [i, j],
      })
      node = next
    }
    if (matrices.L[i][i] > 0)
      own(`LPKG${i} ${node} ${die[i]} ${matrices.L[i][i]}`)
    else if (hasSeriesImpedance) own(`VPKGL${i} ${node} ${die[i]} 0`)
    const shuntCapacitanceFarads = sumReferenceCapacitance(matrices.C[i])
    if (shuntCapacitanceFarads > 0) {
      const halfShuntCapacitanceFarads =
        shuntCapacitanceFarads / PI_SECTION_SHUNT_COUNT
      own(`CPKG${i}a ${terminals[i]} ${ground} ${halfShuntCapacitanceFarads}`)
      own(`CPKG${i}b ${die[i]} ${ground} ${halfShuntCapacitanceFarads}`)
    }
    for (const card of parallelBallCards({
      index: i,
      matrices,
      terminal: terminals[i],
      die: die[i],
      ground,
      ballCount: ballCounts[i] || 1,
    }))
      own(card)
    for (let j = i + 1; j < terminals.length; j++) {
      if (matrices.L[i][j] !== 0) {
        const coupling =
          matrices.L[i][j] / Math.sqrt(matrices.L[i][i] * matrices.L[j][j])
        stamps.push({
          card: `KPKG${i}_${j} LPKG${i} LPKG${j} ${coupling}`,
          pins: [i, j],
        })
      }
      const halfMutualCapacitanceFarads =
        -matrices.C[i][j] / PI_SECTION_SHUNT_COUNT
      if (!(halfMutualCapacitanceFarads > 0)) continue
      stamps.push(
        {
          card: `CPKG${i}_${j}a ${terminals[i]} ${terminals[j]} ${halfMutualCapacitanceFarads}`,
          pins: [i, j],
        },
        {
          card: `CPKG${i}_${j}b ${die[i]} ${die[j]} ${halfMutualCapacitanceFarads}`,
          pins: [i, j],
        },
      )
    }
  }
  return stamps
}

/**
 * N identical balls for matrix pin a. The matrix describes one ball and its
 * neighbours; the other N - 1 balls sit beside their own neighbours, which the
 * matrix does not list. So only the described ball keeps the mutual R, L and C
 * terms. The N - 1 uncoupled copies (self R, L and reference shunt C) are in
 * parallel with each other and reduce exactly to one sibling branch:
 * R/(N-1), L/(N-1) and (N-1) times the shunt C.
 *
 * With Z = R_aa + sL_aa and z_aj = R_aj + sL_aj, the N balls together give
 *   V_a = (Z/N) I_a + sum_j (z_aj/N) I_j
 *   V_j = (z_ja/N) I_a + sum_k (z_jk - (1 - 1/N) z_ja z_ak / Z) I_k
 * The self impedance and every mutual term are divided by N, and each
 * neighbour's own terms lose (1 - 1/N) z_ja z_ak / Z. That last term is not a
 * constant R + sL unless the pin is lossless, which is why the sibling branch is
 * stamped instead of a rewritten matrix. When Z is zero, the original path
 * already shorts the terminals. The copies add shunt capacitance only.
 */
function parallelBallCards({
  index,
  matrices,
  terminal,
  die,
  ground,
  ballCount,
}: {
  index: number
  matrices: Pick<ReducedPackageMatrices, "R" | "L" | "C">
  terminal: string
  die: string
  ground: string
  ballCount: number
}): string[] {
  const siblings = ballCount - 1
  if (siblings === 0) return []
  const resistanceOhms = matrices.R[index][index] / siblings
  const inductanceHenries = matrices.L[index][index] / siblings
  const cards: string[] = []
  let node = terminal
  if (resistanceOhms > 0) {
    let next = die
    if (inductanceHenries > 0) next = `PKGB${index}`
    cards.push(`RPKGB${index} ${node} ${next} ${resistanceOhms}`)
    node = next
  }
  if (inductanceHenries > 0)
    cards.push(`LPKGB${index} ${node} ${die} ${inductanceHenries}`)
  const halfShuntCapacitanceFarads =
    (sumReferenceCapacitance(matrices.C[index]) * siblings) /
    PI_SECTION_SHUNT_COUNT
  if (halfShuntCapacitanceFarads > 0)
    cards.push(
      `CPKGB${index}a ${terminal} ${ground} ${halfShuntCapacitanceFarads}`,
      `CPKGB${index}b ${die} ${ground} ${halfShuntCapacitanceFarads}`,
    )
  return cards
}
