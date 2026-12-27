import { describe, expect, it } from 'vitest'
import { castOmen, createWorld, stepN, TICKS_PER_DAY, type Prayer, type WorldState } from '../../sim/index.ts'
import { answerFor, answersFor, nextUnlock, openStories, petitionText, resultText } from './faith.ts'
import { whyNow } from './why.ts'

const prayer = (s: WorldState, kind: Prayer['kind'], i = 0): Prayer => ({ id: 1, scope: 'person', citizenId: s.citizens[i]!.id, kind, tick: s.tick, expiresTick: s.tick + 480 })

describe('faith presentation', () => {
  it('each prayer is answered by the right omen, on the right person', () => {
    const s = createWorld({ seed: 'faith-ui' })
    s.spirit.faith = 50
    s.spirit.faithEarned = 50
    s.spirit.unlocked = ['dream', 'calm', 'healing', 'plenty', 'rain', 'blessing']
    const id = s.citizens[0]!.id
    s.citizens[0]!.needs.health = 30
    expect(answerFor(s, prayer(s, 'sickness'))).toMatchObject({ omen: 'healing', target: { citizenId: id }, blocked: null })
    expect(answerFor(s, prayer(s, 'weariness'))).toMatchObject({ omen: 'dream', target: { citizenId: id } })
    expect(answerFor(s, prayer(s, 'quarrel')).omen).toBe('calm')
    for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = 0 // picked bare
    expect(answerFor(s, prayer(s, 'hunger')).omen).toBe('plenty')
  })

  it('a hungry person with no bushes nearby is answered with rain, once rain is unlocked', () => {
    const s = createWorld({ seed: 'faith-ui-rain' })
    for (let i = 0; i < s.map.resources.length; i++) if (s.map.resources[i]?.kind === 'berries') s.map.resources[i] = null
    s.spirit.faith = 10
    s.spirit.unlocked = ['dream', 'calm', 'plenty']
    expect(answerFor(s, prayer(s, 'hunger'))).toMatchObject({ omen: 'plenty', blocked: 'no fruiting bushes on known land nearby' })
    s.spirit.unlocked.push('rain')
    expect(answerFor(s, prayer(s, 'hunger'))).toMatchObject({ omen: 'rain', blocked: null })
  })

  it('open stories come from the real state', () => {
    const s = createWorld({ seed: 'faith-ui-stories' })
    s.stockpile.food = 3
    s.citizens[1]!.needs.satiety = 10
    const stories = openStories(s).map((x) => x.text)
    expect(stories[0]).toBe(`The stockpile is almost empty: 3 food for ${s.citizens.length} people.`)
    expect(stories).toContain('1 person is hungry.')
  })

  it('shows the next omen a goal will unlock, and which goal', () => {
    const s = createWorld({ seed: 'faith-ui-unlock' })
    expect(nextUnlock(s)).toEqual({ omen: 'rain', goal: "Answer the tribe's first prayer" })
    stepN(s, 2 * TICKS_PER_DAY)
    s.spirit.unlocked = ['dream', 'calm', 'healing', 'plenty', 'rain', 'blessing']
    expect(nextUnlock(s)).toEqual({ omen: 'grove', goal: 'Grow to 16 people' })
    s.spirit.unlocked.push('grove', 'wildwood')
    expect(nextUnlock(s)).toBeNull()
    void castOmen
  })
})

