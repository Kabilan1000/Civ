// The learning curve (overhaul O2.5). The game teaches by doing: a short
// "first steps" list that completes from what the player actually does, a
// one-line tip the first time each kind of moment happens, and a card when a
// new omen unlocks. Pure: storage and rendering live in the components.

import { PROPHET_MIN_BELIEF, type WorldState } from '../../sim/index.ts'
import type { MomentKind } from './moments.ts'

export type StepId = 'pace' | 'follow' | 'answer' | 'story' | 'prophet'

export interface Step {
  id: StepId
  title: string
  hint: string
  /** On a phone or tablet, when the hint names keys or clicks. */
  touchHint?: string
}

export const FIRST_STEPS: readonly Step[] = [
  { id: 'pace', title: 'Change the pace', hint: 'Your people live on their own. Try 3×, 10× or 100× (keys 1–4); Space pauses.', touchHint: 'Your people live on their own. Try 3×, 10× or 100×; Pause stops time.' },
  { id: 'follow', title: 'Follow someone', hint: 'Click a person on the map, then Follow (or press F). Esc zooms back out.', touchHint: 'Tap a person on the map, then Follow. Stop, or the Camp button, zooms back out.' },
  { id: 'answer', title: 'Answer a prayer', hint: 'When someone glows gold, they are praying. Press Answer on their card, or in the Spirit panel.' },
  { id: 'story', title: 'Read a life story', hint: "Select anyone and open the Story tab: their life, as it really happened." },
  { id: 'prophet', title: 'Raise a prophet', hint: `Answered prayers build belief. When someone reaches ${PROPHET_MIN_BELIEF}, they will speak for you.` },
]

/** Steps the world itself shows are done (the rest are recorded when the player does them). */
export function stepsShownByWorld(state: WorldState): StepId[] {
  const out: StepId[] = []
  if (state.spirit.counters.answered > 0) out.push('answer')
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
  rivalry: "Quarrels can harden into feuds. Open someone's Story to see who they love and who they can't stand.",
  cameOfAge: 'Children grow into workers: foragers, builders and explorers.',
  goalReached: 'Tribe goals are how your power grows: each one reached unlocks an omen or grants faith.',
  ageReached: 'Each age brings new goals and lets the spirit hold more faith. Open Tribe goals to see them.',
  tribeLost: 'A people can vanish from the island. Those still living remember them.',
  tribeLapsed: 'A tribe that follows you must be tended: answer their sick, or their belief fades and they drift away. Win them back as before.',
  tribeDwindling: 'Other tribes have no spirit to heal them. Open Other tribes: each sick person there has a Heal button.',
  tribeTurned: 'A whole tribe now believes in you. Their faith joins yours; keep tending them, and win the others the same way.',
  joinedTribe: 'Love crosses borders: when one of your people and someone from another tribe fall for each other, the newcomer joins your tribe. They don’t know your spirit yet, so their belief starts low.',
  tribeMet: 'Other tribes live on this land. They gather, build and grow like yours, but they follow their own gods. Find them in Other tribes, beside the Spirit.',
  goalMissed: 'Some goals are judged on one day (the first of winter or of spring). Missed ones stay open: they are judged again next time.',
}
