import { describe, expect, it } from 'vitest'
import { FIRST_FEVER_DAY, TICKS_PER_DAY } from '../constants.ts'
import { createWorld, stepN } from '../world.ts'
import { castOmen, omenCost } from './spirit.ts'

// Playtest 10: a petition that changed its named person under the player's finger; thanks that were never shown.

const DAY = TICKS_PER_DAY

describe('playtest 10', () => {
  it('the sickness petition keeps naming the same person while they are still ill', () => {
    const s = createWorld({ seed: 'pt10-petition' })
    stepN(s, (FIRST_FEVER_DAY - 1) * DAY + 30)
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
    stepN(s, (FIRST_FEVER_DAY - 1) * DAY + 30)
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
})
