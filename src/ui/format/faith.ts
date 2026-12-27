// Faith presentation (overhaul O2). Pure helpers: which omen answers a
// prayer, what each omen does, and the band's open stories — all read from
// real state, never invented.

import { personLabel } from './person.ts'
import { knownFood, getRivalTribes, TURN_LAPSE_BELIEF, affinityOf, PARTNER_AFFINITY, HEAL_ANSWERS_TRIBE_MAX_SICK, seasonAt,
  ANSWERED_BELIEF,
  COMFORT_BELIEF,
  COMFORT_COST,
  COMFORT_TRIBE_BELIEF,
  declineCost,
  getCampTile,
  GOALS,
  TRIBE_ANSWERED_BELIEF,
  WITNESS_BELIEF,
  omenBlocked,
  PRAY_ENERGY_BELOW,
  PRAY_HEALTH_BELOW,
  PRAY_SATIETY_BELOW,
  toPoint,
  type OmenKind,
  type OmenTarget,
  type Prayer,
  type SpiritAct,
  type WorldState,
} from '../../sim/index.ts'

export const OMEN_INFO: Record<OmenKind, { name: string; does: string; target: 'person' | 'place' | 'island' }> = {
  dream: { name: 'Dream', does: 'A restful dream: +30 energy and comfort for one person.', target: 'person' },
  calm: { name: 'Calm', does: 'Eases the latest quarrel between a person and the one they argued with.', target: 'person' },
  healing: { name: 'Healing', does: '+40 health for one person.', target: 'person' },
  plenty: { name: 'Plenty', does: 'Every fruiting bush near a person (3 tiles) bears fully at once.', target: 'place' },
  rain: { name: 'Rain', does: 'Berries everywhere regrow twice as fast for a day; in winter it wakes the sleeping bushes for two days (each Rain that winter costs more).', target: 'island' },
  blessing: { name: 'Blessing', does: 'Blesses one person for life: more diligent and more resilient. Their children are born blessed.', target: 'person' },
  grove: { name: 'Grove', does: 'Shaping magic: up to 6 berry bushes sprout on open ground near a person or place. They bear in a few days and stay for years — more land to feed more people.', target: 'place' },
  wildwood: { name: 'Wildwood', does: 'Shaping magic: up to 6 trees take root on open ground near a person or place. Timber for homes once they grow (about 20 days).', target: 'place' },
  sign: { name: 'Great Sign', does: 'A sign over the whole island: each of your people, and everyone in the tribes you have met, believes more (+6). It steadies a band afraid of strangers.', target: 'island' },
}

export const OMEN_ORDER: readonly OmenKind[] = ['dream', 'calm', 'healing', 'plenty', 'rain', 'blessing', 'grove', 'wildwood', 'sign']

export type Answer = { omen: OmenKind; target: OmenTarget; blocked: string | null; /** What it will do here, in plain words. */ will: string }

/** Partners whose feeling has fallen too low to have children (the game runs with hard times on). */
function atOdds(state: WorldState, id: number, otherId?: number): boolean {
  const c = state.citizens.find((x) => x.id === id)
  const o = otherId === undefined ? undefined : state.citizens.find((x) => x.id === otherId)
  if (!c || !o || c.partnerId !== o.id) return false
  return affinityOf(c, o.id) < PARTNER_AFFINITY || affinityOf(o, c.id) < PARTNER_AFFINITY
}

