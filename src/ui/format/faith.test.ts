import { describe, expect, it } from 'vitest'
import { castOmen, createWorld, stepN, TICKS_PER_DAY, type Prayer, type WorldState } from '../../sim/index.ts'
import { answerFor, nextUnlock, openStories } from './faith.ts'

const prayer = (s: WorldState, kind: Prayer['kind'], i = 0): Prayer => ({ id: 1, scope: 'person', citizenId: s.citizens[i]!.id, kind, tick: s.tick, expiresTick: s.tick + 480 })

describe('faith presentation', () => {
  it('each prayer is answered by the right omen, on the right person', () => {
    const s = createWorld({ seed: 'faith-ui' })
    s.spirit.faith = 50
    s.spirit.faithEarned = 50
    const id = s.citizens[0]!.id
    s.citizens[0]!.needs.health = 30
    expect(answerFor(s, prayer(s, 'sickness'))).toMatchObject({ omen: 'healing', target: { citizenId: id }, blocked: null })
    expect(answerFor(s, prayer(s, 'weariness'))).toMatchObject({ omen: 'dream', target: { citizenId: id } })
    expect(answerFor(s, prayer(s, 'quarrel')).omen).toBe('calm')
    expect(answerFor(s, prayer(s, 'hunger')).omen).toBe('plenty')
  })

  it('a hungry person with no bushes nearby is answered with rain, once rain is unlocked', () => {
    const s = createWorld({ seed: 'faith-ui-rain' })
    for (let i = 0; i < s.map.resources.length; i++) if (s.map.resources[i]?.kind === 'berries') s.map.resources[i] = null
    s.spirit.faith = 10
    s.spirit.faithEarned = 30
    expect(answerFor(s, prayer(s, 'hunger'))).toMatchObject({ omen: 'plenty', blocked: 'no fruiting bushes on known land nearby' })
    s.spirit.faithEarned = 60
    expect(answerFor(s, prayer(s, 'hunger'))).toMatchObject({ omen: 'rain', blocked: null })
  })

  it('open stories come from the real state', () => {
    const s = createWorld({ seed: 'faith-ui-stories' })
    s.stockpile.food = 3
    s.citizens[1]!.needs.satiety = 10
    const stories = openStories(s).map((x) => x.text)
    expect(stories[0]).toBe(`The stockpile is almost empty: 3 food for ${s.citizens.length} people.`)
    expect(stories).toContain('1 person is hungry.')
    expect(stories.at(-1)).toMatch(/^No one speaks for the spirit yet\. .+ believes most \(\d+\); a prophet needs 40\.$/)
  })

  it('shows the next omen to unlock and how far away it is', () => {
    const s = createWorld({ seed: 'faith-ui-unlock' })
    expect(nextUnlock(s)).toEqual({ omen: 'calm', remaining: 6 })
    stepN(s, 2 * TICKS_PER_DAY)
    s.spirit.faithEarned = 60
    expect(nextUnlock(s)).toBeNull()
    void castOmen
  })
})
