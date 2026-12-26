// "Why are they doing that?" in one plain sentence (O2 redesign, from the
// first playtest). Built only from the person's real task and needs.

import { dayPhaseAt, isChild, PRAY_ENERGY_BELOW, PRAY_SATIETY_BELOW, type Citizen, type WorldState } from '../../sim/index.ts'

export function whyNow(state: WorldState, c: Citizen): string {
  if (!c.alive) return 'At rest forever.'
  const t = c.task
  const sat = Math.round(c.needs.satiety)
  const en = Math.round(c.needs.energy)
  const soc = Math.round(c.needs.social)
  const hungry = sat < PRAY_SATIETY_BELOW
  const tired = en < PRAY_ENERGY_BELOW
  if (!t) return 'Deciding what to do next.'
  const other = t.targetId === null ? undefined : state.citizens.find((x) => x.id === t.targetId && x.alive)
  switch (t.kind) {
    case 'eat':
      if (t.phase === 'eat') return hungry ? `Eating: hungry (satiety ${sat}).` : `Eating their fill (satiety ${sat}).`
      return `Going to eat: ${hungry ? 'hungry' : 'peckish'} (satiety ${sat}).`
    case 'rest':
      if (t.phase !== 'sleep') return tired ? `Going to rest: tired (energy ${en}).` : `Going home to rest (energy ${en}).`
      if (tired) return `Sleeping: worn out (energy ${en}).`
      return dayPhaseAt(state.tick) === 'night' ? 'Sleeping through the night.' : `Resting (energy ${en}).`
    case 'forage':
      return hungry
        ? `Picking berries: hungry (satiety ${sat}).`
        : `Gathering berries for the village: ${state.stockpile.food} food in store.`
    case 'chop':
      return `Chopping wood for building: ${state.stockpile.wood} wood in store.`
    case 'deliver': {
      const load = c.carrying
      if (!load) return 'Heading back to camp.'
      return load.kind === 'berries'
        ? `Bringing ${load.amount} ${load.amount === 1 ? 'berry' : 'berries'} back to camp.`
        : `Carrying ${load.amount} wood back to camp.`
    }
    case 'build':
      return 'Building a shelter: the village needs more homes.'
    case 'share':
      return other ? `Sharing food with ${other.name}, who is hungry.` : 'Sharing food with someone hungry.'
    case 'socialize':
      return other ? `Talking with ${other.name}${soc < 40 ? `: lonely (social ${soc})` : ''}.` : `Looking for company${soc < 40 ? `: lonely (social ${soc})` : ''}.`
    case 'explore':
      return 'Exploring: mapping the island and checking land not seen for a while.'
    case 'wander':
      return isChild(state, c) ? 'Playing near the campfire.' : 'Wandering: nothing pressing to do.'
    case 'visit': {
      const fire = t.targetId === null ? undefined : state.structures.find((s) => s.id === t.targetId)
      const host = fire === undefined ? undefined : fire.tribe === 0 ? 'your people' : `the ${state.tribes.find((x) => x.id === fire.tribe)?.name ?? 'other'} tribe`
      return `Visiting ${host ?? 'another tribe'}${c.personality.curiosity >= 0.5 ? ': curious about strangers, and glad of new company.' : ': glad of new company.'}`
    }
    case 'idle':
      return 'Waiting.'
  }
}