/** Every omen that would answer this prayer, best first, each with what it will do here and why it can't be cast now (if so). */
export function answersFor(state: WorldState, p: Prayer): Answer[] {
  const name = state.citizens.find((c) => c.id === p.citizenId)?.name ?? 'them'
  const other = p.otherId === undefined ? undefined : state.citizens.find((c) => c.id === p.otherId)?.name
  const opt = (omen: OmenKind, target: OmenTarget, will: string): Answer => ({ omen, target, will, blocked: omenBlocked(state, omen, target) })
  const person = { citizenId: p.citizenId }
  switch (p.kind) {
    case 'sickness': {
      const ill = state.citizens.find((c) => c.id === p.citizenId)?.sickUntil != null
      const many = p.scope === 'tribe' && (p.count ?? 1) > HEAL_ANSWERS_TRIBE_MAX_SICK
      return [
        opt(
          'healing',
          person,
          `Heals ${name} (+40 health${ill ? ', and ends the illness' : ''}).${many ? ' The tribe’s prayer is answered once no more than two are sick.' : ''}`,
        ),
      ]
    }
    case 'weariness':
      return [opt('dream', person, `${name} sleeps deeply and wakes rested (+30 energy).`)]
    case 'child':
      // A couple's wish (v25): blessing either partner brings the child now.
      return [opt('blessing', person, `A child is born to ${name}${other ? ` and ${other}` : ''} now, and born blessed. ${name} is blessed too (more diligent and resilient).`)]
    case 'fear':
      // Strangers met (V2): Calm on anyone steadies the band.
      return [opt('calm', person, `${name} feels the spirit near and steadies the others: the band takes heart.`)]
    case 'quarrel':
      // Calm the very pair the prayer names.
      return [
        opt(
          'calm',
          p.otherId === undefined ? person : { ...person, otherId: p.otherId },
          (other ? `${name} and ${other} make peace.` : `${name} makes peace with whoever they argued with.`) +
            (atOdds(state, p.citizenId, p.otherId) ? ' Partners at odds have no children.' : ''),
        ),
      ]
    case 'hunger':
      return [
        opt('plenty', person, `Every fruiting bush around ${name} fills with berries at once.`),
        opt(
          'rain',
          {},
          seasonAt(state.tick) === 'winter'
            ? 'Rain wakes the sleeping bushes for two days. Each Rain this winter costs more than the last.'
            : 'Rain over the island: berries everywhere regrow twice as fast for a day.',
        ),
      ]
  }
}

/** The omen that would answer this prayer, aimed at the right person, and why it can't be cast now (if so). */
/** The single best answer to offer on a card: the first that can be cast now, else the first. */
export function answerFor(state: WorldState, p: Prayer): Answer {
  const all = answersFor(state, p)
  return all.find((a) => a.blocked === null) ?? all[0]!
}

export interface OpenStory {
  text: string
  citizenId?: number
  tone: 'warn' | 'info'
}

/** The band's unresolved threads right now, most pressing first. Prayers are listed separately. */
export function openStories(state: WorldState): OpenStory[] {
  const living = state.citizens.filter((c) => c.alive && c.tribe === 0) // the player's own (schema v27)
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
  return out
}

/** The next omen a goal will unlock, and which goal (the earliest not yet reached), or null when none remain. */
export function nextUnlock(state: WorldState): { omen: OmenKind; goal: string } | null {
  const done = new Set(state.spirit.goals.map((g) => g.id))
  const g = GOALS.find((x) => x.reward.unlock && !done.has(x.id) && !state.spirit.unlocked.includes(x.reward.unlock))
  return g ? { omen: g.reward.unlock!, goal: g.title } : null
}

