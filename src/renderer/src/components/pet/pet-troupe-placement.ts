import { PET_PERCH_ACTION_GAP_MS, pickInRange } from './pet-perch-walk'
import {
  PET_TROUPE_GAP_PX,
  bounds,
  footLeft,
  footRight,
  petTroupeHasRoom,
  type PetTroupeEdge,
  type PetTroupeMember,
  type PetTroupeSpec
} from './pet-troupe'

/** A pet just placed: standing, with its walk, clocks and first random action still ahead. */
function freshState(
  spec: PetTroupeSpec,
  random: () => number
): Omit<PetTroupeMember, keyof PetTroupeSpec | 'x' | 'facing'> {
  return {
    pause: spec.gait ? 'rest' : null,
    pauseLeftMs: spec.gait ? random() * 1500 : 0,
    leg: null,
    cycleEndsAtMs: null,
    strideMs: 0,
    ageMs: 0,
    calmMs: 0,
    nextActionAtMs: pickInRange(PET_PERCH_ACTION_GAP_MS, random),
    restLeftMs: 0
  }
}

/** The left of each pet's drawn box when the pets stand in order with equal gaps between their footprints and the
 *  edge's ends. */
function evenSlots(pets: readonly PetTroupeSpec[], edge: PetTroupeEdge): number[] {
  const used = pets.reduce((sum, s) => sum + s.width + 2 * s.reach, 0)
  const gap = Math.max(0, (edge.width - used) / (pets.length + 1))
  let cursor = edge.left + gap
  return pets.map((spec) => {
    const x = cursor + spec.reach
    cursor += spec.width + 2 * spec.reach + gap
    return x
  })
}

/** Pins every still pet to its even slot among all the pets, off what floats over the edge and apart from the other
 *  still pets, as a fixed member that walking pets keep clear of. Returns `pets` in order, and them unchanged when
 *  none lies still. */
export function pinStillPets(
  pets: readonly PetTroupeSpec[],
  obstacles: readonly PetTroupeSpec[],
  edge: PetTroupeEdge,
  random: () => number
): PetTroupeSpec[] {
  const still = pets.filter((spec) => spec.still)
  if (still.length === 0) {
    return [...pets]
  }
  const slots = evenSlots(pets, edge)
  const slotted = pets.flatMap((spec, index): PetTroupeMember[] =>
    spec.still ? [{ ...spec, ...freshState(spec, random), x: slots[index], facing: 'right' }] : []
  )
  const fixed = obstacles.map((spec): PetTroupeMember => ({
    ...spec,
    ...freshState(spec, random),
    x: spec.fixedX ?? 0,
    facing: 'right'
  }))
  const pinned = new Map(
    separatePetTroupe([...slotted, ...fixed], edge, still).map((m) => [m.key, m.x])
  )
  return pets.map((spec) => (spec.still ? { ...spec, fixedX: pinned.get(spec.key) } : spec))
}

/** Places the pets on the edge: pets already there keep their spot (pulled inside the edge and apart), and a new
 *  pet takes the middle of the widest free stretch, facing a random way after a random short rest so the troupe
 *  does not set off in step. With no room to walk, everyone stands evenly spread. */
