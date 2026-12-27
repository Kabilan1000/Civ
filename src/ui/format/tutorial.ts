// The guided start. A coach points at one thing at a time and moves on only
// when the player has really done it (or pressed "Got it" on a reading step).
// The game pauses on reading steps so nobody is rushed. Pure: the component
// gathers the facts, renders the bubble and pauses the controller.

import type { WorldState } from '../../sim/index.ts'

export type TutorialStepId = 'meet' | 'now' | 'time' | 'wait' | 'petition' | 'result' | 'goal' | 'nature' | 'done'

/** What the player has done so far, as the component sees it. */
export interface TutorialFacts {
  selected: boolean
  speed: number
  paused: boolean
}

export interface TutorialStep {
  id: TutorialStepId
  title: string
  /** `touch`: a phone or tablet (no keyboard words, "tap" for "click"). */
  text: (state: WorldState, touch?: boolean) => string
  /** CSS selector of the element to spotlight (null: a bubble at the bottom of the map). */
  target: string | null
  /** Pause the game while this step shows. */
  pause: boolean
  /** Done when this holds; undefined means a reading step, done with "Got it". */
  doneWhen?: (state: WorldState, facts: TutorialFacts) => boolean
}

const openPetition = (s: WorldState) => s.spirit.prayers.some((p) => p.scope === 'tribe')

export const TUTORIAL: readonly TutorialStep[] = [
  {
    id: 'meet',
    title: 'Your people',
    text: (s, touch) =>
      `${s.citizens.filter((c) => c.alive && c.tribe === 0).length} people have just come ashore on your island. You can't command them — they live by their own choices. ${touch ? 'Tap' : 'Click'} anyone on the map to meet them.`,
    target: '.map',
    pause: true,
    doneWhen: (_s, f) => f.selected,
  },
  {
    id: 'now',
    title: 'Why they do what they do',
    text: () => 'This line says what this person is doing and why (while time is paused, they are still deciding). Their needs, mood and friendships are further down.',
    target: '.why-now',
    pause: true,
  },
  {
    id: 'time',
    title: 'Time',
    text: (_s, touch) => (touch ? 'Days pass on their own. Tap 3× to speed up, and Pause whenever you need to think.' : 'Days pass on their own. Press 3× (or the key 2) to speed up. Space pauses whenever you need to think.'),
    target: '.controls .segmented',
    pause: false,
    doneWhen: (_s, f) => f.speed >= 3 && !f.paused,
  },
  {
    id: 'wait',
    title: 'Watch over them',
    text: () =>
      'Now watch. When real hardship hits the whole tribe — sickness, hunger or quarrels — they will pray to you. The game pauses when they do.',
    target: '.spirit',
    pause: false,
    doneWhen: (s) => openPetition(s) || s.spirit.counters.answered > 0,
  },
  {
    id: 'petition',
    title: 'The tribe is praying',
    text: () =>
      "An omen is a small miracle you send. Read what they need, then press the button: it says what the omen will do and what it costs in faith (faith grows every dawn from your people's belief). You never have to answer every prayer — your people get by on their own — but answered prayers make them believe.",
    target: '.petition:not(.request)',
    pause: true,
    doneWhen: (s) => s.spirit.counters.answered > 0,
  },
  {
    id: 'result',
    title: 'You answered',
    text: () =>
      "This is exactly what your omen did. Because you answered a real prayer, everyone's belief grew. Belief is what turns into faith at dawn, so more belief means faith comes sooner.",
    target: '.last-act',
    pause: true,
  },
  {
    id: 'goal',
    title: 'Tribe goals',
    text: () =>
      'Tribe goals are how your power grows: each one reached unlocks a new omen or grants faith. The next big one: answer enough prayers and the most devoted person becomes your prophet.',
    target: '.goals-panel',
    pause: true,
  },
  {
    id: 'nature',
    title: 'What kind of spirit are you?',
    text: () => 'Choose your nature: omens of that kind cost half from now on. You choose once per island, and every choice is a good one — pick what you like.',
    target: '.domain-choice',
    pause: true,
    doneWhen: (s) => s.spirit.domain !== null,
  },
  {
    id: 'done',
    title: 'The island is yours',
    text: () =>
      'That is everything you need. Follow people, read their life stories, and keep your tribe alive and believing. Every new kind of moment explains itself the first time.',
    target: null,
    pause: false,
  },
]

export function tutorialStep(id: TutorialStepId): TutorialStep {
  return TUTORIAL.find((s) => s.id === id)!
}

/**
 * The step to show: starting from `from`, skip every step that is already
 * done (the player may act ahead of the coach — e.g. pick a nature before
 * reading about goals). Reading steps are never skipped this way.
 */
export function currentTutorialStep(from: TutorialStepId, state: WorldState, facts: TutorialFacts): TutorialStepId {
  let i = TUTORIAL.findIndex((s) => s.id === from)
  while (i < TUTORIAL.length - 1) {
    const s = TUTORIAL[i]!
    if (!s.doneWhen || !s.doneWhen(state, facts)) break
    i++
  }
  // A petition that closed unanswered (it faded, or its need passed): back to waiting for the next one.
  if (TUTORIAL[i]!.id === 'petition' && !openPetition(state) && state.spirit.counters.answered === 0) return 'wait'
  return TUTORIAL[i]!.id
}

/** The step after this one (for "Got it"). */
export function nextTutorialStep(id: TutorialStepId): TutorialStepId | null {
  const i = TUTORIAL.findIndex((s) => s.id === id)
  return i < TUTORIAL.length - 1 ? TUTORIAL[i + 1]!.id : null
}
