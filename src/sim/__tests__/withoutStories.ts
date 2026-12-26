import { DEFAULT_SIM_RULES } from '../world.ts'
// Test helper (schemas v14–v15, overhaul O1–O2): remove exactly the story and
// faith data those versions add — each citizen's life log, belief and last
// prayer, the village facts recorded on death events, and the spirit — so a
// world can be compared with one saved or replayed by code from before v14.
// Replays to compare must run with the faith rule off (its prayer events
// would otherwise displace older events from the capped feed); a separate
// test shows that faith changes nothing villagers do. Everything else is
// left in place to be compared.

/** Keys v14 adds to 'died' event data (the village that day, for "Why?"). */
/** Rules for replaying a world as code from before the faith rule (v15) would. */
/** Faith and hard times off: villagers live exactly as before both existed. */
export const NO_FAITH = { ...DEFAULT_SIM_RULES, ecology: { ...DEFAULT_SIM_RULES.ecology, seasons: false }, faith: false, hardship: false }

/** Faith on, hard times off: proves faith alone changes nothing villagers do. */
export const FAITH_ONLY = { ...NO_FAITH, faith: true }

export const DEATH_CONTEXT_KEYS = ['food', 'living', 'bearing', 'satiety', 'energy']

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

export function withoutStories<T extends Json>(world: T): T {
  const w = JSON.parse(JSON.stringify(world)) as Json
  for (const c of w.citizens ?? []) {
    delete c.life
    delete c.belief
    delete c.lastPrayerTick
    delete c.blessed // v17
    delete c.sickUntil // v18
    delete c.immuneUntil // v22
    delete c.turnedAwayUntil // v24
  }
  delete w.spirit
  delete w.hardship // v18
  stripTribes(w) // v27
  for (const e of w.events ?? []) if (e.kind === 'died' && e.data) for (const k of DEATH_CONTEXT_KEYS) delete e.data[k]
  return w as T
}

/** Remove the rival-tribe data schema v27 adds (every older world is one tribe: tribe 0, no rivals). */
export function stripTribes<T extends Json>(w: T): T {
  for (const c of w.citizens ?? []) delete c.tribe
  for (const st of w.structures ?? []) delete st.tribe
  delete w.tribes
  if (w.config) delete w.config.rivals
  return w
}
