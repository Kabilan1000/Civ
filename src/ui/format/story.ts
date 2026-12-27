// Life stories (overhaul O1). Turns a person's life log (schema v14) and the
// facts that were always stored (birth, parents, partner, children, death)
// into readable lines. Pure and testable: every sentence comes from a
// recorded value; nothing is guessed, and causes are named only where the
// simulation recorded one.

import { ageYears, getPersonName, isListedCitizen, kinOf, oldAgeHazardPermille, type Citizen, type LifeEntry, type WorldState } from '../../sim/index.ts'
import { formatDate } from './calendar.ts'
import { OMEN_TEXT, PRAYER_TEXT } from './text.ts'

/** A piece of a story sentence: text, or a person (shown as a link while they are still listed). */
export type StoryPart = string | { id: number; name: string; listed: boolean }
export type StoryTone = 'joy' | 'sorrow' | 'neutral'

export interface StoryLine {
  tick: number
  date: string
  parts: StoryPart[]
  tone: StoryTone
}

export interface LifeStory {
  lines: StoryLine[]
  /** For the dead: the recorded circumstances of their death ("Why?"); null while alive. */
  why: string[] | null
  /** True when the life began before life logs existed (an upgraded save): earlier events were never recorded. */
  partial: boolean
}

const ROLE = { forager: 'foraging', builder: 'building', explorer: 'exploring' } as const
const CAUSE = { starvation: 'starvation', exhaustion: 'exhaustion', oldAge: 'old age', illness: 'illness' } as const
const LOST = { partner: 'their partner', parent: 'a parent', child: 'a child' } as const

function person(state: WorldState, id: number): StoryPart {
  return { id, name: getPersonName(state, id), listed: isListedCitizen(state, id) }
}

function line(e: LifeEntry, parts: StoryPart[], tone: StoryTone = 'neutral'): StoryLine {
  return { tick: e.tick, date: formatDate(e.tick), parts, tone }
}

function entryLine(state: WorldState, c: Citizen, e: LifeEntry): StoryLine | null {
  const o = (i: number) => person(state, e.otherIds![i]!)
  switch (e.kind) {
    case 'arrived':
      return line(e, ["Arrived on the island with the first band."])
    case 'born':
      return line(e, ['Born to ', o(0), ' and ', o(1), e.data?.blessed === 1 ? ', and born blessed.' : '.'], 'joy')
    case 'childBorn':
      return line(e, ['A child was born: ', o(0), ', with ', o(1), '.'], 'joy')
    case 'cameOfAge':
      return line(e, [`Came of age at ${e.data?.age ?? ageYears(c, e.tick)} and took up ${ROLE[(e.data?.role as keyof typeof ROLE) ?? c.role] ?? 'work'}.`])
    case 'visited': {
      // V2, playtest 10: a visit across a border is a story in both lives.
      const tribeName = (id: number) => state.tribes.find((t) => t.id === id)?.name ?? 'other'
      const where = Number(e.data?.tribe ?? 0)
      if (e.data?.hosted === 1) return line(e, ['Welcomed ', o(0), where === 0 ? ` of the ${tribeName(state.citizens.find((x) => x.id === e.otherIds![0])?.tribe ?? 0)} tribe` : '', ' to the camp, and sat by the fire with them.'], 'joy')
      const camp = where === 0 ? 'your people’s camp' : `the camp of the ${tribeName(where)} tribe`
      return e.otherIds?.length ? line(e, [`Walked to ${camp} and met `, o(0), '.'], 'joy') : line(e, [`Walked to ${camp}.`])
    }
    case 'partnered':
      return line(e, ['Became partners with ', o(0), '.'], 'joy')
    case 'friendship':
      return line(e, ['Became close friends with ', o(0), '.'], 'joy')
    case 'rivalry':
      return line(e, ['Fell out with ', o(0), ': they became rivals.'], 'sorrow')
    case 'roleChanged':
      return line(e, ['Took up exploring: the village had no explorer.'])
    case 'movedIn':
      return line(e, ['Moved into a newly built home.'], 'joy')
    case 'discovered': {
      const tiles = Number(e.data?.tiles ?? 0)
      const surveys = Number(e.data?.surveys ?? 1)
      const until = Number(e.data?.until ?? e.tick)
      const span = until > e.tick ? ` (until ${formatDate(until)})` : ''
      return line(e, [`Mapped ${tiles} new tile${tiles === 1 ? '' : 's'} of the island on ${surveys} survey trip${surveys === 1 ? '' : 's'}${span}.`])
    }
    case 'lost': {
      const rel = (e.data?.relation as keyof typeof LOST) ?? 'partner'
      return line(e, [`Lost ${LOST[rel] ?? 'someone close'}, `, o(0), '.'], 'sorrow')
    }
    case 'died': {
      const cause = (e.data?.cause as keyof typeof CAUSE) ?? c.deathCause ?? 'starvation'
      return line(e, [`Died of ${CAUSE[cause]} at ${e.data?.age ?? ageYears(c, e.tick)}.`], 'sorrow')
    }
    case 'prophet':
      return line(e, ['Became the spirit\'s prophet: the one who speaks for it.'], 'joy')
    case 'blessed': {
      const omen = OMEN_TEXT[String(e.data?.omen)] ?? 'an omen'
      return line(e, [e.data?.misread === 1 ? `The spirit sent ${omen} upon them, but the prophet misread the sign.` : `The spirit sent ${omen} upon them.`], 'joy')
    }
    case 'passedOver':
      return line(e, ['Prayed, but the spirit answered ', o(0), ' instead.'], 'sorrow')
    case 'answered': {
      const asked = PRAYER_TEXT[String(e.data?.kind)] ?? ''
      const omen = OMEN_TEXT[String(e.data?.omen)] ?? 'an omen'
      return line(e, [`Prayed ${asked}, and the prayer was answered with ${omen}${e.data?.misread === 1 ? ', though no one credited the spirit' : ''}.`], 'joy')
    }
    default:
      return null
  }
}

