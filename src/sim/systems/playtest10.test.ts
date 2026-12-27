import { describe, expect, it } from 'vitest'
import { FIRST_FEVER_TICK, TICKS_PER_DAY } from '../constants.ts'
import { createWorld, stepN } from '../world.ts'
import { castOmen, omenCost } from './spirit.ts'

// Playtest 10: a petition that changed its named person under the player's finger; thanks that were never shown.

const DAY = TICKS_PER_DAY

describe('playtest 10', () => {
  it('the sickness petition keeps naming the same person while they are still ill', () => {
    const s = createWorld({ seed: 'pt10-petition' })
    stepN(s, FIRST_FEVER_TICK + 30) // the day-1 fever (playtest 11)
    const petition = s.spirit.prayers.find((p) => p.scope === 'tribe' && p.kind === 'sickness')
    expect(petition).toBeDefined()
    const named = petition!.citizenId
    // Someone else falls far sicker: the petition still names the first, who is still ill.
    const other = s.citizens.find((c) => c.alive && c.tribe === 0 && c.id !== named)!
    other.sickUntil = s.tick + 4 * DAY
    other.needs.health = 20
    stepN(s, DAY / 4)
    const still = s.spirit.prayers.find((p) => p.scope === 'tribe' && p.kind === 'sickness')
    if (still && s.citizens.find((c) => c.id === named)!.sickUntil !== null) expect(still.citizenId).toBe(named)
    // Once they are well, it names whoever is worst.
    const n = s.citizens.find((c) => c.id === named)!
    n.sickUntil = null
    n.needs.health = 100
    stepN(s, DAY / 4)
    const after = s.spirit.prayers.find((p) => p.scope === 'tribe' && p.kind === 'sickness')
    if (after) expect(after.citizenId).toBe(other.id)
  })

  it('an answered prayer records the faith its thanks gave back', () => {
    const s = createWorld({ seed: 'pt10-thanks' })
    stepN(s, FIRST_FEVER_TICK + 30) // the day-1 fever (playtest 11)
    const petition = s.spirit.prayers.find((p) => p.scope === 'tribe' && p.kind === 'sickness')!
    s.spirit.faith = 6
    const before = s.spirit.faith
    const cost = omenCost(s, 'healing')
    const r = castOmen(s, 'healing', { citizenId: petition.citizenId })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.act.answered).toBeGreaterThan(0)
    const thanks = r.act.effect?.thanks ?? 0
    expect(thanks).toBeGreaterThan(0)
    expect(s.spirit.faith).toBe(before - cost + thanks)
  })

  it('Calm cannot be cast again on a quarrel already mended', async () => {
    const { omenBlocked } = await import('./spirit.ts')
    const { remember } = await import('../citizens/memory.ts')
    const s = createWorld({ seed: 'pt10-calm' })
    s.spirit.faith = 40
    s.spirit.unlocked.push('calm')
    const [a, b] = s.citizens.filter((c) => c.alive && c.tribe === 0)
    a!.relationships[String(b!.id)] = { affinity: -20, familiarity: 30, lastTick: 0 }
    b!.relationships[String(a!.id)] = { affinity: -20, familiarity: 30, lastTick: 0 }
    remember(s, a!, 'argument', -0.6, { subjectId: b!.id })
    expect(omenBlocked(s, 'calm', { citizenId: a!.id })).toBeNull()
    a!.relationships[String(b!.id)]!.affinity = 100
    b!.relationships[String(a!.id)]!.affinity = 100
    expect(omenBlocked(s, 'calm', { citizenId: a!.id })).toBe('they have no quarrel to ease')
  })

  it('a Dream on a rested stranger wins no belief; on an exhausted one it does', async () => {
    const { STRANGER_MIRACLE_BELIEF } = await import('../constants.ts')
    const s = createWorld({ seed: 'pt10-dream', width: 72, height: 48, rivals: 2 })
    stepN(s, 2 * DAY)
    const prophet = s.citizens.find((c) => c.alive && c.tribe === 0)!
    prophet.belief = 100
    s.spirit.prophetId = prophet.id
    s.spirit.faith = 40
    const r = s.citizens.find((c) => c.alive && c.tribe === 1)!
    r.needs.energy = 50 // tired enough to dream, not exhausted
    r.belief = 0
    expect(castOmen(s, 'dream', { citizenId: r.id }).ok).toBe(true)
    const afterRested = r.belief
    expect(afterRested).toBeLessThan(STRANGER_MIRACLE_BELIEF)
    r.needs.energy = 5
    expect(castOmen(s, 'dream', { citizenId: r.id }).ok).toBe(true)
    expect(r.belief - afterRested).toBeGreaterThanOrEqual(STRANGER_MIRACLE_BELIEF)
  })

  it('playtest 11: Healing a healthy stranger or Blessing one with no wish wins no belief; healing the ill does', async () => {
    const { STRANGER_MIRACLE_BELIEF } = await import('../constants.ts')
    const s = createWorld({ seed: 'pt11-bless', width: 72, height: 48, rivals: 2 })
    stepN(s, 2 * DAY)
    if (!s.spirit.unlocked.includes('blessing')) s.spirit.unlocked.push('blessing')
    const prophet = s.citizens.find((c) => c.alive && c.tribe === 0)!
    prophet.belief = 100
    s.spirit.prophetId = prophet.id
    s.spirit.faith = 60
    const r = s.citizens.find((c) => c.alive && c.tribe === 1 && c.partnerId === null)!
    r.belief = 0
    r.sickUntil = null
    r.needs.health = 100
    const healed = castOmen(s, 'healing', { citizenId: r.id })
    if (healed.ok) expect(r.belief).toBeLessThan(STRANGER_MIRACLE_BELIEF)
    const before = r.belief
    if (castOmen(s, 'blessing', { citizenId: r.id }).ok) expect(r.belief - before).toBeLessThan(STRANGER_MIRACLE_BELIEF)
    const ill = s.citizens.find((c) => c.alive && c.tribe === 1 && c.id !== r.id)!
    ill.belief = 0
    ill.sickUntil = s.tick + 3 * DAY
    ill.needs.health = 50
    expect(castOmen(s, 'healing', { citizenId: ill.id }).ok).toBe(true)
    expect(ill.belief).toBeGreaterThanOrEqual(STRANGER_MIRACLE_BELIEF)
  })
})
