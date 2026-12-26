import { describe, expect, it } from 'vitest'
import { castOmen, createWorld, stepN, TICKS_PER_DAY } from '../../sim/index.ts'
import { updateSpirit } from '../../sim/systems/spirit.ts'
import { currentTutorialStep, nextTutorialStep, TUTORIAL } from './tutorial.ts'

const idle = { selected: false, speed: 1, paused: true }

describe('the guided start', () => {
  it('waits for the player to do each thing; reading steps wait for "Got it"', () => {
    const s = createWorld({ seed: 'tutorial' })
    expect(currentTutorialStep('meet', s, idle)).toBe('meet')
    expect(currentTutorialStep('meet', s, { ...idle, selected: true })).toBe('now') // stops at the reading step
    expect(nextTutorialStep('now')).toBe('time')
    expect(currentTutorialStep('time', s, { selected: true, speed: 3, paused: true })).toBe('time') // paused: not yet
    expect(currentTutorialStep('time', s, { selected: true, speed: 3, paused: false })).toBe('wait')
  })

  it('a real petition moves it on; answering it shows the result', () => {
    const s = createWorld({ seed: 'tutorial-petition' })
    const f = { selected: true, speed: 3, paused: false }
    expect(currentTutorialStep('wait', s, f)).toBe('wait')
    s.citizens[0]!.needs.health = 20
    s.tick = 24
    updateSpirit(s)
    expect(currentTutorialStep('wait', s, f)).toBe('petition')
    s.spirit.faith = 10
    expect(castOmen(s, 'healing', { citizenId: s.citizens[0]!.id }).ok).toBe(true)
    expect(currentTutorialStep('petition', s, f)).toBe('result')
  })

  it('a petition that closes unanswered sends the guide back to waiting, not stuck on an empty step', () => {
    const s = createWorld({ seed: 'tutorial-faded' })
    const f = { selected: true, speed: 3, paused: false }
    s.citizens[0]!.needs.health = 20
    s.tick = 24
    updateSpirit(s)
    expect(currentTutorialStep('wait', s, f)).toBe('petition')
    s.spirit.prayers = [] // it faded
    expect(currentTutorialStep('petition', s, f)).toBe('wait')
  })

  it('every tribe petition of a new world can be answered with the omens it starts with', () => {
    for (const seed of ['tp-a', 'tp-b', 'tp-c', 'tp-d', 'tp-e', 'tp-f']) {
      const s = createWorld({ seed })
      for (let i = 0; i < 30 * 10 && !s.spirit.prayers.some((p) => p.scope === 'tribe'); i++) stepN(s, TICKS_PER_DAY / 10)
      const p = s.spirit.prayers.find((x) => x.scope === 'tribe')
      expect(p, seed).toBeDefined()
      const omen = { sickness: 'healing', hunger: 'plenty', quarrel: 'calm', weariness: 'dream', child: 'blessing', fear: 'calm' }[p!.kind]
      expect(s.spirit.unlocked, `${seed}: ${p!.kind}`).toContain(omen)
    }
  })

  it('ends with a closing step', () => {
    expect(TUTORIAL.at(-1)!.id).toBe('done')
    expect(nextTutorialStep('done')).toBeNull()
  })
})