export function placePetTroupe(
  previous: ReadonlyMap<string, PetTroupeMember>,
  specs: readonly PetTroupeSpec[],
  edge: PetTroupeEdge,
  random: () => number
): PetTroupeMember[] {
  if (!petTroupeHasRoom(specs, edge)) {
    const pets = specs.filter((spec) => spec.fixedX === undefined)
    const slots = evenSlots(pets, edge)
    const spread = pets.map((spec, index): PetTroupeMember => {
      const kept = previous.get(spec.key)
      const x = slots[index]
      return {
        ...spec,
        ...freshState(spec, random),
        ...(kept ? { ageMs: kept.ageMs, nextActionAtMs: kept.nextActionAtMs } : {}),
        x,
        facing: kept?.facing ?? 'right',
        pauseLeftMs: 300
      }
    })
    const fixed = specs.flatMap((spec): PetTroupeMember[] =>
      spec.fixedX === undefined
        ? []
        : [{ ...spec, ...freshState(spec, random), x: spec.fixedX, facing: 'right' }]
    )
    return fixed.length ? separatePetTroupe([...spread, ...fixed], edge, specs) : spread
  }
  const placed: PetTroupeMember[] = []
  const fresh: PetTroupeSpec[] = []
  for (const spec of specs) {
    const kept = previous.get(spec.key)
    if (spec.fixedX !== undefined) {
      placed.push({ ...spec, ...freshState(spec, random), x: spec.fixedX, facing: 'right' })
      continue
    }
    if (!kept) {
      fresh.push(spec)
      continue
    }
    const { min, max } = bounds(spec, edge)
    const sameGait = spec.gait === kept.gait
    placed.push({
      ...kept,
      ...spec,
      x: Math.min(max, Math.max(min, kept.x)),
      // A new gait starts calm and from a short rest, keeping the pet's age and action timing.
      ...(sameGait
        ? {}
        : {
            ...freshState(spec, random),
            ageMs: kept.ageMs,
            nextActionAtMs: kept.nextActionAtMs,
            pauseLeftMs: spec.gait ? 300 : 0
          })
    })
  }
  for (const spec of fresh) {
    const { min, max } = bounds(spec, edge)
    const taken = [...placed].sort((a, b) => a.x - b.x)
    let bestCentre = (min + max) / 2
    let bestWidth = -Infinity
    let cursor = edge.left
    for (const other of [...taken, null]) {
      const end = other ? footLeft(other) : edge.left + edge.width
      if (end - cursor > bestWidth) {
        bestWidth = end - cursor
        bestCentre = (cursor + end) / 2
      }
      if (other) {
        cursor = Math.max(cursor, footRight(other))
      }
    }
    placed.push({
      ...spec,
      x: Math.min(max, Math.max(min, bestCentre - spec.width / 2)),
      facing: random() < 0.5 ? 'left' : 'right',
      ...freshState(spec, random)
    })
  }
  return separatePetTroupe(placed, edge, specs)
}

/** Moves a pet that overlaps something floating over the edge to its nearer side that fits inside the edge. */
function stepOffObstacles(
  member: PetTroupeMember,
  fixed: readonly PetTroupeMember[],
  edge: PetTroupeEdge
): PetTroupeMember {
  const { min, max } = bounds(member, edge)
  let x = member.x
  for (const obstacle of fixed) {
    const overlaps =
      x - member.reach < footRight(obstacle) + PET_TROUPE_GAP_PX &&
      x + member.width + member.reach > footLeft(obstacle) - PET_TROUPE_GAP_PX
    if (!overlaps) {
      continue
    }
    const before = footLeft(obstacle) - PET_TROUPE_GAP_PX - member.width - member.reach
    const after = footRight(obstacle) + PET_TROUPE_GAP_PX + member.reach
    const options = [before, after].filter((option) => option >= min && option <= max)
    x = options.length
      ? options.reduce((best, option) =>
          Math.abs(option - x) < Math.abs(best - x) ? option : best
        )
      : x
  }
  return x === member.x ? member : { ...member, x }
}

/** Pushes overlapping footprints apart, keeping everyone inside the edge and off what floats over it (which never
 *  moves), and returns them in `specs` order. */
function separatePetTroupe(
  members: PetTroupeMember[],
  edge: PetTroupeEdge,
  specs: readonly PetTroupeSpec[]
): PetTroupeMember[] {
  const fixed = members.filter((m) => m.fixedX !== undefined)
  const sorted = members
    .map((m) => (m.fixedX === undefined ? stepOffObstacles(m, fixed, edge) : m))
    .sort((a, b) => a.x - b.x)
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]
    const need = footRight(prev) + PET_TROUPE_GAP_PX - footLeft(sorted[i])
    if (need > 0 && sorted[i].fixedX === undefined) {
      sorted[i] = { ...sorted[i], x: sorted[i].x + need }
    }
  }
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].fixedX !== undefined) {
      continue
    }
    const { max } = bounds(sorted[i], edge)
    const limit =
      i === sorted.length - 1
        ? max
        : Math.min(
            max,
            footLeft(sorted[i + 1]) - PET_TROUPE_GAP_PX - sorted[i].width - sorted[i].reach
          )
    if (sorted[i].x > limit) {
      sorted[i] = { ...sorted[i], x: Math.max(bounds(sorted[i], edge).min, limit) }
    }
  }
  const byKey = new Map(sorted.map((m) => [m.key, m]))
  return specs.flatMap((spec) => byKey.get(spec.key) ?? [])
}
