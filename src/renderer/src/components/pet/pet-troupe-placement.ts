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
    const used = specs.reduce((sum, s) => sum + s.width + 2 * s.reach, 0)
    const gap = Math.max(0, (edge.width - used) / (specs.length + 1))
    let cursor = edge.left + gap
    return specs.map((spec) => {
      const kept = previous.get(spec.key)
      const x = cursor + spec.reach
      cursor += spec.width + 2 * spec.reach + gap
      return {
        ...spec,
        x,
        facing: kept?.facing ?? 'right',
        pause: spec.gait ? ('rest' as const) : null,
        pauseLeftMs: 300,
        stop: null,
        strideMs: 0
      }
    })
  }
  const placed: PetTroupeMember[] = []
  const fresh: PetTroupeSpec[] = []
  for (const spec of specs) {
    const kept = previous.get(spec.key)
    if (!kept) {
      fresh.push(spec)
      continue
    }
    const { min, max } = bounds(spec, edge)
    const walking = spec.gait !== null && kept.gait !== null
    placed.push({
      ...kept,
      ...spec,
      x: Math.min(max, Math.max(min, kept.x)),
      ...(walking ? {} : { pause: spec.gait ? ('rest' as const) : null, pauseLeftMs: 300 })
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
      pause: spec.gait ? 'rest' : null,
      pauseLeftMs: spec.gait ? random() * 1500 : 0,
      stop: null,
      strideMs: 0
    })
  }
  return separatePetTroupe(placed, edge, specs)
}

/** Pushes overlapping footprints apart, keeping everyone inside the edge, and returns them in `specs` order. */
function separatePetTroupe(
  members: PetTroupeMember[],
  edge: PetTroupeEdge,
  specs: readonly PetTroupeSpec[]
): PetTroupeMember[] {
  const sorted = [...members].sort((a, b) => a.x - b.x)
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]
    const need = footRight(prev) + PET_TROUPE_GAP_PX - footLeft(sorted[i])
    if (need > 0) {
      sorted[i] = { ...sorted[i], x: sorted[i].x + need }
    }
  }
  for (let i = sorted.length - 1; i >= 0; i--) {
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
