import type { WorldState } from '../../sim/index.ts'
import { answerFor } from './faith.ts'

/** Is a prayer open that the spirit could answer right now (unlocked, affordable)? */
export const prayerWaiting = (state: WorldState): boolean => state.spirit.prayers.some((p) => answerFor(state, p).blocked === null)
