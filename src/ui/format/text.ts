// Presentation text for simulation data (CLAUDE.md rule 10: the sim stores
// structured data; wording lives here). Every sentence is built only from
// fields that exist in the stored event / memory / decision record.

import {
  AGES,
  FORECAST_FAMINE_RATIO_PERMILLE,
  GOAL_HEALER,
  GOAL_PEACE,
  SWITCH_MARGIN,
  dayNumberAt,
  minuteOfDayAt,
  type ActionKind,
  type DecisionExplanation,
  type EventCategory,
  type GoalId,
  type MemoryKind,
  type SimEvent,
} from '../../sim/index.ts'

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * "Day 3 · 14:30" for a tick. Days begin at dawn (06:00), so times after
 * midnight still belong to the same day; they are labelled "that night" so
 * that "Day 6 · 00:48 (that night)" reads as later than "Day 6 · 22:42".
 */
export function formatTick(tick: number): string {
  const m = minuteOfDayAt(tick)
  const late = m < 6 * 60 ? ' (that night)' : ''
  return `Day ${dayNumberAt(tick)} · ${pad(Math.floor(m / 60))}:${pad(m % 60)}${late}`
}

export const DAY_BOUNDARY_HINT = 'Days begin at dawn (06:00). Times after midnight still belong to the same day.'

export const ACTION_LABELS: Record<ActionKind, string> = {
  eat: 'Eat',
  forage: 'Forage berries',
  chop: 'Collect wood',
  deliver: 'Deliver to camp',
  share: 'Share food',
  build: 'Build shelter',
  rest: 'Rest',
  socialize: 'Socialize',
  explore: 'Explore',
  wander: 'Wander',
  visit: 'Visit another tribe',
  idle: 'Idle',
}

export const PHASE_LABELS: Record<string, string> = {
  moveTo: 'walking',
  gather: 'gathering',
  deposit: 'depositing',
  eat: 'eating',
  sleep: 'sleeping',
  linger: 'lingering',
  fetch: 'fetching wood',
  supply: 'supplying the site',
  construct: 'constructing',
  talk: 'talking',
  listen: 'listening',
  give: 'handing over food',
  survey: 'surveying',
}

export const MEMORY_LABELS: Record<MemoryKind, string> = {
  foundResource: 'Gathered here',
  resourceDepleted: 'Emptied a source',
  chat: 'Chatted',
  argument: 'Argued',
  receivedFood: 'Received food',
  gaveFood: 'Gave food',
  builtShelter: 'Finished a shelter',
  sawDeath: 'Saw a death',
  discovered: 'Discovered land',
  childBorn: 'Had a child',
  partnered: 'Found a partner',
  visited: 'Visited another tribe',
}

export const CATEGORY_LABELS: Record<EventCategory, string> = {
  social: 'Social',
  family: 'Family',
  construction: 'Building',
  exploration: 'Exploration',
  survival: 'Survival',
  time: 'Time',
  faith: 'Faith',
}

/** Text with citizen references kept as data, so the UI can make names clickable. */
export type Segment = string | { citizenId: number; name: string }

/** Goal titles and the spirit's natures (schema v17), for event text. */
export const GOAL_TEXT: Record<GoalId, string> = {
  oneIsland: 'every other tribe on the island follows you',
  firstAnswer: "the tribe's first prayer answered",
  prophet: 'a prophet has risen',
  firstBirth: 'the first child born on the island',
  homes: 'everyone has a home',
  healed: 'someone the tribe prayed for was healed',
  stores: 'the tribe went into winter well stocked',
  grow16: 'sixteen people',
  healer: `${GOAL_HEALER} people healed`,
  hardWinter: 'twenty people through a winter without a hard death',
  grow24: 'twenty-four people',
  bornBlessed: 'a child born blessed',
  cameOfAge: 'a child of the island comes of age',
  thirdGeneration: 'a child of the island has a child of their own',
  grow28: 'twenty-eight people',
  peacemaker: `peace made ${GOAL_PEACE} times`,
  faithful: "the tribe's belief reaches 60",
}
export const OMEN_NAME: Record<string, string> = { dream: 'Dream', calm: 'Calm', healing: 'Healing', plenty: 'Plenty', rain: 'Rain', blessing: 'Blessing', grove: 'Grove', wildwood: 'Wildwood', sign: 'Great Sign' }
export const DOMAIN_TEXT: Record<string, string> = { harvest: 'the Harvest', healing: 'Healing', harmony: 'Harmony' }