/** The recorded circumstances of a death — facts only, never a claimed cause beyond the recorded one. */
function whyLines(state: WorldState, c: Citizen): string[] {
  const e = c.life.findLast((x) => x.kind === 'died')
  const age = ageYears(c, c.diedTick ?? state.tick)
  const out: string[] = []
  const cause = c.deathCause
  if (cause === 'oldAge') {
    const profile = state.population.profile
    const chance = oldAgeHazardPermille(age, profile)
    out.push(
      `Old age: from ${profile.elderAge}, each birthday carries a rising chance of death; at ${age} it was ${chance >= 1000 ? 'certain' : `${(chance / 10).toFixed(chance % 10 ? 1 : 0)}%`}.`,
    )
  } else if (cause === 'starvation') {
    out.push('Starvation: their health ran out while they had nothing left to eat (satiety had reached 0).')
  } else if (cause === 'exhaustion') {
    out.push('Exhaustion: their health ran out after going too long without rest.')
  } else if (cause === 'illness') {
    out.push('Illness: they fell ill and their health ran out before it passed. Healing would have ended it.')
  }
  if (e?.data && typeof e.data.food === 'number') {
    const living = Number(e.data.living)
    out.push(
      `That day the village had ${e.data.food} food in store for ${living} ${living === 1 ? 'person' : 'people'}, and ${e.data.bearing} fruiting berry bushes on known land.`,
    )
  } else {
    out.push('The village on that day was not recorded (this death happened before life stories existed).')
  }
  return out
}

/** The life story of a person still in `state.citizens` (living, or recently dead). */
export function lifeStory(state: WorldState, c: Citizen): LifeStory {
  const lines: StoryLine[] = []
  const first = c.life[0]
  // A rival tribe's founders have no arrival entry (the founding event names only your own band): not a partial life.
  const rivalFounder = c.tribe !== 0 && c.parentIds === null
  const partial = !rivalFounder && (!first || (first.kind !== 'arrived' && first.kind !== 'born'))
  if (rivalFounder && first?.kind !== 'arrived') {
    const tribe = state.tribes.find((t) => t.id === c.tribe)
    lines.push({ tick: c.bornTick, date: formatDate(0), parts: [`One of the founders of the ${tribe?.name ?? 'other'} tribe.`], tone: 'neutral' })
  }
  if (partial) {
    // Facts stored since Population V1, for lives that began before life logs.
    if (c.parentIds) {
      const e: LifeEntry = { tick: c.bornTick, kind: 'born', otherIds: c.parentIds }
      lines.push(line(e, ['Born to ', person(state, c.parentIds[0]), ' and ', person(state, c.parentIds[1]), '.'], 'joy'))
    } else {
      lines.push({ tick: c.bornTick, date: formatDate(Math.max(0, c.bornTick)), parts: ['One of the first band to settle the island.'], tone: 'neutral' })
    }
  }
  // A bond told once: the same friendship (or rivalry) recorded again after it lapsed and returned — or a
  // friendship with someone already their partner — adds nothing to the story (a playtest saw it 4 times).
  const told = new Set<string>()
  for (const e of c.life) {
    if (e.kind === 'friendship' || e.kind === 'rivalry' || e.kind === 'partnered') {
      const key = `${e.kind}:${e.otherIds?.[0]}`
      if (told.has(key) || (e.kind === 'friendship' && told.has(`partnered:${e.otherIds?.[0]}`))) continue
      // Family are not "new friends" (playtest 10: "Asha became close friends with Gala", her mother).
      const other = e.kind === 'friendship' ? state.citizens.find((x) => x.id === e.otherIds?.[0]) : undefined
      if (other && kinOf(c, other) !== null) continue
      told.add(key)
    }
    // Said once (playtest 11): an answered prayer already names the omen sent that moment, and a second new home
    // tells nothing the first didn't.
    if (e.kind === 'blessed' && c.life.some((x) => x.kind === 'answered' && x.tick === e.tick)) continue
    if (e.kind === 'movedIn') {
      if (told.has('movedIn')) continue
      told.add('movedIn')
    }
    const l = entryLine(state, c, e)
    if (l) lines.push(l)
  }
  if (!c.alive && !c.life.some((e) => e.kind === 'died') && c.diedTick !== null) {
    const e: LifeEntry = { tick: c.diedTick, kind: 'died', data: { cause: c.deathCause ?? 'starvation', age: ageYears(c, c.diedTick) } }
    lines.push(entryLine(state, c, e)!)
  }
  return { lines, why: c.alive ? null : whyLines(state, c), partial }
}
