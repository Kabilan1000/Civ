// Faith presentation (overhaul O2). Pure helpers: which omen answers a
// prayer, what each omen does, and the band's open stories — all read from
// real state, never invented.

import {
  getCampTile,
  OMENS,
  omenBlocked,
  omenUnlocked,
  PRAY_SATIETY_BELOW,
  PROPHET_MIN_BELIEF,
  toPoint,
  type OmenKind,
  type OmenTarget,
  type Prayer,
  type WorldState,
} from '../../sim/index.ts'

export const OMEN_INFO: Record<OmenKind, { name: string; does: string; target: 'person' | 'place' | 'island' }> = {
  dream: { name: 'Dream', does: 'A restful dream: +30 energy and comfort for one person.', target: 'person' },
  calm: { name: 'Calm', does: 'Eases the latest quarrel between a person and the one they argued with.', target: 'person' },
  healing: { name: 'Healing', does: '+40 health for one person.', target: 'person' },
  plenty: { name: 'Plenty', does: 'Every fruiting bush near a person (3 tiles) bears fully at once.', target: 'place' },
  rain: { name: 'Rain', does: 'Berries everywhere regrow twice as fast for a day.', target: 'island' },
}

export const OMEN_ORDER: readonly OmenKind[] = ['dream', 'calm', 'healing', 'plenty', 'rain']

export type Answer = { omen: OmenKind; target: OmenTarget; blocked: string | null }

/** The omen that would answer this prayer, aimed at the right person, and why it can't be cast now (if so). */
export function answerFor(state: WorldState, p: Prayer): Answer {
  const person = { citizenId: p.citizenId }
  const pick = (omen: OmenKind, target: OmenTarget): Answer => ({ omen, target, blocked: omenBlocked(state, omen, target) })
  switch (p.kind) {
    case 'sickness':
      return pick('healing', person)
    case 'weariness':
      return pick('dream', person)
    case 'quarrel':
      return pick('calm', person)
    case 'hunger': {
      // Plenty where they are, if it can work there; otherwise rain, once it is unlocked.
      const plenty = pick('plenty', person)
      if (!plenty.blocked || !omenUnlocked(state, 'rain')) return plenty
      const rain = pick('rain', {})
      return rain.blocked ? plenty : rain
    }
  }
}

export interface OpenStory {
  text: string
  citizenId?: number
  tone: 'warn' | 'info'
}

/** The band's unresolved threads right now, most pressing first. Prayers are listed separately. */
export function openStories(state: WorldState): OpenStory[] {
  const living = state.citizens.filter((c) => c.alive)
  const out: OpenStory[] = []
  if (living.length === 0) return [{ text: 'Nobody is left on the island.', tone: 'warn' }]
  const hungry = living.filter((c) => c.needs.satiety < PRAY_SATIETY_BELOW).length
  if (state.stockpile.food < living.length) {
    out.push({ text: `The stockpile is almost empty: ${state.stockpile.food} food for ${living.length} people.`, tone: 'warn' })
  }
  if (hungry > 0) out.push({ text: `${hungry} ${hungry === 1 ? 'person is' : 'people are'} hungry.`, tone: 'warn' })
  const camp = getCampTile(state)
  if (camp !== null) {
    const c0 = toPoint(camp, state.map.width)
    const far = living
      .filter((c) => c.task?.kind === 'explore')
      .map((c) => ({ c, d: Math.abs(c.pos.x - c0.x) + Math.abs(c.pos.y - c0.y) }))
      .filter((x) => x.d >= 14)
      .sort((a, b) => b.d - a.d)[0]
    if (far) out.push({ text: `${far.c.name} is exploring far from camp (${far.d} tiles away).`, citizenId: far.c.id, tone: 'info' })
  }
  const s = state.spirit
  const prophet = s.prophetId === null ? undefined : state.citizens.find((c) => c.id === s.prophetId && c.alive)
  if (!prophet) {
    const devout = living.reduce<(typeof living)[number] | null>((best, c) => (!best || c.belief > best.belief ? c : best), null)
    out.push({
      text: devout
        ? `No one speaks for the spirit yet. ${devout.name} believes most (${devout.belief}); a prophet needs ${PROPHET_MIN_BELIEF}.`
        : 'No one speaks for the spirit yet.',
      citizenId: devout?.id,
      tone: 'info',
    })
  }
  return out
}

/** Next omen to unlock and how much more faith must be earned for it, or null when all are unlocked. */
export function nextUnlock(state: WorldState): { omen: OmenKind; remaining: number } | null {
  for (const omen of OMEN_ORDER) {
    if (!omenUnlocked(state, omen)) return { omen, remaining: OMENS[omen].unlock - state.spirit.faithEarned }
  }
  return null
}
