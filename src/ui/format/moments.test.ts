import { describe, expect, it } from 'vitest'
import type { SimEvent } from '../../sim/index.ts'
import { newMoments, pausesFor, slowsDown } from './moments.ts'

const ev = (id: number, kind: SimEvent['kind'], citizenIds: number[]): SimEvent => ({ id, tick: id * 10, kind, citizenIds })

describe('moments', () => {
  const events = [ev(1, 'chat', [1, 2]), ev(2, 'born', [9, 1, 2]), ev(3, 'died', [4]), ev(4, 'partnered', [5, 6]), ev(5, 'cameOfAge', [7]), ev(6, 'dayStarted', [])]

  it('picks only life moments newer than the last seen, about the right person', () => {
    expect(newMoments(events, 0).map((m) => [m.kind, m.subjectId])).toEqual([['died', 4], ['partnered', 5], ['cameOfAge', 7]]) // newest 3
    expect(newMoments(events, 0, 10).map((m) => m.kind)).toEqual(['born', 'died', 'partnered', 'cameOfAge'])
    expect(newMoments(events, 3, 10).map((m) => m.event.id)).toEqual([4, 5])
    expect(newMoments(events, 6)).toEqual([])
  })

  it('prayers and a new prophet are moments too', () => {
    const m = newMoments([ev(7, 'prayed', [3]), ev(8, 'prophetChosen', [4]), ev(9, 'omen', [3])], 0, 10)
    expect(m.map((x) => [x.kind, x.subjectId, x.title])).toEqual([
      ['prayed', 3, 'A prayer'],
      ['prophetChosen', 4, 'A prophet'],
    ])
    expect(slowsDown(m.slice(0, 1), 100, false)).toBe(true)
  })

  it('slows down for births, deaths and prayers only, only when running fast and not paused', () => {
    const birth = newMoments([ev(2, 'born', [9, 1, 2])], 0)
    const couple = newMoments([ev(4, 'partnered', [5, 6])], 0)
    expect(slowsDown(birth, 100, false)).toBe(true)
    expect(slowsDown(birth, 3, false)).toBe(false)
    expect(slowsDown(birth, 100, true)).toBe(false)
    expect(slowsDown(couple, 100, false)).toBe(false)
  })

  it('a new prayer pauses the game at any speed (unless already paused); births and deaths only slow it', () => {
    const prayer = newMoments([ev(7, 'prayed', [3])], 0)
    const birth = newMoments([ev(2, 'born', [9, 1, 2])], 0)
    expect(pausesFor(prayer, false)).toBe(true)
    expect(pausesFor(prayer, true)).toBe(false)
    expect(pausesFor(birth, false)).toBe(false)
  })
})