/** What an act visibly did, in plain words, from its recorded effect (and whether anyone credited the spirit). */
export function resultText(state: WorldState, act: SpiritAct): string {
  const name = (id?: number) => (id === undefined ? 'someone' : (state.citizens.find((c) => c.id === id)?.name ?? 'someone'))
  const e = act.effect ?? {}
  let what: string
  switch (act.omen) {
    case 'dream':
      what = `${name(act.targetId)} slept deeply: energy ${e.energyFrom} → ${e.energyTo}.`
      break
    case 'healing':
      what = e.cured
        ? `${name(act.targetId)}'s illness is gone${e.healthFrom === e.healthTo ? '' : ` (health ${e.healthFrom} → ${e.healthTo})`}, and they won't catch it again for a while.`
        : `${name(act.targetId)} was healed: health ${e.healthFrom} → ${e.healthTo}.`
      break
    case 'calm':
      what = e.courage
        ? `${name(act.targetId)} steadied the band: the strangers are people too, and the tribe's fear of them eases.`
        : `${name(act.targetId)} and ${name(e.otherId)} made peace: their feeling for each other went from ${e.affinityFrom} to ${e.affinityTo}.`
      break
    case 'plenty':
      what = e.berries
        ? `The bushes around ${name(act.targetId)} filled up: +${e.berries} food on the land.` : `The bushes around ${name(act.targetId)} were already full.`
      break
    case 'rain':
      what =
        seasonAt(act.tick) === 'winter'
          ? 'Rain fell over the island: the sleeping bushes wake and bear for two days.'
          : 'Rain fell over the island: berries regrow twice as fast for a day.'
      break
    case 'grove':
      what = `${e.seedlings} berry ${e.seedlings === 1 ? 'bush sprouts' : 'bushes sprout'} on open ground. In a few days ${e.seedlings === 1 ? 'it bears' : 'they bear'}, and the land can feed more.${e.refund ? ` There was room for no more, so ${e.refund} faith came back.` : ''}`
      break
    case 'wildwood':
      what = `${e.seedlings} ${e.seedlings === 1 ? 'tree takes' : 'trees take'} root. In about 20 days there will be timber to build with.${e.refund ? ` There was room for no more, so ${e.refund} faith came back.` : ''}`
      break
    case 'blessing':
      what = e.diligenceFrom === e.diligenceTo && e.resilienceFrom === e.resilienceTo && e.child !== undefined
        ? `${name(act.targetId)}, already blessed, is blessed again. A child is born: ${name(e.child)}.`
        : `${name(act.targetId)} is blessed: they will work harder and bear hardship better, and their children will be born blessed.${e.child !== undefined ? ` A child is born: ${name(e.child)}.` : ''}`
      break
    case 'sign':
      what = act.misread
        ? 'A great sign burned over the island.'
        : `A great sign burned over the island: ${e.lifted ?? 0} people, yours and those of the tribes you know, believe more.`
      break
  }
  if (act.misread) return `${what} But your prophet misread the sign — no one thanked the spirit, and belief did not grow.`
  if (act.answered > 0) return `${what} A prayer was answered, and belief grew.${e.thanks ? ` Their thanks gave back ${e.thanks} faith.` : ''}`
  // A miracle for someone of another tribe (V2 stage 3): their belief in you grows, and their people's who saw it.
  const stranger = act.targetId === undefined ? undefined : state.citizens.find((c) => c.id === act.targetId && c.tribe !== 0)
  const tribe = stranger && state.tribes.find((t) => t.id === stranger.tribe)
  if (stranger && tribe) {
    if (!act.misread && e.strangerBelieved !== 1) return `${what} But ${stranger.name} of the ${tribe.name} needed nothing of the kind, so no one of their tribe believes more for it: help a stranger in real need.`
    return `${what} ${stranger.name} of the ${tribe.name} tribe ${tribe.turnedTick !== undefined ? 'already follows you, and believes all the more.' : 'believes in you more, and so do those of their people who saw it.'}`
  }
  const petition = state.spirit.prayers.find((p) => p.scope === 'tribe' && p.kind === 'sickness')
  if (act.omen === 'healing' && petition) return `${what} The tribe still prays: ${petition.count} ${petition.count === 1 ? 'is' : 'are'} ill (one Healing answers them once ${HEAL_ANSWERS_TRIBE_MAX_SICK} or fewer are).`
  if (act.omen === 'sign') return what // seen by all: no "no one was praying" (playtest 13: it contradicted itself)
  return `${what} No one was praying for this: only those who saw it believe a little more.`
}

