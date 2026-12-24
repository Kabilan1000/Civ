// The learning curve (overhaul O2.5). The game teaches by doing: a short
// "first steps" list that completes from what the player actually does, a
// one-line tip the first time each kind of moment happens, and a card when a
// new omen unlocks. Pure: storage and rendering live in the components.

import { OMENS, type OmenKind, type WorldState } from '../../sim/index.ts'
import type { MomentKind } from './moments.ts'

export type StepId = 'pace' | 'follow' | 'answer' | 'story' | 'prophet'

export interface Step {
  id: StepId
  title: string
  hint: string
}

export const FIRST_STEPS: readonly Step[] = [
  { id: 'pace', title: 'Change the pace', hint: 'Your people live on their own. Try 3×, 10× or 100× (keys 1–4); Space pauses.' },
  { id: 'follow', title: 'Follow someone', hint: 'Click a person on the map, then Follow (or press F). Esc zooms back out.' },
  { id: 'answer', title: 'Answer a prayer', hint: 'When someone glows gold, they are praying. Press Answer on their card, or in the Spirit panel.' },
  { id: 'story', title: 'Read a life story', hint: "Select anyone and open the Story tab: their life, as it really happened." },
  { id: 'prophet', title: 'Raise a prophet', hint: 'Answered prayers build belief. When someone reaches 40, they will speak for you.' },
]

/** Steps the world itself shows are done (the rest are recorded when the player does them). */
export function stepsShownByWorld(state: WorldState): StepId[] {
  const out: StepId[] = []
  if (state.spirit.counters.omens > 0) out.push('answer')
  if (state.spirit.prophetId !== null) out.push('prophet')
  return out
}

/** The first step not yet learned, or null when the basics are known. */
export function nextStep(learned: ReadonlySet<StepId>): Step | null {
  return FIRST_STEPS.find((s) => !learned.has(s.id)) ?? null
}

/** One line on why a moment matters, shown the first time each kind happens. */
export const FIRST_TIME_TIPS: Record<MomentKind, string> = {
  prayed: 'Prayers rise from real hardship. Answering raises belief, and belief is where your faith comes from.',
  prophetChosen: 'Your prophet speaks for you. The surer their faith, the less often they misread your signs.',
  died: "Every life ends. Select them and open Story, then Why?, to see what really happened.",
  born: 'A new life. Press Follow to stay with them as they grow up.',
  partnered: 'Couples with a home and enough food may have children.',
  cameOfAge: 'Children grow into workers: foragers, builders and explorers.',
}

/** Omens unlocked by faith earned so far, in unlock order (dream is unlocked from the start). */
export function unlockedOmens(faithEarned: number): OmenKind[] {
  return (Object.keys(OMENS) as OmenKind[]).filter((k) => faithEarned >= OMENS[k].unlock)
}

/** Omens that became unlocked between two faith totals (for "a new omen" cards). */
export function newlyUnlocked(before: number, after: number): OmenKind[] {
  return (Object.keys(OMENS) as OmenKind[]).filter((k) => OMENS[k].unlock > 0 && before < OMENS[k].unlock && after >= OMENS[k].unlock)
}
