// Drama (playtest 13, Priya: "the best story was one the game never told her"): the relationships the simulation
// already holds, said as story. Pure, read-only, and only from live state and real memories — nothing invented.

import { affinityOf, isChild, type Citizen, type SimEvent, type WorldState } from '../../sim/index.ts'
import { formatDate } from './calendar.ts'

/** Fond of someone: at least this much feeling… */
export const FOND = 40
/** …and unrequited when the other feels at least this much less. */
export const UNREQUITED_GAP = 25
/** At odds: feeling at or below this. */
export const AT_ODDS = -20
/** Close: both feel at least this. */
export const CLOSE = 60

const alive = (state: WorldState, id: number | undefined) => (id === undefined ? undefined : state.citizens.find((c) => c.id === id && c.alive))

/** On new partners: someone else who had feelings for one of them, unreturned. Highest feeling first; ties by id. */
export function heartbreak(state: WorldState, e: SimEvent): { who: Citizen; loved: Citizen; chose: Citizen } | null {
  const a = alive(state, e.citizenIds[0])
  const b = alive(state, e.citizenIds[1])
  if (!a || !b) return null
  let best: { who: Citizen; loved: Citizen; chose: Citizen; f: number } | null = null
  for (const c of state.citizens) {
    if (!c.alive || c === a || c === b || isChild(state, c)) continue
    for (const [loved, chose] of [[a, b], [b, a]] as const) {
      const f = affinityOf(c, loved.id)
      if (f >= FOND && affinityOf(loved, c.id) <= f - UNREQUITED_GAP && (!best || f > best.f)) best = { who: c, loved, chose, f }
    }
  }
  return best && { who: best.who, loved: best.loved, chose: best.chose }
}

export function heartbreakText(state: WorldState, e: SimEvent): string | null {
  const h = heartbreak(state, e)
  return h ? `${h.who.name} had feelings for ${h.loved.name}, who chose ${h.chose.name}.` : null
}

/** What this person feels now, as a few short lines: an unreturned fondness, a feud, a closest bond. */
export function feelings(state: WorldState, c: Citizen): string[] {
  const out: string[] = []
  const others = state.citizens.filter((o) => o.alive && o.id !== c.id)
  const by = (score: (o: Citizen) => number) => others.reduce<Citizen | null>((best, o) => (!best || score(o) > score(best) ? o : best), null)
  const crush = by((o) => (o.id === c.partnerId ? -999 : affinityOf(c, o.id) >= FOND && affinityOf(o, c.id) <= affinityOf(c, o.id) - UNREQUITED_GAP ? affinityOf(c, o.id) : -999))
  if (crush && crush.id !== c.partnerId && affinityOf(c, crush.id) >= FOND && affinityOf(crush, c.id) <= affinityOf(c, crush.id) - UNREQUITED_GAP) {
    out.push(`Fond of ${crush.name}, who does not feel the same${crush.partnerId !== null ? ' and has a partner' : ''}.`)
  }
  const foe = by((o) => -Math.min(affinityOf(c, o.id), affinityOf(o, c.id)))
  if (foe && Math.min(affinityOf(c, foe.id), affinityOf(foe, c.id)) <= AT_ODDS) out.push(`At odds with ${foe.name}.`)
  const friend = by((o) => (o.id === c.partnerId ? -999 : Math.min(affinityOf(c, o.id), affinityOf(o, c.id))))
  if (friend && friend.id !== c.partnerId && Math.min(affinityOf(c, friend.id), affinityOf(friend, c.id)) >= CLOSE) out.push(`Closest to ${friend.name}.`)
  return out
}

/** Recent quarrels from their own memories, newest first, and whether they have made up since. */
export function quarrels(state: WorldState, c: Citizen, limit = 3): string[] {
  const seen = new Set<number>()
  const out: string[] = []
  for (let i = c.memories.length - 1; i >= 0 && out.length < limit; i--) {
    const m = c.memories[i]!
    if (m.kind !== 'argument' || m.subjectId === undefined || seen.has(m.subjectId)) continue
    seen.add(m.subjectId)
    const o = state.citizens.find((x) => x.id === m.subjectId)
    if (!o) continue
    const mended = o.alive && Math.min(affinityOf(c, o.id), affinityOf(o, c.id)) > 20
    out.push(`${formatDate(m.tick)}: argued with ${o.name}${mended ? ', and they have made up since' : ''}.`)
  }
  return out
}