/** A petition's headline and what is at stake, in plain words from the real state. */
export function petitionText(state: WorldState, p: Prayer): { title: string; stakes: string } {
  const living = state.citizens.filter((c) => c.alive && c.tribe === 0) // the player's own (schema v27)
  const name = (id?: number) => (id === undefined ? 'someone' : (state.citizens.find((c) => c.id === id)?.name ?? 'someone'))
  const n = p.count ?? 1
  switch (p.kind) {
    case 'hunger':
      return {
        title: n === 0 ? 'Winter stores are running out' : 'The tribe is hungry',
        stakes:
          n === 0
            ? `Only ${knownFood(state)} food is left in the stores and on the bushes for ${living.length} people, and ${state.spirit.domain === 'harvest' ? 'in winter your bushes only stir slowly' : 'the bushes grow nothing in winter unless it rains'}. Soon people will go hungry; starving people die.`
            : `${n} of ${living.length} ${n === 1 ? 'is' : 'are'} hungry and the stockpile holds ${state.stockpile.food} food. Hungry people work slowly; starving people die.`,
      }
    case 'sickness': {
      const who = state.citizens.find((c) => c.id === p.citizenId)
      return {
        title: n > 1 ? (who && who.tribe !== 0 ? 'Sickness among your faithful' : 'Sickness in the tribe') : `${personLabel(state, p.citizenId)} is ${who?.sickUntil != null ? 'sick' : 'weak'}`,
        stakes: `${n > 1 ? `${n} are ill; ` : ''}${personLabel(state, p.citizenId)}${who && who.tribe !== 0 ? ', of a tribe that follows you,' : ''} has ${Math.round(who?.needs.health ?? 0)} health left${(who?.needs.health ?? 0) >= 60 ? ': still strong, but illness wears people down' : (who?.needs.health ?? 0) >= 30 ? ' and is weakening' : ', dangerously weak: at 0 a person dies'}.`,
      }
    }
    case 'quarrel':
      return {
        title: 'Quarrels split the band',
        stakes: `${n} bitter quarrels in a day, among them ${name(p.citizenId)} and ${name(p.otherId)}. Rivals avoid each other and share less, and partners at odds have no children.`,
      }
    case 'weariness':
      return { title: `${name(p.citizenId)} is exhausted`, stakes: 'Exhaustion slowly wears down health.' }
    case 'fear': {
      const tribe = state.tribes.find((t) => t.id === n)
      return {
        title: 'Strangers on the island',
        stakes: `Your people have met ${tribe ? `the ${tribe.name} tribe` : 'another tribe'}, who follow other gods, and they are afraid. Answered, their faith in you grows; ignored, it shrinks.`,
      }
    }
    case 'child':
      return {
        title: `${name(p.citizenId)} and ${name(p.otherId)} wish for a child`,
        stakes: 'They have a home, food enough and each other. Unanswered, a child may still come in time; answered, it comes now. Nothing is lost if you let it pass.',
      }
  }
}

/** What each choice does to belief, said before the player chooses (the user: "no clear consequence for skipping").
 *  Belief is what becomes faith at dawn. Each line starts with its choice's name. */
export function choiceStakes(state: WorldState, p: Prayer): { answer: string; comfort: string | null; pass: string } {
  const name = personLabel(state, p.citizenId)
  if (p.kind === 'child') {
    return { answer: 'Answer: a child is born now, and the couple believes more.', comfort: null, pass: 'Pass: costs nothing; they may wish again.' }
  }
  const goesOn =
    p.kind === 'sickness' ? 'the sickness goes on' : p.kind === 'hunger' ? 'the hunger goes on' : p.kind === 'quarrel' ? 'the quarrel goes on' : p.kind === 'weariness' ? 'the weariness goes on' : 'the fear goes on'
  if (p.scope === 'tribe') {
    const { perPerson, people } = declineCost(state, p)
    // An epidemic: one Healing meets the tribe's prayer only once few are sick (playtest 13: "Answer" healed one and the
    // prayer still ran out, unanswered).
    const heals = p.kind === 'sickness' ? Math.max(1, (p.count ?? 1) - HEAL_ANSWERS_TRIBE_MAX_SICK + 1) : 1
    return {
      answer:
        heals > 1
          ? `Answer: ${p.count} are sick; it takes ${heals} healings to meet this prayer (each heals one). Then everyone +${TRIBE_ANSWERED_BELIEF} belief.`
          : `Answer: the need is met; everyone +${TRIBE_ANSWERED_BELIEF} belief.`,
      comfort: `Comfort (${COMFORT_COST} faith): everyone +${COMFORT_TRIBE_BELIEF}, but ${goesOn}.`,
      pass: `Pass: everyone −${perPerson} (${people} people), and ${goesOn}.`,
    }
  }
  return {
    answer: `Answer: the need is met; ${name} +${ANSWERED_BELIEF} belief, onlookers +${WITNESS_BELIEF}.`,
    comfort: `Comfort (${COMFORT_COST} faith): ${name} +${COMFORT_BELIEF}, but ${goesOn}.`,
    pass: `Pass: ${name} −${declineCost(state, p).perPerson}, and ${goesOn}.`,
  }
}