/** What a prayer asks for, and the omens' names (O2 Faith). */
export const PRAYER_TEXT: Record<string, string> = {
  hunger: 'for food',
  sickness: 'to be healed',
  weariness: 'for rest',
  quarrel: 'for peace',
  child: 'for a child',
  fear: 'for courage',
}
export const OMEN_TEXT: Record<string, string> = {
  dream: 'a restful dream',
  calm: 'calm',
  healing: 'healing',
  plenty: 'plenty',
  rain: 'rain',
  blessing: 'a blessing',
  grove: 'a grove',
  wildwood: 'a wildwood',
  sign: 'a great sign',
}

export function describeEvent(e: SimEvent, nameOf: (id: number) => string): Segment[] {
  const who = (i: number): Segment => {
    const id = e.citizenIds[i]
    return id === undefined ? 'someone' : { citizenId: id, name: nameOf(id) }
  }
  const d = e.data ?? {}
  switch (e.kind) {
    case 'worldCreated':
      return [`The village was founded with ${e.citizenIds.length} citizens (seed “${String(d.seed ?? '')}”).`]
    case 'dayStarted':
      return [`Day ${String(d.day ?? dayNumberAt(e.tick))} begins.`]
    case 'shelterStarted':
      return ['A shelter site was planned.']
    case 'shelterCompleted':
      return ['A shelter was completed.']
    case 'shelterAbandoned':
      return [`An unfinished shelter was abandoned; ${String(d.woodRefunded ?? 0)} wood returned to the stockpile.`]
    case 'movedIn':
      return [who(0), ' moved into a shelter.']
    case 'chat':
      return [who(0), ' and ', who(1), ' chatted.']
    case 'argument':
      return [who(0), ' and ', who(1), ' argued.']
    case 'sharedFood':
      return [who(0), ` shared ${Number(d.units ?? 0)} ${Number(d.units) === 1 ? 'berry' : 'berries'} with `, who(1), '.']
    case 'friendship':
      return [who(0), ' now counts ', who(1), ' as a friend.']
    case 'rivalry':
      return [who(0), ' now resents ', who(1), '.']
    case 'discovered':
      return [who(0), ` explored ${String(d.tiles ?? '')} new tiles.`]
    case 'legacy':
      return ['Every goal is reached. The island remembers its spirit: your story with these people is complete, and theirs goes on.']
    case 'tribeDwindling':
      return ['The ', String(d.name ?? ''), ' tribe is dying out: only ', String(d.people ?? ''), ' are left. Heal their sick, or they will be gone.']
    case 'tribeLost':
      return ['The last of the ', String(d.name ?? ''), ' tribe is gone. Their camp stands empty.']
    case 'tribeTurned':
      return ['The ', String(d.name ?? ''), ' tribe turns to you. They have seen enough of your miracles: their belief now feeds your faith.']
    case 'visited':
      return Number(d.tribe) === 0
        ? [who(0), ' comes to visit your camp', ...(e.citizenIds[1] !== undefined ? [', and ', who(1), ' goes to greet them.'] : ['.'])]
        : [who(0), ' visits the camp of the ', String(d.name ?? ''), ' tribe', ...(e.citizenIds[1] !== undefined ? [' and sits down with ', who(1), '.'] : ['.'])]
    case 'joinedTribe':
      return Number(d.to) === 0
        ? [who(0), ' of the ', String(d.name ?? ''), ' tribe leaves their people for love of ', who(1), ', and joins yours.']
        : [who(0), ' leaves for love of ', who(1), ' and joins another tribe.']
    case 'tribeMet':
      return e.citizenIds.length > 0
        ? ['Your people have found another tribe: the ', String(d.name ?? ''), ' tribe. ', who(0), ' is one of them. They follow their own gods.']
        : ['Your people have found the camp of another tribe: the ', String(d.name ?? ''), ' tribe. They follow their own gods.']
    case 'starving':
      return [who(0), ' is starving.']
    case 'died': {
      const age = d.age === undefined ? '' : Number(d.age) === 0 ? ' as a baby' : ` at ${String(d.age)}`
      if (d.cause === 'oldAge') return [who(0), ` died of old age${age}.`]
      return [who(0), ` died of ${String(d.cause ?? 'unknown causes')}${age}.`]
    }
    case 'born':
      return [who(0), ' was born to ', who(1), ' and ', who(2), '.']
    case 'cameOfAge':
      return [who(0), ` came of age (${String(d.age ?? '')}) and became a ${String(d.role ?? 'worker')}.`]
    case 'partnered':
      return [who(0), ' and ', who(1), ' became partners.']
    case 'roleChanged':
      return [who(0), ` took up exploring: the village had no explorer.`]
    case 'prayed': {
      const n = Number(d.count ?? 0)
      if (d.scope === 'tribe') {
        if (d.kind === 'hunger')
          return n === 0
            ? ['The tribe prays for food: little is left in the stores or on the bushes, and winter is not over.']
            : n === 1
              ? ['The tribe prays for ', who(0), ', who is hungry.']
              : [`The tribe prays for food: ${n} are hungry, `, who(0), ' most of all.']
        if (d.kind === 'sickness') return n > 1 ? [`The tribe prays for the sick: ${n} are ill, `, who(0), ' worst of all.'] : ['The tribe prays for ', who(0), ', who is sick.']
        if (d.kind === 'quarrel') return [`The tribe prays for peace: ${n} quarrels split the band, among them `, who(0), ' and ', who(1), '.']
        if (d.kind === 'fear') return ['The tribe prays for courage: they have met strangers who follow other gods, and they are afraid.']
        return [`The tribe prays ${PRAYER_TEXT[String(d.kind)] ?? 'to the spirit'}.`]
      }
      const selfRelay = d.prophet !== undefined && Number(d.prophet) === e.citizenIds[0] && d.dilemma !== 1
      if (selfRelay) {
        // The prophet's own need (a playtest: "Vale brings you Vale's prayer").
        const own = { citizenId: Number(d.prophet), name: nameOf(Number(d.prophet)) }
        if (d.kind === 'quarrel') return [own, ', your prophet, prays for peace with ', who(1), '.']
        if (d.kind === 'child') return [own, ', your prophet, and ', who(1), ' wish for a child.']
        return [own, `, your prophet, prays ${PRAYER_TEXT[String(d.kind)] ?? 'to the spirit'}.`]
      }
      const relay = d.prophet === undefined ? [] : [{ citizenId: Number(d.prophet), name: nameOf(Number(d.prophet)) }, d.dilemma === 1 ? ', your prophet, brings you two prayers — you can answer only one. One is ' : ', your prophet, brings you ']
      if (d.kind === 'quarrel') return [...relay, who(0), relay.length ? "'s prayer for peace with " : ' prayed for peace with ', who(1), '.']
      if (d.kind === 'child') return [...relay, who(0), ' and ', who(1), relay.length ? "'s wish for a child." : ' wish for a child.']
      return [...relay, who(0), relay.length ? `'s prayer ${PRAYER_TEXT[String(d.kind)] ?? ''}.` : ` prayed ${PRAYER_TEXT[String(d.kind)] ?? 'to the spirit'}.`]
    }
    case 'prayerAnswered':
      if (d.scope === 'tribe') {
        return d.misread === 1
          ? [`The tribe's prayer was answered by ${OMEN_TEXT[String(d.omen)] ?? 'an omen'} — but the prophet misread the sign, and no one thanked the spirit.`]
          : [`The tribe's prayer was answered by ${OMEN_TEXT[String(d.omen)] ?? 'an omen'}. Their faith grows.`]
      }
      return d.misread === 1
        ? [who(0), `'s prayer was answered by ${OMEN_TEXT[String(d.omen)] ?? 'an omen'} — but the prophet misread the sign, and no one thanked the spirit.`]
        : [who(0), `'s prayer was answered by ${OMEN_TEXT[String(d.omen)] ?? 'an omen'}.`]
    case 'tribeLapsed':
      return [`The ${String(d.name)} tribe has drifted away: their belief in you faded, and they no longer follow you.`]
    case 'prayerComforted':
      if (d.scope === 'tribe') return [`You comforted the tribe's prayer ${PRAYER_TEXT[String(d.kind)] ?? ''}: they feel heard, but the hardship goes on.`]
      return ['You comforted ', who(0), `'s prayer ${PRAYER_TEXT[String(d.kind)] ?? ''}: they feel heard, but the hardship goes on.`]
    case 'prayerFaded':
      if (d.declined === 1) {
        if (d.kind === 'child') return [who(0), ' and ', who(1), "'s wish passes for now."]
        if (d.scope === 'tribe') return [`You let the tribe's prayer ${PRAYER_TEXT[String(d.kind)] ?? ''} pass; their faith wavers.`]
        return ['You let ', who(0), `'s prayer ${PRAYER_TEXT[String(d.kind)] ?? ''} pass; their faith wavers.`]
      }
      if (d.scope === 'tribe') return [`The tribe's prayer ${PRAYER_TEXT[String(d.kind)] ?? ''} went unanswered; their faith wavers.`]
      return [who(0), `'s prayer ${PRAYER_TEXT[String(d.kind)] ?? ''} went unanswered; their faith wavers.`]
    case 'omen': {
      const name = OMEN_TEXT[String(d.omen)] ?? 'an omen'
      const target = e.citizenIds.length ? [' upon ', who(0)] : []
      return [`The spirit sent ${name}`, ...target, d.misread === 1 ? ' — the prophet misread it.' : '.']
    }
    case 'prophetChosen':
      return [who(0), ' now speaks for the spirit: the band has a prophet.']
    case 'goalReached':
      return [`A tribe goal is reached: ${GOAL_TEXT[String(d.goal) as GoalId] ?? String(d.goal)}.${d.unlock ? ` A new omen: ${OMEN_NAME[String(d.unlock)] ?? String(d.unlock)}.` : ''}${d.faith ? ` +${String(d.faith)} faith.` : ''}${d.vessel ? ` The spirit can hold ${String(d.vessel)} more faith.` : ''}`]
    case 'ageReached': {
      const age = Number(d.age ?? 0)
      if (age >= 5) return ['All four ages are complete: the island has a people, and a legacy.']
      return [`A new age begins: Age ${age}, ${AGES[age as 1 | 2 | 3 | 4] ?? ''}. New goals are open, and the spirit can hold more faith.${age === 3 ? ' A new omen: the Great Sign, seen across the whole island.' : ''}`]
    }
    case 'goalMissed': {
      const have = Number(d.have ?? 0)
      const need = Number(d.need ?? 0)
      if (d.goal === 'stores') return [`Winter came with ${have} food stored, short of the ${need} the goal asked. It will be judged again next winter.`]
      if (d.goal === 'hardWinter')
        return d.lost
          ? [`Spring came: ${String(d.lost)} of your people died this winter (not of old age), so the goal of bringing ${need} people safely through was missed. Next winter, try again.`]
          : [`Spring came with ${have} people, short of the ${need} the goal asked to bring safely through the winter. Next winter, try again.`]
      return [`A tribe goal was missed this time: ${GOAL_TEXT[String(d.goal) as GoalId] ?? String(d.goal)} (${have} of ${need}).`]
    }
    case 'domainChosen':
      return [`The spirit chose its nature: ${DOMAIN_TEXT[String(d.domain)] ?? String(d.domain)}.`]
    case 'winterForecast': {
      const food = Number(d.food ?? 0)
      const need = Number(d.need ?? 0)
      const remedy = `store food now${d.rain === 1 ? ', or send Rain when it comes' : ' while the bushes still bear'}`
      if (food >= need) return [`Winter is a few days off. With ${food} food stored and on the bushes, the tribe has enough to see it through (about ${need} needed).`]
      if (food * 1000 >= FORECAST_FAMINE_RATIO_PERMILLE * need)
        return [`Winter is a few days off, and it will be lean: ${food} food stored and on the bushes, about ${need} needed. Some will go hungry — ${remedy}.`]
      return [`Famine is coming. Winter is a few days off with ${food} food stored and on the bushes, and about ${need} needed. Without help people will starve — ${remedy}.`]
    }
    case 'passedOver':
      return ['The spirit answered ', who(1), ' and passed ', who(0), ' over. They feel it, and turn from the spirit for a day.']
    case 'fellIll':
      return e.citizenIds.length > 1 ? [who(0), ' caught the illness from ', who(1), '.'] : [who(0), ' fell ill.']
    case 'recovered':
      return [who(0), ' recovered from their illness.']
  }
}

