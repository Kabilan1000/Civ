// Tribe goals (schema v17). Milestones of the tribe's story, grouped in ages,
// checked at dawn against real state. Reaching one unlocks an omen or grants
// faith — so the spirit's powers grow with what its people achieve, not by
// hoarding. Deterministic; no randomness; never read by any villager decision.

import { lifeStage } from '../citizens/life.ts'
import { seasonAt, isSeasonStart } from '../calendar.ts'
import { AGE_GOALS_LEFT_OPEN, DAYS_PER_YEAR, GOAL_HEALER, GOAL_PEACE, TICKS_PER_DAY, GOAL_HELD_UNLOCK_FAITH, GOAL_STORES_PER_PERSON, GOAL_WINTER_PEOPLE, ONE_ISLAND_UNMET_DAYS } from '../constants.ts'
import { pushEvent } from '../events.ts'
import type { GoalId, OmenKind, WorldState } from '../types.ts'

export interface Goal {
  id: GoalId
  age: 1 | 2 | 3 | 4
  title: string
  /** Progress toward the goal right now: have/need (need 1 for yes/no goals). */
  progress: (state: WorldState) => { have: number; need: number }
  /** Only reached at a dawn when this holds too (e.g. the first day of winter); absent = any dawn. */
  when?: (state: WorldState) => boolean
  /** The day a `when` goal is judged, met or not (defaults to `when`): a miss on it is announced (v23). */
  judged?: (state: WorldState) => boolean
  /** Only part of worlds where this holds (e.g. with other tribes); absent = every world. */
  applies?: (state: WorldState) => boolean
  /** A new omen, faith now, and/or a bigger vessel (more faith held) for good. */
  reward: { unlock?: OmenKind; faith?: number; vessel?: number }
}

const living = (s: WorldState) => s.citizens.filter((c) => c.alive && c.tribe === 0) // goals are the player's tribe's (schema v27)
const averageBelief = (s: WorldState) => {
  const l = living(s)
  return l.length ? Math.round(l.reduce((n, c) => n + c.belief, 0) / l.length) : 0
}
const yes = (v: boolean) => ({ have: v ? 1 : 0, need: 1 })

export const AGES: Record<1 | 2 | 3 | 4, string> = { 1: 'The first days', 2: 'Putting down roots', 3: 'A people', 4: 'Legacy' }

const bornHere = (s: WorldState) => s.citizens.filter((c) => c.parentIds !== null)

