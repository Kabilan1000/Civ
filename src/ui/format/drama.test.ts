import { describe, expect, it } from 'vitest'
import { createWorld, stepN, TICKS_PER_DAY, type Citizen, type SimEvent } from '../../sim/index.ts'
import { feelings, heartbreakText, quarrels } from './drama.ts'

const feel = (a: Citizen, b: Citizen, affinity: number) => {
  a.relationships[String(b.id)] = { affinity, familiarity: 50, lastTick: 0 }
}

describe('drama: the relationships told as story', () => {
  const s = createWorld({ seed: 'drama' })
  stepN(s, TICKS_PER_DAY)
  const [a, b, c, d] = s.citizens.filter((x) => x.alive && x.tribe === 0)

  it('new partners: someone fond of one of them, unreturned, is heartbroken', () => {
    feel(c!, a!, 70)
    feel(a!, c!, 10)
    const e = { id: 1, tick: s.tick, kind: 'partnered', citizenIds: [a!.id, b!.id] } as SimEvent
    expect(heartbreakText(s, e)).toBe(`${c!.name} had feelings for ${a!.name}, who chose ${b!.name}.`)
    feel(a!, c!, 60) // returned: no heartbreak to tell
    expect(heartbreakText(s, e)).toBeNull()
  })

  it('feelings name a feud and a closest bond; quarrels come from real memories', () => {
    feel(d!, b!, -40)
    feel(b!, d!, -10)
    feel(d!, a!, 80)
    feel(a!, d!, 75)
    const lines = feelings(s, d!)
    expect(lines).toContain(`At odds with ${b!.name}.`)
    expect(lines).toContain(`Closest to ${a!.name}.`)
    d!.memories.push({ kind: 'argument', tick: s.tick, valence: -0.6, subjectId: b!.id } as Citizen['memories'][number])
    expect(quarrels(s, d!)[0]).toContain(`argued with ${b!.name}`)
    expect(quarrels(s, d!)[0]).not.toContain('made up')
  })
})
