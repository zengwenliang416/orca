import { describe, expect, it } from 'vitest'
import { createPetTroupeClock, type PetTroupeCast, type PetTroupePose } from './pet-troupe-clock'
import { petPerchGait } from './pet-perch-walk'

function fakeHost() {
  let now = 0
  let nextId = 1
  const frames = new Map<number, (now: number) => void>()
  const timers = new Map<number, { at: number; callback: () => void }>()
  return {
    host: {
      now: () => now,
      random: () => 0.99,
      requestFrame: (callback: (now: number) => void) => {
        frames.set(nextId, callback)
        return nextId++
      },
      cancelFrame: (handle: number) => void frames.delete(handle),
      setTimer: (callback: () => void, ms: number) => {
        timers.set(nextId, { at: now + ms, callback })
        return nextId++
      },
      clearTimer: (handle: number) => void timers.delete(handle)
    },
    frames,
    timers,
    /** Runs pending frames every 16 ms and due timers, for `ms` of fake time. */
    advance(ms: number) {
      const end = now + ms
      while (now < end) {
        now += 16
        for (const [id, callback] of Array.from(frames)) {
          frames.delete(id)
          callback(now)
        }
        for (const [id, timer] of Array.from(timers)) {
          if (timer.at <= now) {
            timers.delete(id)
            timer.callback()
          }
        }
      }
    }
  }
}

function cast(order: number, poses: PetTroupePose[], activity: 'idle' | 'waiting' = 'idle') {
  const element = { style: { transform: '', transition: '' } }
  const entry: PetTroupeCast = {
    order,
    spec: {
      key: `pet-${order}`,
      width: 40,
      reach: 0,
      gait: petPerchGait(activity),
      busy: 0,
      hops: false
    },
    size: 48,
    height: 40,
    sinkPx: 0,
    element,
    onPose: (pose) => poses.push(pose)
  }
  return { entry, element }
}

const STAGE = { left: 0, top: 300, width: 600, obstacles: [] }

describe('createPetTroupeClock', () => {
  it('runs no frame loop or timer while motion is held, and resumes without catching up', () => {
    const { host, frames, timers, advance } = fakeHost()
    const clock = createPetTroupeClock(host)
    const poses: PetTroupePose[] = []
    const pet = cast(0, poses)
    clock.setStage(STAGE)
    clock.cast('pet-0', pet.entry)
    expect(frames.size + timers.size).toBe(0)
    const held = pet.element.style.transform
    advance(5000)
    expect(pet.element.style.transform).toBe(held)

    clock.setMotion(true)
    advance(3000)
    const walked = pet.element.style.transform
    expect(walked).not.toBe(held)
    clock.setMotion(false)
    expect(frames.size + timers.size).toBe(0)
    advance(10_000)
    clock.setMotion(true)
    advance(16)
    const x = (t: string) => Number(/translate3d\(([-\d.]+)px/.exec(t)?.[1])
    expect(Math.abs(x(pet.element.style.transform) - x(walked))).toBeLessThan(2)
  })

  it('sleeps on a timer, not frames, while every pet is stopped, and hears only pose changes', () => {
    const { host, frames, timers, advance } = fakeHost()
    const clock = createPetTroupeClock(host)
    const poses: PetTroupePose[] = []
    clock.setStage(STAGE)
    clock.setMotion(true)
    clock.cast('pet-0', cast(0, poses).entry)
    // A fresh pet starts with a short rest: a timer, no frames.
    expect(frames.size).toBe(0)
    expect(timers.size).toBe(1)
    advance(2000)
    expect(frames.size).toBe(1)
    const walkingPoses = poses.filter((p) => p.moving)
    expect(walkingPoses.length).toBeLessThan(3)
  })

  it('keeps a standing pet out of the loop entirely', () => {
    const { host, frames, timers } = fakeHost()
    const clock = createPetTroupeClock(host)
    clock.setStage(STAGE)
    clock.setMotion(true)
    clock.cast('pet-0', cast(0, [], 'waiting').entry)
    expect(frames.size + timers.size).toBe(0)
  })

  it('keeps a still pet in its slot, facing right, while another walks and its activity changes', () => {
    const { host, advance } = fakeHost()
    const clock = createPetTroupeClock(host)
    clock.setStage({ ...STAGE, obstacles: [{ left: 100, right: 200 }] })
    clock.setMotion(true)
    const stillPoses: PetTroupePose[] = []
    const still = cast(0, stillPoses, 'waiting')
    const lying = {
      ...still.entry,
      sinkPx: 3,
      spec: { ...still.entry.spec, gait: null, still: true as const }
    }
    clock.cast('pet-0', lying)
    const walker = cast(1, [], 'idle')
    clock.cast('pet-1', walker.entry)
    const x = (t: string) => Number(/translate3d\(([-\d.]+)px/.exec(t)?.[1])
    const y = (t: string) => Number(/translate3d\([-\d.]+px, ([-\d.]+)px/.exec(t)?.[1])
    const placed = still.element.style.transform
    // Its even slot (173 of 600 for the first of two) overlaps the floating 100–200, so it lies just past it, at 204,
    // its bottom 3 px below the edge.
    expect(x(placed) + 48 - 40).toBe(204)
    expect(y(placed) + (48 - 40) / 2 + 40).toBe(STAGE.top + 3)
    const walkerStart = walker.element.style.transform
    advance(3000)
    expect(walker.element.style.transform).not.toBe(walkerStart)
    advance(27_000)
    clock.cast('pet-0', { ...lying, spec: { ...lying.spec, busy: 2 } })
    advance(10_000)
    expect(still.element.style.transform).toBe(placed)
    expect(stillPoses.every((p) => p.facing === 'right' && !p.moving && p.pause === null)).toBe(
      true
    )
  })
})