export const GOALS: readonly Goal[] = [
  // Age 1 — The first days
  { id: 'firstAnswer', age: 1, title: "Answer the tribe's first prayer", progress: (s) => yes(s.spirit.counters.answered > 0), reward: { unlock: 'rain' } },
  { id: 'prophet', age: 1, title: 'Raise a prophet', progress: (s) => yes(s.spirit.counters.prophets > 0), reward: { faith: 5 } },
  { id: 'firstBirth', age: 1, title: 'Welcome the first child born on the island', progress: (s) => yes(s.population.counters.births > 0), reward: { vessel: 5 } },
  // Age 2 — Putting down roots
  {
    id: 'homes',
    age: 2,
    title: 'Give everyone a home',
    progress: (s) => ({ have: living(s).filter((c) => c.homeId !== null).length, need: Math.max(1, living(s).length) }),
    reward: { vessel: 5 },
  },
  {
    id: 'healed',
    age: 2,
    title: 'Heal someone the tribe prayed for',
    progress: (s) => yes(s.spirit.acts.some((a) => a.omen === 'healing' && a.answered > 0)),
    reward: { unlock: 'blessing' },
  },
  {
    id: 'stores',
    age: 2,
    title: `Go into a winter with ${GOAL_STORES_PER_PERSON} food per person stored (from the second winter)`,
    progress: (s) => ({ have: s.stockpile.food, need: GOAL_STORES_PER_PERSON * Math.max(1, living(s).length) }),
    // Judged on the first day of every winter but the first (the founders arrive with plenty).
    when: (s) => isSeasonStart(s.tick) && seasonAt(s.tick) === 'winter' && s.tick >= DAYS_PER_YEAR * TICKS_PER_DAY,
    reward: { faith: 15 },
  },
  { id: 'grow16', age: 2, title: 'Grow to 16 people', progress: (s) => ({ have: living(s).length, need: 16 }), reward: { unlock: 'grove' } },
  // Age 3 — A people
  { id: 'healer', age: 3, title: `Heal ${GOAL_HEALER} people`, progress: (s) => ({ have: s.spirit.counters.healed, need: GOAL_HEALER }), reward: { vessel: 5 } },
  {
    id: 'hardWinter',
    age: 3,
    title: `Bring ${GOAL_WINTER_PEOPLE} people through a winter: no one dies of hunger or illness`,
    progress: (s) => ({ have: living(s).length, need: GOAL_WINTER_PEOPLE }),
    // Judged on spring's first dawn (systems/illness.ts has just counted the winter's losses).
    when: (s) => isSeasonStart(s.tick) && seasonAt(s.tick) === 'spring' && s.tick > 0 && s.hardship.winterLosses === 0,
    judged: (s) => isSeasonStart(s.tick) && seasonAt(s.tick) === 'spring' && s.tick > 0,
    reward: { faith: 15 },
  },
  { id: 'grow24', age: 3, title: 'Grow to 24 people', progress: (s) => ({ have: living(s).length, need: 24 }), reward: { unlock: 'wildwood' } },
  { id: 'bornBlessed', age: 3, title: 'A child is born blessed', progress: (s) => yes(s.spirit.counters.bornBlessed > 0), reward: { vessel: 5 } },
  {
    id: 'peacemaker',
    age: 3,
    title: `Make peace ${GOAL_PEACE} times`,
    progress: (s) => ({ have: s.spirit.acts.filter((a) => a.omen === 'calm').length, need: GOAL_PEACE }),
    reward: { vessel: 5 },
  },
  // Age 4 — Legacy
  {
    id: 'cameOfAge',
    age: 4,
    title: 'See a child born on the island come of age',
    progress: (s) => yes(s.citizens.some((c) => c.alive && c.tribe === 0 && c.parentIds !== null && lifeStage(s, c) !== 'child')),
    reward: { faith: 10 },
  },
  {
    id: 'thirdGeneration',
    age: 4,
    title: 'A child of the island has a child of their own',
    progress: (s) => {
      const here = new Set(bornHere(s).map((c) => c.id))
      return yes(bornHere(s).some((c) => c.parentIds!.some((id) => here.has(id))))
    },
    reward: { faith: 20 },
  },
  { id: 'grow28', age: 4, title: 'Grow to 28 people', progress: (s) => ({ have: living(s).length, need: 28 }), reward: { faith: 25 } },
  { id: 'faithful', age: 4, title: "Raise the tribe's belief to 60", progress: (s) => ({ have: averageBelief(s), need: 60 }), reward: { faith: 25 } },
  // The ending (playtest 10: "a win/legacy screen so a player who wants to beat the game can finish"): every tribe on
  // the island follows you. A tribe that died out no longer counts against it, but at least one must have turned.
  {
    id: 'oneIsland',
    age: 4,
    title: 'One island: every other tribe follows you',
    applies: (s) => s.config.rivals > 0,
    progress: (s) => {
      // A tribe never found stops counting after ONE_ISLAND_UNMET_DAYS (playtest 11: on a Huge island the third was
      // never found by day 144, and the game could not be finished).
      const late = s.tick >= ONE_ISLAND_UNMET_DAYS * TICKS_PER_DAY
      const left = s.tribes.filter((t) => t.lostTick === undefined && (t.metTick !== null || !late))
      return { have: left.filter((t) => t.turnedTick !== undefined).length, need: Math.max(1, left.length) }
    },
    reward: { vessel: 10 },
  },
]