describe('plain words for petitions, offers and results', () => {
  it('a hungry petition offers Plenty and Rain, each saying what it will do here', () => {
    const s = createWorld({ seed: 'offers' })
    s.spirit.faith = 50
    s.spirit.unlocked = ['dream', 'calm', 'healing', 'plenty', 'rain', 'blessing']
    const p = { ...prayer(s, 'hunger'), scope: 'tribe' as const, count: 4 }
    const offers = answersFor(s, p)
    expect(offers.map((o) => o.omen)).toEqual(['plenty', 'rain'])
    expect(offers[0]!.will).toBe(`Every fruiting bush around ${s.citizens[0]!.name} fills with berries at once.`)
    expect(petitionText(s, p).stakes).toMatch(/^4 of 12 are hungry and the stockpile holds \d+ food\./)
  })

  it('results report exactly what changed, and whether belief grew', () => {
    const s = createWorld({ seed: 'results' })
    s.spirit.faith = 50
    s.spirit.unlocked = ['dream', 'calm', 'healing', 'plenty', 'rain', 'blessing']
    const c = s.citizens[0]!
    c.needs.health = 20
    const r = castOmen(s, 'healing', { citizenId: c.id })
    expect(r.ok && resultText(s, r.act)).toBe(`${c.name} was healed: health 20 → 60. No one was praying for this: only those who saw it believe a little more.`)
    for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = 0 // picked bare
    const p = castOmen(s, 'plenty', { citizenId: c.id })
    expect(p.ok && resultText(s, p.act)).toMatch(/^(The bushes around .+ filled up: \+\d+ food on the land\.|The bushes around .+ were already full\.)/)
  })

  it('"why" is one plain sentence from the real task and needs', () => {
    const s = createWorld({ seed: 'why' })
    const c = s.citizens[0]!
    c.needs.satiety = 12
    c.task = { kind: 'eat', phase: 'moveTo', targetTile: 0, targetId: null, ticksLeft: 0, startedTick: 0 }
    expect(whyNow(s, c)).toBe('Going to eat: hungry (satiety 12).')
    c.task = { ...c.task, kind: 'chop' }
    expect(whyNow(s, c)).toBe(`Chopping wood for building: ${s.stockpile.wood} wood in store.`)
    c.task = null
    expect(whyNow(s, c)).toBe('Deciding what to do next.')
  })
})

describe('choiceStakes (the user: "no clear consequence for skipping")', () => {
  it('says what answering and letting pass do, with the numbers the sim uses', async () => {
    const { choiceStakes } = await import('./faith.ts')
    const { createWorld, stepN, TRIBE_ANSWERED_BELIEF, TRIBE_FADED_BELIEF, FADED_BELIEF } = await import('../../sim/index.ts')
    const s = createWorld({ seed: 'stakes-ui' })
    stepN(s, 160)
    const tribe = s.spirit.prayers.find((p) => p.scope === 'tribe')!
    const t = choiceStakes(s, tribe)
    expect(t.answer).toContain(`everyone +${TRIBE_ANSWERED_BELIEF}`)
    expect(t.comfort).toContain('goes on')
    expect(t.pass).toContain(`everyone −${TRIBE_FADED_BELIEF}`)
    const c = s.citizens.find((x) => x.alive && x.tribe === 0)!
    const own = choiceStakes(s, { id: 1, scope: 'person', citizenId: c.id, kind: 'weariness', tick: s.tick, expiresTick: s.tick + 10 })
    expect(own.pass).toContain(`−${FADED_BELIEF}`)
    expect(choiceStakes(s, { id: 2, scope: 'person', citizenId: c.id, otherId: c.id, kind: 'child', tick: s.tick, expiresTick: s.tick + 10 }).pass).toContain('costs nothing')
  })
})

describe('helpChance (playtest 13: something to do between prayers)', () => {
  it('offers a sick stranger first, then your own; nothing while someone prays', async () => {
    const { helpChance } = await import('./faith.ts')
    const s = createWorld({ seed: 'chance', width: 72, height: 48, rivals: 2 })
    stepN(s, TICKS_PER_DAY)
    s.spirit.prayers = []
    s.spirit.faith = 30
    if (!s.spirit.unlocked.includes('healing')) s.spirit.unlocked.push('healing')
    for (const c of s.citizens) c.needs.health = 100
    const mine = s.citizens.find((c) => c.alive && c.tribe === 0)!
    mine.needs.health = 30
    expect(helpChance(s)).toMatchObject({ citizenId: mine.id, omen: 'healing' })
    const stranger = s.citizens.find((c) => c.alive && c.tribe !== 0)!
    s.tribes.find((t) => t.id === stranger.tribe)!.metTick = s.tick
    stranger.needs.health = 35
    expect(helpChance(s)).toMatchObject({ citizenId: stranger.id, omen: 'healing' })
    s.spirit.prayers = [{ id: 1, scope: 'person', citizenId: mine.id, kind: 'sickness', tick: s.tick, expiresTick: s.tick + 100 }]
    expect(helpChance(s)).toBeNull()
  })
})
