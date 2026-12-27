import { describe, expect, it } from 'vitest'
import { createWorld, explainDecision, getEvents, stepN, type SimEvent } from '../../sim/index.ts'
import { describeEvent, explainText, formatTick, segmentsToText } from './text.ts'

describe('presentation text', () => {
  it('formats ticks with the sim clock (tick 0 = Day 1 06:00)', () => {
    expect(formatTick(0)).toBe('Day 1 · 06:00')
    expect(formatTick(240 + 10)).toBe('Day 2 · 07:00')
    // After midnight the day has not ended yet (days begin at dawn).
    expect(formatTick(188)).toBe('Day 1 · 00:48 (that night)')
    expect(formatTick(239)).toBe('Day 1 · 05:54 (that night)')
    expect(formatTick(240)).toBe('Day 2 · 06:00')
  })

  it('describes every stored event of a real run, keeping citizens as references', () => {
    const s = createWorld({ seed: 'event-text' })
    stepN(s, 240 * 5)
    const nameOf = (id: number) => s.citizens.find((c) => c.id === id)!.name
    const events = getEvents(s)
    expect(events.length).toBeGreaterThan(10)
    for (const e of events) {
      const segments = describeEvent(e, nameOf)
      const text = segmentsToText(segments)
      expect(text.length).toBeGreaterThan(5)
      expect(text).not.toMatch(/undefined|NaN/)
      const refs = segments.filter((x) => typeof x !== 'string') as { citizenId: number }[]
      for (const r of refs) expect(e.citizenIds).toContain(r.citizenId) // only real participants
    }
  })

  it("a prophet's own prayer reads as theirs, not 'X brings you X's prayer' (round-5 playtest)", () => {
    const name = (id: number) => (id === 3 ? 'Vale' : 'Abel')
    const own: SimEvent = { id: 1, tick: 0, kind: 'prayed', citizenIds: [3], data: { kind: 'sickness', scope: 'person', prophet: 3 } }
    expect(segmentsToText(describeEvent(own, name))).toMatch(/^Vale, your prophet, prays /)
    const relayed: SimEvent = { id: 2, tick: 0, kind: 'prayed', citizenIds: [4], data: { kind: 'sickness', scope: 'person', prophet: 3 } }
    expect(segmentsToText(describeEvent(relayed, name))).toMatch(/^Vale, your prophet, brings you Abel's prayer/)
  })

  it("a couple's wish for a child names both", () => {
    const name = (id: number) => ({ 3: 'Vale', 4: 'Abel', 5: 'Kira' })[id] ?? '?'
    const relayed: SimEvent = { id: 1, tick: 0, kind: 'prayed', citizenIds: [4, 5], data: { kind: 'child', scope: 'person', prophet: 3 } }
    expect(segmentsToText(describeEvent(relayed, name))).toBe("Vale, your prophet, brings you Abel and Kira's wish for a child.")
    const own: SimEvent = { id: 2, tick: 0, kind: 'prayed', citizenIds: [3, 4], data: { kind: 'child', scope: 'person', prophet: 3 } }
    expect(segmentsToText(describeEvent(own, name))).toBe('Vale, your prophet, and Abel wish for a child.')
  })

  it('a missed goal says how close it came', () => {
    const stores: SimEvent = { id: 1, tick: 0, kind: 'goalMissed', citizenIds: [], data: { goal: 'stores', have: 98, need: 184 } }
    expect(segmentsToText(describeEvent(stores, () => ''))).toBe('Winter came with 98 food stored, short of the 184 the goal asked. It will be judged again next winter.')
    const lost: SimEvent = { id: 2, tick: 0, kind: 'goalMissed', citizenIds: [], data: { goal: 'hardWinter', have: 22, need: 20, lost: 2 } }
    expect(segmentsToText(describeEvent(lost, () => ''))).toMatch(/^Spring came: 2 of your people died this winter/)
  })

  it('keeps direction in relationship events', () => {
    const e: SimEvent = { id: 1, tick: 0, kind: 'friendship', citizenIds: [7, 9] }
    expect(segmentsToText(describeEvent(e, (id) => (id === 7 ? 'Mira' : 'Theo')))).toBe('Mira now counts Theo as a friend.')
  })

  it('explains decisions only from recorded data', () => {
    const s = createWorld({ seed: 'why' })
    stepN(s, 400)
    for (const c of s.citizens) {
      const x = explainDecision(s, c.id)!
      const lines = explainText(x)
      expect(lines.length).toBeGreaterThan(0)
      if (x.chosen) expect(lines[0]).toContain(x.chosen.score.toFixed(2))
    }
    expect(explainText({ decidedTick: null, chosen: null, runnerUp: null, current: null, currentScore: null, persisted: false, fellBack: false, recruited: false, recruitedBy: null, impossible: [] })[0]).toMatch(/No decision/)
  })
})