/** The goals of this world (some need other tribes). */
export function goalsFor(state: WorldState): readonly Goal[] {
  return GOALS.filter((g) => g.applies?.(state) ?? true)
}

/** The age the tribe is in: the first with more than AGE_GOALS_LEFT_OPEN goals left (later ages wait). */
export function currentAge(state: WorldState): 1 | 2 | 3 | 4 | 5 {
  const done = new Set(state.spirit.goals.map((g) => g.id))
  for (const age of [1, 2, 3, 4] as const) {
    if (goalsFor(state).filter((g) => g.age === age && !done.has(g.id)).length > AGE_GOALS_LEFT_OPEN) return age
  }
  return 5
}

/** At dawn: reach every goal of the current and earlier ages that is met (in order), granting rewards. */
/** Goals judged on a set day that were not met on it (once per dawn, after checkGoals): a playtest saw them
 *  "fail silently". Structured; the UI says how close it came. */
export function announceMissedGoals(state: WorldState, age = currentAge(state)): void {
  const done = new Set(state.spirit.goals.map((g) => g.id))
  for (const g of goalsFor(state)) {
    if (!g.when || g.age > age || done.has(g.id) || !(g.judged ?? g.when)(state)) continue
    const { have, need } = g.progress(state)
    const lost = g.id === 'hardWinter' ? state.hardship.winterLosses : 0
    if (have < need || lost > 0) pushEvent(state, 'goalMissed', [], { goal: g.id, have, need, ...(lost ? { lost } : {}) })
  }
}

export function checkGoals(state: WorldState): void {
  const s = state.spirit
  // Age 3 opens the Great Sign, something worth saving faith for (playtest 11); worlds already past it get it too.
  const opensSign = () => {
    if (currentAge(state) >= 3 && !s.unlocked.includes('sign')) s.unlocked.push('sign')
  }
  opensSign()
  let announced = currentAge(state)
  for (;;) {
    const age = currentAge(state)
    const done = new Set(s.goals.map((g) => g.id))
    const ready = goalsFor(state).filter(
      (g) => g.age <= age && !done.has(g.id) && (g.when?.(state) ?? true) && (({ have, need }) => have >= need)(g.progress(state)),
    )
    if (ready.length === 0) return opensSign()
    for (const g of ready) {
      // (the legacy is announced once, when the last goal of this world is reached: below)
      s.goals.push({ id: g.id, tick: state.tick })
      // An omen already held (an older save unlocked it by faith) is worth faith instead.
      const unlock = g.reward.unlock && !s.unlocked.includes(g.reward.unlock) ? g.reward.unlock : undefined
      if (unlock) s.unlocked.push(unlock)
      const faith = (g.reward.faith ?? 0) + (g.reward.unlock && !unlock ? GOAL_HELD_UNLOCK_FAITH : 0)
      if (faith) {
        s.faith += faith
        s.faithEarned += faith
      }
      pushEvent(state, 'goalReached', [], { goal: g.id, ...(unlock ? { unlock } : {}), ...(faith ? { faith } : {}), ...(g.reward.vessel ? { vessel: g.reward.vessel } : {}) })
    }
    // A completed age opens the next one at once (its goals may already be met), announced before any of its own
    // goals (v24, a playtest: "ages change silently"; a review: the card came after that age's goals).
    const now = currentAge(state)
    for (let a = announced + 1; a <= now; a++) pushEvent(state, 'ageReached', [], { age: a })
    // The fourth age complete: the island's story is told, once (the UI shows the legacy). Playtest 12: it waited for
    // every goal, though an age completes with some left open, so a finished world never saw its ending.
    if (announced < 5 && now === 5) pushEvent(state, 'legacy', [], { goals: s.goals.length })
    if (now > announced) announced = now
  }
}