export function segmentsToText(segments: Segment[]): string {
  return segments.map((s) => (typeof s === 'string' ? s : s.name)).join('')
}

const score = (x: number) => x.toFixed(2)

/** Sentences explaining the latest recorded decision. Only recorded facts are used. */
export function explainText(x: DecisionExplanation, nameOf: (id: number) => string = (id) => `#${id}`): string[] {
  if (x.decidedTick === null) {
    return ['No decision has been recorded yet (or this world was loaded from an older save).']
  }
  const lines: string[] = []
  if (x.chosen) {
    const next = x.runnerUp ? `; next best was ${ACTION_LABELS[x.runnerUp.kind]} (${score(x.runnerUp.score)})` : ''
    lines.push(`At ${formatTick(x.decidedTick)}, ${ACTION_LABELS[x.chosen.kind]} scored highest (${score(x.chosen.score)})${next}.`)
  } else {
    lines.push(`At ${formatTick(x.decidedTick)}, no action scored above zero.`)
  }
  if (x.recruited) {
    const by = x.recruitedBy ? nameOf(x.recruitedBy.id) : 'someone'
    lines.push(`Right now they are listening to ${by}, who started the conversation.`)
  } else if (x.persisted && x.current) {
    lines.push(
      `They are still doing ${ACTION_LABELS[x.current]} (scored ${score(x.currentScore ?? 0)}): a running task is kept unless an alternative scores at least ${score(SWITCH_MARGIN)} higher.`,
    )
  } else if (x.fellBack && x.current) {
    lines.push(`The top action could not be started at that moment, so they took ${ACTION_LABELS[x.current]} instead.`)
  } else if (!x.current) {
    lines.push('They have no task at the moment and will decide again shortly.')
  }
  if (x.impossible.length > 0) {
    lines.push(`Not possible or not wanted then: ${x.impossible.map((k) => ACTION_LABELS[k]).join(', ')}.`)
  }
  return lines
}