/** A chance to help when no one is praying (playtest 13: "long stretches with nothing for her to do"; Jun: "give the
 *  god small things to do between prayers"). The first that an omen can meet now, in this order: a sick stranger of a
 *  tribe you know (it wins their tribe's belief), one of your own who is unwell or worn out, a pair at odds. */
export interface HelpChance {
  citizenId: number
  omen: OmenKind
  text: string
}

export function helpChance(state: WorldState): HelpChance | null {
  if (state.spirit.prayers.length > 0) return null
  const can = (omen: OmenKind, id: number) => omenBlocked(state, omen, { citizenId: id }) === null
  const byHealth = (a: { needs: { health: number }; id: number }, b: { needs: { health: number }; id: number }) => a.needs.health - b.needs.health || a.id - b.id
  // A tribe that follows you but is drifting comes first (their belief is about to lapse), then tribes not yet won.
  const drifting = new Set(getRivalTribes(state).filter((t) => t.turnedTick !== null && t.living > 0 && t.belief < TURN_LAPSE_BELIEF + 4).map((t) => t.id))
  const known = new Set(state.tribes.filter((t) => t.metTick !== null && t.turnedTick === undefined && t.lostTick === undefined).map((t) => t.id))
  const strangers = state.citizens
    .filter((c) => c.alive && (drifting.has(c.tribe) || known.has(c.tribe)) && c.needs.health < PRAY_HEALTH_BELOW)
    .sort((a, b) => Number(drifting.has(b.tribe)) - Number(drifting.has(a.tribe)) || byHealth(a, b))
  for (const c of strangers) {
    const tribe = state.tribes.find((t) => t.id === c.tribe)!
    if (!can('healing', c.id)) continue
    if (drifting.has(c.tribe)) return { citizenId: c.id, omen: 'healing', text: `The ${tribe.name} are drifting from you. ${c.name} of their tribe is unwell (health ${Math.round(c.needs.health)}): healing them would hold their belief.` }
    return { citizenId: c.id, omen: 'healing', text: `${c.name} of the ${tribe.name} is unwell (health ${Math.round(c.needs.health)}). Healing a stranger in need wins their tribe's belief.` }
  }
  const mine = state.citizens.filter((c) => c.alive && c.tribe === 0)
  for (const c of [...mine].sort(byHealth)) {
    if (c.needs.health < PRAY_HEALTH_BELOW && can('healing', c.id)) return { citizenId: c.id, omen: 'healing', text: `${c.name} is unwell (health ${Math.round(c.needs.health)}) but has not prayed. Healing them lifts the belief of all who see it.` }
  }
  for (const c of mine) {
    if (c.needs.energy < PRAY_ENERGY_BELOW && can('dream', c.id)) return { citizenId: c.id, omen: 'dream', text: `${c.name} is worn out. A Dream would restore them.` }
  }
  for (const c of mine) {
    if (can('calm', c.id)) {
      const m = c.memories.findLast((x) => x.kind === 'argument' && x.subjectId !== undefined)
      const o = m && state.citizens.find((x) => x.id === m.subjectId)
      return { citizenId: c.id, omen: 'calm', text: `${c.name}${o ? ` and ${o.name}` : ''} are at odds. Calm would ease it.` }
    }
  }
  return null
}
