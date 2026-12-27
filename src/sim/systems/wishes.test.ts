import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY, WISH_AFTER_PARTNERED_DAYS } from '../constants.ts'
import type { Citizen, WorldState } from '../types.ts'
import { createWorld, stepN } from '../world.ts'
import { readyForChild } from './lifecycle.ts'
import { castOmen, omenBlocked, updateSpirit } from './spirit.ts'

// Schema v25 — wishes (playtests: "long stretches with nothing to do"; "faith at the limit buys nothing";
// "no births for 50 days with six couples and nothing told me why").
const DAY = TICKS_PER_DAY

/** A grown world with a couple ready for a child, a prophet, Blessing unlocked, and nobody in need. */
function quietWorld(seed: string): { s: WorldState; a: Citizen; b: Citizen } {
  const s = createWorld({ seed })
  for (let d = 0; d < 200; d++) {
    stepN(s, DAY)
    // A couple ready for a child, paired long enough for a wish (the stakes update: none on the dawn they pair).
    const pairedLongEnough = (c: Citizen) => {
      const e = c.life.findLast((x) => x.kind === 'partnered' && x.otherIds?.[0] === c.partnerId)
      return !e || s.tick - e.tick >= WISH_AFTER_PARTNERED_DAYS * DAY
    }
    const couple = s.citizens.find((c) => c.alive && c.partnerId !== null && c.partnerId > c.id && pairedLongEnough(c) && readyForChild(s, c, s.citizens.find((x) => x.id === c.partnerId)!))
    if (couple) {
      const b = s.citizens.find((x) => x.id === couple.partnerId)!
      if (!s.spirit.unlocked.includes('blessing')) s.spirit.unlocked.push('blessing')
      s.spirit.prophetId = s.citizens.find((c) => c.alive && c !== couple && c !== b)!.id
      s.spirit.prayers = []
      s.spirit.lastRelayTick = -1
      s.spirit.faith = 30
      for (const c of s.citizens) {
        if (!c.alive) continue
        c.sickUntil = null
        c.needs.health = 100
        c.needs.satiety = 100
        c.needs.energy = 100
        c.memories = []
        c.lastPrayerTick = null
      }
      return { s, a: couple, b }
    }
  }
  throw new Error(`${seed}: no couple ready for a child in 200 days`)
}

describe('wishes', () => {
  it('in quiet times the prophet brings a couple’s wish for a child; a Blessing brings the child now', () => {
    const { s, a, b } = quietWorld('wish-a')
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    const wish = s.spirit.prayers.find((p) => p.kind === 'child')
    expect(wish).toBeDefined()
    expect([wish!.citizenId, wish!.otherId].sort()).toEqual([a.id, b.id].sort())
    const births = s.population.counters.births
    const r = castOmen(s, 'blessing', { citizenId: b.id })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(s.population.counters.births).toBe(births + 1)
    expect(r.act.answered).toBe(1)
    expect(r.act.effect?.child).toBe(s.citizens.at(-1)!.id)
    expect([...(s.citizens.at(-1)!.parentIds ?? [])].sort()).toEqual([a.id, b.id].sort())
    expect(s.spirit.prayers.some((p) => p.kind === 'child')).toBe(false)
  })

  it('no wish before Blessing can grant it, and none while someone is in real need', () => {
    const { s } = quietWorld('wish-b')
    const t = s.tick + 24 - (s.tick % 24)
    const locked = structuredClone(s)
    locked.spirit.unlocked = locked.spirit.unlocked.filter((o) => o !== 'blessing')
    locked.tick = t
    updateSpirit(locked)
    expect(locked.spirit.prayers.some((p) => p.kind === 'child')).toBe(false)
    const needy = structuredClone(s)
    needy.tick = t
    needy.citizens.find((c) => c.alive)!.needs.energy = 3 // weary: a real need comes first
    updateSpirit(needy)
    expect(needy.spirit.prayers.some((p) => p.kind === 'child')).toBe(false)
    expect(needy.spirit.prayers.some((p) => p.kind === 'weariness')).toBe(true)
  })

  it('a blessed partner can still be blessed to grant the wish; an unanswered wish passes with no belief lost', () => {
    const { s, a } = quietWorld('wish-c')
    a.blessed = true
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    expect(s.spirit.prayers.some((p) => p.kind === 'child')).toBe(true)
    expect(omenBlocked(s, 'blessing', { citizenId: a.id })).toBeNull()
    const beliefs = s.citizens.map((c) => c.belief)
    const faded = s.spirit.counters.faded
    const wish = s.spirit.prayers.find((p) => p.kind === 'child')!
    s.tick = wish.expiresTick
    updateSpirit(s)
    expect(s.spirit.prayers.some((p) => p === wish)).toBe(false)
    expect(s.spirit.counters.faded).toBe(faded)
    expect(s.citizens.map((c) => c.belief).every((x, i) => x >= beliefs[i]! - 1)).toBe(true) // (only the daily drift)
  })

  it('a wish the couple can no longer grant does not let an already-blessed person be blessed again (a review)', () => {
    const { s, a, b } = quietWorld('wish-stale')
    a.blessed = true
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    expect(s.spirit.prayers.some((p) => p.kind === 'child')).toBe(true)
    b.alive = false // (between prayer checks: the wish is still open)
    expect(omenBlocked(s, 'blessing', { citizenId: a.id })).toBe('they are already blessed')
  })

  it('granting a wish through an already-blessed partner does not raise their traits again', () => {
    const { s, a } = quietWorld('wish-stack')
    a.blessed = true
    const { diligence, resilience } = a.personality
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    const r = castOmen(s, 'blessing', { citizenId: a.id })
    expect(r.ok && r.act.effect?.child !== undefined).toBe(true)
    expect([a.personality.diligence, a.personality.resilience]).toEqual([diligence, resilience])
  })

  it('a wish gives way at once to a real need, and none comes while the tribe is praying (a review)', () => {
    const { s } = quietWorld('wish-yield')
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    expect(s.spirit.prayers.some((p) => p.kind === 'child')).toBe(true)
    const weary = s.citizens.find((c) => c.alive && c.id !== s.spirit.prophetId && !s.spirit.prayers.some((p) => p.citizenId === c.id || p.otherId === c.id))!
    weary.needs.energy = 3
    s.tick += 24
    updateSpirit(s)
    expect(s.spirit.prayers.some((p) => p.kind === 'child')).toBe(false)
    expect(s.spirit.prayers.some((p) => p.kind === 'weariness' && p.citizenId === weary.id)).toBe(true)

    const { s: e } = quietWorld('wish-epidemic')
    for (const c of e.citizens.filter((x) => x.alive).slice(0, 4)) {
      c.sickUntil = e.tick + 5 * DAY
      c.needs.health = 70 // really ill: past the first days, the sick pray once their health has dropped (playtest 9)
    }
    for (let d = 0; d < 3; d++) {
      e.tick += 24 - (e.tick % 24) || 24
      updateSpirit(e)
      expect(e.spirit.prayers.some((p) => p.kind === 'child')).toBe(false)
    }
  })
})
