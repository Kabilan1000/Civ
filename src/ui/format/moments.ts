// Moments (overhaul O1): the turning points of individual lives, surfaced as
// cards as they happen. Pure selection logic; wording comes from
// describeEvent, so a card says exactly what the event feed says.

import type { SimEvent, SimEventKind } from '../../sim/index.ts'

export type MomentKind = 'born' | 'died' | 'partnered' | 'rivalry' | 'cameOfAge' | 'prayed' | 'prophetChosen' | 'goalReached' | 'goalMissed' | 'ageReached' | 'tribeMet' | 'joinedTribe' | 'tribeTurned' | 'tribeDwindling' | 'tribeLost' | 'tribeLapsed'

const MOMENTS: ReadonlySet<SimEventKind> = new Set<SimEventKind>(['born', 'died', 'partnered', 'rivalry', 'cameOfAge', 'prayed', 'prophetChosen', 'goalReached', 'goalMissed', 'ageReached', 'tribeMet', 'joinedTribe', 'tribeTurned', 'tribeDwindling', 'tribeLost', 'tribeLapsed'])

export interface Moment {
  event: SimEvent
  kind: MomentKind
  /** Who the card follows: the newborn, the deceased, the first partner, the newly grown-up. */
  subjectId: number
  title: string
}

const TITLES: Record<MomentKind, string> = {
  born: 'A birth',
  died: 'A death',
  partnered: 'New partners',
  rivalry: 'A falling-out',
  cameOfAge: 'Coming of age',
  prayed: 'A prayer',
  prophetChosen: 'A prophet',
  goalReached: 'A tribe goal',
  goalMissed: 'A goal missed',
  ageReached: 'A new age',
  tribeMet: 'Another tribe',
  joinedTribe: 'A newcomer',
  tribeTurned: 'A tribe turns to you',
  tribeDwindling: 'A tribe is dying out',
  tribeLost: 'A tribe is gone',
  tribeLapsed: 'A tribe drifts away',
}

/** Moments among `events` newer than `afterId`, oldest first, at most `limit` (the newest are kept). */
export function newMoments(events: readonly SimEvent[], afterId: number, limit = 3): Moment[] {
  const out: Moment[] = []
  for (const e of events) {
    if (e.id <= afterId || !MOMENTS.has(e.kind) || (e.citizenIds.length === 0 && e.kind !== 'goalReached' && e.kind !== 'goalMissed' && e.kind !== 'ageReached' && e.kind !== 'tribeMet' && e.kind !== 'tribeTurned' && e.kind !== 'tribeDwindling' && e.kind !== 'tribeLost' && e.kind !== 'tribeLapsed')) continue
    const kind = e.kind as MomentKind
    out.push({ event: e, kind, subjectId: e.citizenIds[0] ?? -1, title: TITLES[kind] })
  }
  return out.slice(-limit)
}

/** Should "slow down for moments" drop the speed? For births, deaths and prayers, and only when running fast. */
/** A new prayer pauses the game (the guided start promises it; a playtest saw prayers come and go at speed). */
export function pausesFor(moments: readonly Moment[], paused: boolean): boolean {
  return !paused && moments.some((m) => m.kind === 'prayed')
}

export function slowsDown(moments: readonly Moment[], speed: number, paused: boolean): boolean {
  return !paused && speed >= 10 && moments.some((m) => m.kind === 'born' || m.kind === 'died' || m.kind === 'prayed')
}
