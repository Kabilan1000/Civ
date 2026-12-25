// Tribe goals (schema v17). Milestones of the tribe's story, grouped in ages,
// checked at dawn against real state. Reaching one unlocks an omen or grants
// faith — so the spirit's powers grow with what its people achieve, not by
// hoarding. Deterministic; no randomness; never read by any villager decision.

import { lifeStage } from '../citizens/life.ts'
import { pushEvent } from '../events.ts'
import type { GoalId, OmenKind, WorldState } from '../types.ts'

export interface Goal {
  id: GoalId
  age: 1 | 2 | 3 | 4
  title: string
  /** Progress toward the goal right now: have/need (need 1 for yes/no goals). */
  progress: (state: WorldState) => { have: number; need: number }
  reward: { unlock?: OmenKind; faith?: number }
}

const living = (s: WorldState) => s.citizens.filter((c) => c.alive)
const averageBelief = (s: WorldState) => {
  const l = living(s)
  return l.length ? Math.round(l.reduce((n, c) => n + c.belief, 0) / l.length) : 0
}
const yes = (v: boolean) => ({ have: v ? 1 : 0, need: 1 })

export const AGES: Record<1 | 2 | 3 | 4, string> = { 1: 'The first days', 2: 'Putting down roots', 3: 'A people', 4: 'Legacy' }

export const GOALS: readonly Goal[] = [
  { id: 'firstAnswer', age: 1, title: "Answer the tribe's first prayer", progress: (s) => yes(s.spirit.counters.answered > 0), reward: { unlock: 'healing' } },
  { id: 'prophet', age: 1, title: 'Raise a prophet', progress: (s) => yes(s.spirit.counters.prophets > 0), reward: { unlock: 'plenty' } },
  { id: 'firstBirth', age: 1, title: 'Welcome the first child born on the island', progress: (s) => yes(s.population.counters.births > 0), reward: { faith: 5 } },
  {
    id: 'homes',
    age: 2,
    title: 'Give everyone a home',
    progress: (s) => ({ have: living(s).filter((c) => c.homeId !== null).length, need: Math.max(1, living(s).length) }),
    reward: { faith: 10 },
  },
  { id: 'grow16', age: 2, title: 'Grow to 16 people', progress: (s) => ({ have: living(s).length, need: 16 }), reward: { unlock: 'rain' } },
  { id: 'devotion', age: 2, title: "Raise the tribe's faith to 40", progress: (s) => ({ have: averageBelief(s), need: 40 }), reward: { faith: 15 } },
  {
    id: 'cameOfAge',
    age: 3,
    title: 'See a child born on the island come of age',
    progress: (s) => yes(s.citizens.some((c) => c.parentIds !== null && lifeStage(s, c) !== 'child')),
    reward: { unlock: 'blessing' },
  },
  { id: 'grow24', age: 3, title: 'Grow to 24 people', progress: (s) => ({ have: living(s).length, need: 24 }), reward: { faith: 15 } },
  { id: 'succession', age: 3, title: 'See a second prophet rise', progress: (s) => ({ have: s.spirit.counters.prophets, need: 2 }), reward: { faith: 20 } },
  { id: 'bornBlessed', age: 4, title: 'A child is born blessed', progress: (s) => yes(s.spirit.counters.bornBlessed > 0), reward: { faith: 20 } },
  { id: 'grow40', age: 4, title: 'Grow to 40 people', progress: (s) => ({ have: living(s).length, need: 40 }), reward: { faith: 25 } },
  { id: 'faithful', age: 4, title: "Raise the tribe's faith to 60", progress: (s) => ({ have: averageBelief(s), need: 60 }), reward: { faith: 25 } },
]

/** The age the tribe is in: the first with goals left (goals of later ages wait). */
export function currentAge(state: WorldState): 1 | 2 | 3 | 4 | 5 {
  const done = new Set(state.spirit.goals.map((g) => g.id))
  for (const age of [1, 2, 3, 4] as const) if (GOALS.some((g) => g.age === age && !done.has(g.id))) return age
  return 5
}

/** At dawn: reach every goal of the current age that is met (an age's goals in order), granting rewards. */
export function checkGoals(state: WorldState): void {
  const s = state.spirit
  for (;;) {
    const age = currentAge(state)
    if (age === 5) return
    const done = new Set(s.goals.map((g) => g.id))
    const ready = GOALS.filter((g) => g.age === age && !done.has(g.id) && (({ have, need }) => have >= need)(g.progress(state)))
    if (ready.length === 0) return
    for (const g of ready) {
      s.goals.push({ id: g.id, tick: state.tick })
      if (g.reward.unlock && !s.unlocked.includes(g.reward.unlock)) s.unlocked.push(g.reward.unlock)
      if (g.reward.faith) {
        s.faith += g.reward.faith
        s.faithEarned += g.reward.faith
      }
      pushEvent(state, 'goalReached', [], { goal: g.id, ...(g.reward.unlock ? { unlock: g.reward.unlock } : {}), ...(g.reward.faith ? { faith: g.reward.faith } : {}) })
    }
    // A completed age opens the next one at once (its goals may already be met).
  }
}
