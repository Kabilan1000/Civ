import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createWorld, deserialize, oldAgeHazardPermille, stepN, TICKS_PER_DAY, type Citizen } from '../../sim/index.ts'
import { lifeStory, type StoryPart } from './story.ts'

const text = (parts: StoryPart[]) => parts.map((p) => (typeof p === 'string' ? p : p.name)).join('')

const world = (() => {
  const s = createWorld({ seed: 'stories' })
  stepN(s, 330 * TICKS_PER_DAY)
  // Run on until someone has died recently enough to still be in the log (the archive takes older ones).
  for (let d = 0; d < 300 && !s.citizens.some((c) => !c.alive); d += 10) stepN(s, 10 * TICKS_PER_DAY)
  return s
})()

describe('life stories', () => {
  it('a founder starts with arriving; a child starts with their birth and their parents, linked', () => {
    const founder = world.citizens.find((c) => c.parentIds === null)!
    expect(text(lifeStory(world, founder).lines[0]!.parts)).toBe("Arrived on the island with the first band.") // no "aged 7" (playtest 10: it read as a child)
    const child = world.citizens.find((c) => c.parentIds !== null)!
    const first = lifeStory(world, child).lines[0]!
    expect(first.tone).toBe('joy')
    expect(first.parts.filter((p) => typeof p !== 'string').map((p) => (p as { id: number }).id)).toEqual(child.parentIds)
  })

  it('lines are in time order and every person mentioned is the right one', () => {
    for (const c of world.citizens.slice(0, 30)) {
      const { lines } = lifeStory(world, c)
      for (let i = 1; i < lines.length; i++) expect(lines[i]!.tick).toBeGreaterThanOrEqual(lines[i - 1]!.tick)
      for (const l of lines) for (const p of l.parts) if (typeof p !== 'string') expect(p.name).toBe(world.citizens.find((x) => x.id === p.id)?.name ?? p.name)
    }
  })

  it('a death ends the story, and "Why?" gives the recorded facts of that day', () => {
    const dead = world.citizens.filter((c) => !c.alive) as Citizen[]
    expect(dead.length).toBeGreaterThan(0)
    for (const c of dead) {
      const story = lifeStory(world, c)
      const e = c.life.at(-1)!
      expect(text(story.lines.at(-1)!.parts)).toContain('Died of')
      expect(story.why).not.toBeNull()
      expect(story.why!.join(' ')).toContain(`${e.data!.food} food in store for ${e.data!.living}`)
      if (c.deathCause === 'oldAge') {
        const age = Number(e.data!.age)
        const chance = oldAgeHazardPermille(age, world.population.profile)
        expect(story.why![0]).toContain(chance >= 1000 ? 'certain' : '%')
      }
    }
    expect(lifeStory(world, world.citizens.find((c) => c.alive)!).why).toBeNull()
  })

  it('a life from an upgraded save is marked partial and told from the stored facts only', () => {
    const w = deserialize(readFileSync(new URL('../../sim/__tests__/fixtures/popv1-save-v7-30.json', import.meta.url), 'utf8'))
    const c = w.citizens.find((x) => x.parentIds !== null)!
    const story = lifeStory(w, c)
    expect(story.partial).toBe(true)
    expect(text(story.lines[0]!.parts)).toMatch(/^Born to .+ and .+\.$/)
    expect(story.lines).toHaveLength(1) // nothing else was ever recorded for them
    const dead = w.citizens.find((x) => !x.alive)
    if (dead) expect(lifeStory(w, dead).why!.join(' ')).toContain('not recorded')
  })
})
