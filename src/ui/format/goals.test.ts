import { describe, expect, it } from 'vitest'
import { GOALS } from '../../sim/index.ts'
import { GOAL_HINTS, rewardText } from './goals.ts'

describe('goal words', () => {
  it('every goal has a hint and a reward that reads plainly', () => {
    for (const g of GOALS) {
      expect(GOAL_HINTS[g.id].length).toBeGreaterThan(10)
      expect(rewardText(g.reward)).toMatch(/^(unlocks \w+|holds \+\d+ faith|\+\d+ faith)/)
    }
    expect(rewardText({ unlock: 'rain' })).toBe('unlocks Rain')
    expect(rewardText({ vessel: 5 })).toBe('holds +5 faith')
  })
})
