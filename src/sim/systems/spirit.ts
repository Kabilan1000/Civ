// The island's spirit (overhaul O2 "Faith", schema v15).
//
//   • Belief (0–100) lives on each person. It drifts toward BELIEF_BASELINE at
//     dawn, rises when prayers are answered (and for those who witness it, or
//     talk with the prophet), and falls when a prayer fades unanswered.
//   • Faith — the player's only currency — is earned at dawn from the summed
//     belief of the living (one point per BELIEF_PER_FAITH; the rest carries).
//   • Prayers come only from real, current needs (sickness, hunger,
//     weariness, a fresh quarrel). No randomness: urgency, then id. A prayer
//     whose need passes on its own simply closes; one still in need when it
//     expires fades.
//   • The prophet is the most devoted adult (belief ≥ PROPHET_MIN_BELIEF, or anyone once PROPHET_AFTER_ANSWERS prayers were answered),
//     chosen at dawn when there is none.
//   • Omens (castOmen) are the player's acts: validated, paid for, applied
//     between ticks and recorded with their tick, so a world plus its acts
//     replays exactly. A misreading (the prophet's doubt, drawn from the
//     spirit's own RNG stream) still changes the world but earns no belief.
//
// Nothing here is read by any citizen decision: with no omens cast, every
// villager behaves exactly as before this system existed.

import { seasonAt, seasonStartTickAt } from '../calendar.ts'
import { affinityOf } from '../citizens/relationships.ts'
import {
  ANSWERED_BELIEF,
  STRANGER_MIRACLE_BELIEF,
  STRANGER_WITNESS_BELIEF,
  SIGN_BELIEF,
  TURN_BELIEF,
  UNHEARD_QUIET_DAYS,
  WISH_AFTER_PARTNERED_DAYS,
  BELIEF_PER_FAITH_EARLY,
  EARLY_FAITH_DAYS,
  TRIBE_DWINDLING_PEOPLE,
  RIVAL_BELIEF_FADE_DAYS,
  ILLNESS_EXTRA_FROM_DAY,
  FEAR_DAYS,
  FIRST_FEVER_DAY,
  WITNESS_BELIEF,
  PETITION_COOLDOWN_DAYS,
  PETITION_SAME_KIND_REST_DAYS,
  HEALING_WELL_HEALTH,
  PLENTY_MIN_GAIN,
  IMMUNE_DAYS,
  PARTNER_AFFINITY,
  HARMONY_QUARREL_BELIEF,
  THANKS_FAITH,
  TURNED_AWAY_DAYS,
  WISH_COOLDOWN_DAYS,
  GROVE_RADIUS,
  GROVE_SEEDLINGS,
  WILDWOOD_RADIUS,
  WILDWOOD_SEEDLINGS,
  HUNGER_PRAYER_FULL_STORE_PER_PERSON,
  HEAL_ANSWERS_TRIBE_MAX_SICK,
  RAIN_WINTER_COST_STEP,
  PETITION_FOOD_PER_PERSON,
  PETITION_QUARRELS,
  PASSED_OVER_ILL_DAYS,
  PASSED_OVER_NEED,
  QUARREL_PRAYER_AFFINITY,
  RAIN_WINTER_DAYS,
  WINTER_PETITION_FOOD_PER_PERSON,
  TRIBE_ANSWERED_BELIEF,
  TRIBE_FADED_BELIEF,
  RELAY_COOLDOWN_DAYS,
  PASSED_OVER_AFFINITY,
  PASSED_OVER_BELIEF,
  BELIEF_HIGH,
  BELIEF_HIGH_DRIFT,
  PETITION_MIN_OPEN_TICKS,
  VESSEL_BASE,
  VESSEL_PER_AGE,
  VESSEL_PROPHET,
  BLESSING_TRAIT,
  DOMAIN_COST_PERMILLE,
  DOMAIN_OMENS,
  TRAIT_PRECISION,
  BELIEF_BASELINE,
  TURN_LAPSE_BELIEF,
  SIGN_REST_DAYS,
  CALM_MENDED_AFFINITY,
  COMFORT_BELIEF,
  COMFORT_COST,
  COMFORT_TRIBE_BELIEF,
  BELIEF_DRIFT_EVERY_DAYS,
  BELIEF_PER_FAITH,
  CALM_AFFINITY,
  CHILD_BELIEF_PERMILLE,
  DREAM_BELIEF,
  DREAM_ENERGY,
  DREAM_SOCIAL,
  FADED_BELIEF,
  FOUNDER_BELIEF,
  FOUNDER_BELIEF_TRAIT,
  HEALING_HEALTH,
  MISREAD_PER_DOUBT,
  NO_PROPHET_MISREAD_PERMILLE,
  OMEN_WITNESS_RADIUS,
  OMENS,
  PLENTY_RADIUS,
  PRAY_ENERGY_BELOW,
  PRAY_HEALTH_BELOW,
  PRAY_SATIETY_BELOW,
  PRAYER_COOLDOWN_DAYS,
  PRAYER_EXPIRE_DAYS,
  PRAYER_INTERVAL,
  PROPHET_CHAT_BELIEF,
  DREAM_MAX_ENERGY,
  PROPHET_AFTER_ANSWERS,
  PROPHET_MIN_BELIEF,
  RAIN_DAYS,
  SPIRIT_ACTS_MAX,
  TICKS_PER_DAY,
} from '../constants.ts'
import { lifeStage } from '../citizens/life.ts'
import { pushEvent } from '../events.ts'
import { manhattan } from '../grid.ts'
import { nextInt } from '../rng.ts'
import { bearWished, readyForChild } from './lifecycle.ts'
import { sowSeedlings } from './ecology.ts'
import { announceMissedGoals, checkGoals, currentAge, GOALS } from './goals.ts'
import type { Citizen, Domain, OmenKind, Personality, Prayer, PrayerKind, RngState, SpiritAct, SpiritState, WorldState } from '../types.ts'

/** A world's spirit before anyone has prayed. */
export function newSpirit(rng: RngState): SpiritState {
  return {
    faith: 0,
    faithEarned: 0,
    faithCarry: 0,
    prophetId: null,
    prayers: [],
    nextPrayerId: 1,
    lastPetitionTick: -1,
    lastPetitionClosed: null,
    lastRelayTick: -1,
    rainUntil: 0,
    acts: [],
    rng,
    counters: { prayers: 0, answered: 0, faded: 0, omens: 0, misread: 0, prophets: 0, bornBlessed: 0, healed: 0 },
    unlocked: ['dream', 'calm', 'healing', 'plenty'], // every kind of tribe petition can be answered from day one
    goals: [],
    domain: null,
    domainTick: null,
  }
}

const clampBelief = (v: number) => Math.max(0, Math.min(100, Math.round(v)))

/** A founder's starting belief, from their temperament (the less curious trust the unseen more). */
export function founderBelief(p: Personality): number {
  return clampBelief(FOUNDER_BELIEF + FOUNDER_BELIEF_TRAIT * (1 - p.curiosity))
}

/** A newborn's belief: a share of their parents' average. */
export function childBelief(a: Citizen, b: Citizen): number {
  return clampBelief((((a.belief + b.belief) / 2) * CHILD_BELIEF_PERMILLE) / 1000)
}

const living = (state: WorldState) => state.citizens.filter((c) => c.alive && c.tribe === 0) // only the player's tribe knows the spirit (schema v27)
/** Has this rival tribe turned to your spirit (V2 stage 3)? */
const turned = (state: WorldState, tribe: number) => tribe !== 0 && state.tribes.find((t) => t.id === tribe)?.turnedTick !== undefined
/** Your people and those of the tribes that turned to you: the sick among them all pray to you (playtest 10: a tribe that
 *  followed you gave you nothing to do, and one dwindled from 11 to 2 unseen). */
const faithful = (state: WorldState) => state.citizens.filter((c) => c.alive && (c.tribe === 0 || turned(state, c.tribe)))
const byId = (state: WorldState, id: number) => state.citizens.find((c) => c.id === id)

// ── Per tick ────────────────────────────────────────────────────────────────

export function updateSpirit(state: WorldState): void {
  if (state.tick % TICKS_PER_DAY === 0 && state.tick > 0) dawn(state)
  if (state.tick % PRAYER_INTERVAL === 0) prayers(state)
}

function dawn(state: WorldState): void {
  const s = state.spirit
  turnTribes(state)
  // Tribes that turned to you (V2 stage 3) believe like your own people: their belief drifts the same way and feeds
  // your faith. (Goals and the prophet stay your own tribe's.)
  const people = believers(state)
  // Talking with the prophet yesterday strengthens belief.
  const prophet = s.prophetId === null ? undefined : byId(state, s.prophetId)
  // Who would rise as prophet is judged on belief as it stood at nightfall, before the dawn drift (playtest 12: the
  // panel promised "35/35: they will rise at dawn", then the drift took a point and no one rose).
  let heir: Citizen | null = null
  if (!prophet?.alive) {
    for (const c of living(state)) {
      if (lifeStage(state, c) === 'child' || (c.belief < PROPHET_MIN_BELIEF && s.counters.answered < PROPHET_AFTER_ANSWERS)) continue
      if (!heir || c.belief > heir.belief) heir = c // ties: lower id (scanned first)
    }
  }
  const heirBelief = heir?.belief ?? 0
  const driftDay = Math.floor(state.tick / TICKS_PER_DAY) % BELIEF_DRIFT_EVERY_DAYS === 0
  for (const c of people) {
    if (prophet?.alive && c !== prophet && c.memories.some((m) => m.kind === 'chat' && m.subjectId === prophet.id && state.tick - m.tick <= TICKS_PER_DAY)) {
      c.belief = clampBelief(c.belief + PROPHET_CHAT_BELIEF)
    }
    if (!driftDay) continue
    if (c.belief > BELIEF_HIGH) c.belief = Math.max(BELIEF_HIGH, c.belief - BELIEF_HIGH_DRIFT) // devotion needs tending
    else if (c.belief > BELIEF_BASELINE) c.belief--
    else if (c.belief < BELIEF_BASELINE) c.belief++
  }
  // Faith from belief.
  s.faithCarry += people.reduce((n, c) => n + c.belief, 0)
  const per = beliefPerFaith(state)
  const earned = Math.floor(s.faithCarry / per)
  s.faithCarry -= earned * per
  s.faith += earned
  s.faithEarned += earned
  // A prophet when there is none (or they died).
  if (!prophet?.alive) {
    s.prophetId = null
    if (heir) {
      s.prophetId = heir.id
      s.counters.prophets++
      pushEvent(state, 'prophetChosen', [heir.id], { belief: heirBelief })
    }
  }
  // The vessel: faith beyond what the spirit can hold is lost at dawn — measured after a successor prophet
  // rises (a review: a prophet's death cost faith even when a successor rose that dawn), and before today's
  // goal rewards, so a reward is never lost the moment it is earned.
  const cap = vesselCap(state)
  if (s.faith > cap) s.faith = cap
  const ageBefore = currentAge(state) // judge misses only for goals open before today's (a review)
  checkGoals(state)
  const ageAfter = currentAge(state)
  announceMissedGoals(state, ageAfter < ageBefore ? ageAfter : ageBefore)
}

/** Quiet times (v25, playtests: "long stretches with nothing to do; faith at the limit buys nothing"): with no
 *  hardship to bring, the prophet may bring a couple's wish for a child — only once Blessing can grant it, only
 *  for a couple ready for one (lowest id first), and not again soon. */
function raiseWish(state: WorldState, prophet: Citizen | null, expires: number): void {
  const s = state.spirit
  if (!s.unlocked.includes('blessing')) return
  const cooldown = WISH_COOLDOWN_DAYS * TICKS_PER_DAY
  for (const a of living(state)) {
    const b = a.partnerId === null ? undefined : byId(state, a.partnerId)
    if (!b || b.id < a.id) continue
    if ([a, b].some((x) => x.lastPrayerTick !== null && state.tick - x.lastPrayerTick < cooldown)) continue
    if (!readyForChild(state, a, b)) continue
    // Not on the dawn they pair (playtest 10: every couple prayed for a child the day they became partners).
    const paired = a.life.findLast((e) => e.kind === 'partnered' && e.otherIds?.[0] === b.id)
    if (paired && state.tick - paired.tick < WISH_AFTER_PARTNERED_DAYS * TICKS_PER_DAY) continue
    s.prayers.push({ id: s.nextPrayerId++, scope: 'person', citizenId: a.id, otherId: b.id, kind: 'child', tick: state.tick, expiresTick: expires })
    a.lastPrayerTick = state.tick
    b.lastPrayerTick = state.tick
    s.counters.prayers++
    pushEvent(state, 'prayed', [a.id, b.id], { kind: 'child', scope: 'person', ...(prophet ? { prophet: prophet.id } : {}) })
    if (!prophet) s.lastRelayTick = state.tick
    return // (no relay cooldown: a real need may follow at the next check)
  }
}

/** An open wish naming this person that a Blessing could grant right now (the couple is still ready). */
function grantableWish(state: WorldState, c: Citizen): boolean {
  const w = state.spirit.prayers.find((p) => p.kind === 'child' && (p.citizenId === c.id || p.otherId === c.id))
  if (!w) return false
  const partner = byId(state, w.citizenId === c.id ? w.otherId! : w.citizenId)
  return !!partner && readyForChild(state, c, partner) !== null
}

/** Enough in the stockpile that the hungry will simply eat: no one prays for food (v24, a playtest: "noise"). */
function storesFull(state: WorldState): boolean {
  return state.stockpile.food >= HUNGER_PRAYER_FULL_STORE_PER_PERSON * living(state).length
}

/** Food the tribe can count on: the stockpile and berries on bushes on known land (also the winter forecast's sum). */
export function knownFood(state: WorldState): number {
  let food = state.stockpile.food
  const res = state.map.resources
  for (let i = 0; i < res.length; i++) {
    const r = res[i]
    if (r && r.kind === 'berries' && state.map.discovered[i] === 1) food += r.amount
  }
  return food
}

/** Ill (schema v22: a playtest's illnesses rarely took health below the line, so most never raised a prayer), or weak. */
function ailing(c: Citizen): boolean {
  return c.sickUntil !== null || c.needs.health < PRAY_HEALTH_BELOW
}

/** Ailing enough to pray about (a playtest: prayers for people at 95-100 health, "nothing at stake"): once illness
 *  wears people down (from ILLNESS_EXTRA_FROM_DAY), only when health has fallen below HEALING_WELL_HEALTH. The first
 *  weeks keep every illness a prayer, for the guided start's lessons. */
function praysForHealth(state: WorldState, c: Citizen): boolean {
  return ailing(c) && (c.needs.health < HEALING_WELL_HEALTH || state.tick < (ILLNESS_EXTRA_FROM_DAY - 1) * TICKS_PER_DAY)
}

/** A quarrel worth praying over: a real grudge, or partners at odds (it keeps them from having children). Two
 *  design reviews found quarrels between friends and housemates crowding out every other prayer. */
function grudge(c: Citizen, other: Citizen): boolean {
  const low = Math.min(affinityOf(c, other.id), affinityOf(other, c.id))
  return low < QUARREL_PRAYER_AFFINITY || (c.partnerId === other.id && low < PARTNER_AFFINITY) // partners: only at odds, not a spat
}

/** The need a person would pray about now, with its urgency (lower = more urgent), or null. */
export function prayerNeed(state: WorldState, c: Citizen): { kind: PrayerKind; urgency: number; otherId?: number } | null {
  if (!c.alive) return null
  if (praysForHealth(state, c)) return { kind: 'sickness', urgency: c.needs.health }
  if (c.needs.satiety < PRAY_SATIETY_BELOW && !storesFull(state)) return { kind: 'hunger', urgency: 100 + c.needs.satiety }
  if (c.needs.energy < PRAY_ENERGY_BELOW) return { kind: 'weariness', urgency: 200 + c.needs.energy }
  const fight = c.memories.findLast((m) => m.kind === 'argument' && state.tick - m.tick <= TICKS_PER_DAY)
  if (fight?.subjectId !== undefined) {
    const other = byId(state, fight.subjectId)
    if (other?.alive && grudge(c, other)) return { kind: 'quarrel', urgency: 300, otherId: other.id }
  }
  return null
}

/** The tribe's shared hardship right now, most serious first, or null. Never randomness. */
export function tribeNeed(state: WorldState): { kind: PrayerKind; citizenId: number; otherId?: number; count: number } | null {
  const people = living(state)
  if (people.length === 0) return null
  const lowest = (xs: Citizen[], key: (c: Citizen) => number) => xs.reduce((a, b) => (key(b) < key(a) ? b : a)) // ties: lower id (first)
  const sick = (state.tribes.length > 0 ? faithful(state) : people).filter((c) => praysForHealth(state, c))
  if (sick.length > 0) {
    // Name someone an omen can reach (one passed over in a dilemma has turned away for the day).
    const reachable = sick.filter((c) => c.turnedAwayUntil <= state.tick)
    return { kind: 'sickness', citizenId: lowest(reachable.length > 0 ? reachable : sick, (c) => c.needs.health).id, count: sick.length }
  }
  const hungry = people.filter((c) => c.needs.satiety < PRAY_SATIETY_BELOW)
  const lowStock = state.stockpile.food < PETITION_FOOD_PER_PERSON * people.length
  if (hungry.length > 0 && (hungry.length * 3 >= people.length || lowStock) && !storesFull(state)) {
    return { kind: 'hunger', citizenId: lowest(hungry, (c) => c.needs.satiety).id, count: hungry.length }
  }
  // Famine ahead: in winter the bushes sleep, so thin stores are a warning before anyone starves.
  // (Only once Rain can answer it: a playtest saw four such petitions it had no way to answer, each costing belief.)
  // Food still on the (dormant) bushes is food too: a playtest saw daily alarms while stores rose from it.
  if (seasonAt(state.tick) === 'winter' && state.spirit.unlocked.includes('rain') && knownFood(state) < WINTER_PETITION_FOOD_PER_PERSON * people.length) {
    return { kind: 'hunger', citizenId: lowest(people, (c) => c.needs.satiety).id, count: hungry.length }
  }
  const pairs: [number, number][] = []
  for (const c of people) {
    for (const m of c.memories) {
      if (m.kind !== 'argument' || m.subjectId === undefined || state.tick - m.tick > TICKS_PER_DAY) continue
      const other = byId(state, m.subjectId)
      if (!other?.alive || !grudge(c, other)) continue // friends who bickered are no discord
      const pair: [number, number] = c.id < m.subjectId ? [c.id, m.subjectId] : [m.subjectId, c.id]
      if (!pairs.some(([a, b]) => a === pair[0] && b === pair[1])) pairs.push(pair)
    }
  }
  if (pairs.length >= PETITION_QUARRELS) return { kind: 'quarrel', citizenId: pairs[0]![0], otherId: pairs[0]![1], count: pairs.length }
  // Strangers (V2): just after meeting another tribe the band is afraid. Names the most devout; count = the tribe's id.
  const met = strangersMet(state)
  const fearing = met !== null && (!state.tribes.find((t) => t.id === met)!.feared || state.spirit.prayers.some((p) => p.kind === 'fear' && p.count === met))
  if (met !== null && fearing) return { kind: 'fear', citizenId: people.reduce((a, b) => (b.belief > a.belief ? b : a)).id, count: met }
  return null
}

/** The tribe met most recently whose fear is still fresh (FEAR_DAYS, counted from no earlier than the day after
 *  the first fever; ties: lower id), or null. */
function strangersMet(state: WorldState): number | null {
  let best: { id: number; tick: number } | null = null
  for (const t of state.tribes) {
    if (t.metTick === null || t.turnedTick !== undefined) continue // no fear of a tribe that already follows you
    const from = Math.max(t.metTick, FIRST_FEVER_DAY * TICKS_PER_DAY)
    if (state.tick < from || state.tick - from >= FEAR_DAYS * TICKS_PER_DAY) continue
    if (!best || t.metTick > best.tick) best = { id: t.id, tick: t.metTick }
  }
  return best?.id ?? null
}

/** Everyone whose belief feeds your faith at dawn: your people, then those of tribes that turned to you. */
export function believers(state: WorldState): Citizen[] {
  return state.tribes.length === 0 ? living(state) : [...living(state), ...state.citizens.filter((c) => c.alive && turned(state, c.tribe))]
}

/** Belief per point of faith at the coming dawn (a young spirit gathers faster). */
export function beliefPerFaith(state: WorldState): number {
  return state.tick <= EARLY_FAITH_DAYS * TICKS_PER_DAY ? BELIEF_PER_FAITH_EARLY : BELIEF_PER_FAITH
}

/** At dawn: a rival's belief in you fades unless tended; a tribe whose average belief reaches TURN_BELIEF turns to you. */
function turnTribes(state: WorldState): void {
  for (const t of state.tribes) {
    const people = state.citizens.filter((c) => c.alive && c.tribe === t.id)
    // A tribe you know that is dying out says so, once (playtest 10: one fell from 11 to 2 and nobody noticed).
    if (t.metTick !== null && people.length <= TRIBE_DWINDLING_PEOPLE && t.dwindling === undefined && people.length > 0) {
      t.dwindling = true
      pushEvent(state, 'tribeDwindling', [], { tribe: t.id, name: t.name, people: people.length })
    } else if (t.dwindling === true && people.length > TRIBE_DWINDLING_PEOPLE + 2) delete t.dwindling // recovered: it may warn again
    if (t.metTick !== null && people.length === 0 && t.lostTick === undefined) {
      t.lostTick = state.tick
      pushEvent(state, 'tribeLost', [], { tribe: t.id, name: t.name })
    }
    if (t.turnedTick !== undefined) {
      if (people.length === 0) continue
      const held = people.reduce((n, c) => n + c.belief, 0) / people.length
      if (held < TURN_LAPSE_BELIEF) {
        delete t.turnedTick
        pushEvent(state, 'tribeLapsed', [], { tribe: t.id, name: t.name })
      }
      continue
    }
    if (people.length === 0) continue
    if (Math.floor(state.tick / TICKS_PER_DAY) % RIVAL_BELIEF_FADE_DAYS === 0) for (const c of people) if (c.belief > 0) c.belief--
    const average = people.reduce((n, c) => n + c.belief, 0) / people.length
    if (average >= TURN_BELIEF) {
      t.turnedTick = state.tick
      pushEvent(state, 'tribeTurned', [], { tribe: t.id, name: t.name })
    }
  }
}

/** Is the tribe praying for courage against strangers right now? */
const fearOpen = (state: WorldState) => state.spirit.prayers.some((p) => p.kind === 'fear')

function prayers(state: WorldState): void {
  const s = state.spirit
  const people = living(state)
  const need = tribeNeed(state)
  // Close: the dead pray no more; a need that passed closes quietly; one still pressing at its end fades.
  const keep: Prayer[] = []
  for (const p of s.prayers) {
    if (p.scope === 'tribe') {
      // A need that passed closes quietly — but not before the player has had time to see it.
      if (!need || need.kind !== p.kind) {
        if (state.tick - p.tick < PETITION_MIN_OPEN_TICKS) keep.push(p)
        else s.lastPetitionClosed = { kind: p.kind, tick: state.tick }
        continue
      }
      if (state.tick >= p.expiresTick) {
        s.lastPetitionClosed = { kind: p.kind, tick: state.tick }
        for (const c of people) c.belief = clampBelief(c.belief - TRIBE_FADED_BELIEF)
        s.counters.faded++
        pushEvent(state, 'prayerFaded', [], { kind: p.kind, scope: 'tribe' })
        continue
      }
      p.count = need.count // the stakes as they stand now (a review: a petition that opened with 3 sick could never be answered)
      // The sickness petition names whoever is worst now (a review: healing the named one while 3 were sick left its
      // only button on someone well).
      // But it keeps the one it names while they are still ailing (playtest 10: the card said one name and the button,
      // pressed a moment later at speed, healed another).
      if (p.kind === 'sickness') {
        const named = byId(state, p.citizenId)
        if (!named?.alive || !ailing(named)) p.citizenId = need.citizenId
      }
      keep.push(p)
      continue
    }
    const c = byId(state, p.citizenId)
    if (p.kind === 'child') {
      // A wish: kept while the couple could still have a child; one not granted simply passes (no belief lost).
      const o = p.otherId === undefined ? undefined : byId(state, p.otherId)
      if (c && o && state.tick < p.expiresTick && readyForChild(state, c, o)) keep.push(p)
      continue
    }
    const own = c ? prayerNeed(state, c) : null
    if (!c?.alive || !own || own.kind !== p.kind) continue
    // A prayer for peace closes with its own quarrel (playtest 12: "Calm: they have not quarrelled" on an open one).
    if (p.kind === 'quarrel' && quarrelPartner(state, c, p.otherId) === undefined) continue
    if (state.tick >= p.expiresTick) {
      c.belief = clampBelief(c.belief - FADED_BELIEF)
      s.counters.faded++
      pushEvent(state, 'prayerFaded', [c.id], { kind: p.kind, scope: 'person' })
      continue
    }
    keep.push(p)
  }
  s.prayers = keep
  const expires = state.tick + PRAYER_EXPIRE_DAYS * TICKS_PER_DAY
  // A tribe petition: one at a time, with a cooldown.
  const petitionOpen = s.prayers.some((p) => p.scope === 'tribe')
  const rested = s.lastPetitionTick < 0 || state.tick - s.lastPetitionTick >= PETITION_COOLDOWN_DAYS * TICKS_PER_DAY
  const last = s.lastPetitionClosed
  const sameRests = last !== null && last.kind === need?.kind && state.tick - last.tick < PETITION_SAME_KIND_REST_DAYS * TICKS_PER_DAY
  if (!petitionOpen && need && (rested || need.kind !== 'quarrel') && !sameRests) {
    const p: Prayer = { id: s.nextPrayerId++, scope: 'tribe', citizenId: need.citizenId, kind: need.kind, count: need.count, tick: state.tick, expiresTick: expires }
    if (need.kind === 'fear') state.tribes.find((t) => t.id === need.count)!.feared = true // one petition per meeting (a playtest: daily)
    if (need.otherId !== undefined) p.otherId = need.otherId
    s.prayers.push(p)
    s.lastPetitionTick = state.tick
    s.counters.prayers++
    pushEvent(state, 'prayed', need.otherId === undefined ? [need.citizenId] : [need.citizenId, need.otherId], { kind: need.kind, scope: 'tribe', count: need.count })
  }
  // A personal prayer only once there is a prophet to relay it — one at a time, never the tribe's own need again.
  const prophet = s.prophetId === null ? undefined : byId(state, s.prophetId)
  // One relay (single or a pair) at a time — a wish gives way to a real need (a review: it held them back two days).
  if (s.prayers.some((p) => p.scope === 'person' && p.kind !== 'child')) return
  if (!prophet?.alive) {
    // No prophet yet: after a quiet spell, the one in greatest need prays for themselves (playtest 11: on a small
    // island, two prayers in fifty days, so belief faded and no prophet ever rose).
    const lastHeard = Math.max(s.lastRelayTick, s.lastPetitionTick)
    if (s.prayers.length > 0 || (lastHeard >= 0 && state.tick - lastHeard < UNHEARD_QUIET_DAYS * TICKS_PER_DAY)) return
    const cooldownAlone = PRAYER_COOLDOWN_DAYS * TICKS_PER_DAY
    let best: { c: Citizen; kind: PrayerKind; urgency: number; otherId?: number } | null = null
    for (const c of people) {
      if (c.lastPrayerTick !== null && state.tick - c.lastPrayerTick < cooldownAlone) continue
      const own = prayerNeed(state, c)
      if (own && (!best || own.urgency < best.urgency)) best = { c, ...own } // ties: lower id (scanned first)
    }
    if (!best) {
      if (!s.prayers.some((p) => p.scope === 'tribe') && tribeNeed(state) === null) raiseWish(state, null, expires) // a couple's wish, in quiet times
      return
    }
    const p: Prayer = { id: s.nextPrayerId++, scope: 'person', citizenId: best.c.id, kind: best.kind, tick: state.tick, expiresTick: expires }
    if (best.otherId !== undefined) p.otherId = best.otherId
    s.prayers.push(p)
    best.c.lastPrayerTick = state.tick
    s.counters.prayers++
    s.lastRelayTick = state.tick
    pushEvent(state, 'prayed', best.otherId === undefined ? [best.c.id] : [best.c.id, best.otherId], { kind: best.kind, scope: 'person' })
    return
  }
  if (s.lastRelayTick >= 0 && state.tick - s.lastRelayTick < RELAY_COOLDOWN_DAYS * TICKS_PER_DAY) return
  const tribeKind = s.prayers.find((p) => p.scope === 'tribe')?.kind
  const cooldown = PRAYER_COOLDOWN_DAYS * TICKS_PER_DAY
  const wants: { c: Citizen; kind: PrayerKind; urgency: number; otherId?: number }[] = []
  for (const c of people) {
    if (c.lastPrayerTick !== null && state.tick - c.lastPrayerTick < cooldown) continue
    const own = prayerNeed(state, c)
    if (!own || own.kind === tribeKind) continue
    wants.push({ c, ...own })
  }
  if (wants.length === 0) {
    // Wishes only in quiet times: no tribe petition open or due (a review: one came during an epidemic).
    if (!s.prayers.some((p) => p.kind === 'child') && !s.prayers.some((p) => p.scope === 'tribe') && tribeNeed(state) === null) raiseWish(state, prophet, expires)
    return
  }
  s.prayers = s.prayers.filter((p) => p.kind !== 'child') // set aside quietly for the real need
  wants.sort((a, b) => a.urgency - b.urgency || a.c.id - b.c.id)
  // The most urgent — and, if someone else needs the spirit too (not their own quarrel partner), a dilemma:
  // the prophet brings both, and can carry only one sign back.
  const first = wants[0]!
  const fits = (w: (typeof wants)[number]) => w !== first && w.c.id !== first.otherId && w.otherId !== first.c.id
  // Different needs only (v24: two hunger prayers were both answered by one Rain — no choice at all).
  const second = wants.find((w) => fits(w) && w.kind !== first.kind)
  const pair = second ? [first, second] : [first]
  const ids = pair.map(() => s.nextPrayerId++)
  pair.forEach((w, k) => {
    const p: Prayer = { id: ids[k]!, scope: 'person', citizenId: w.c.id, kind: w.kind, tick: state.tick, expiresTick: expires }
    if (w.otherId !== undefined) p.otherId = w.otherId
    if (pair.length === 2) p.rivalId = ids[1 - k]!
    s.prayers.push(p)
    w.c.lastPrayerTick = state.tick
    s.counters.prayers++
    pushEvent(state, 'prayed', w.otherId === undefined ? [w.c.id] : [w.c.id, w.otherId], {
      kind: w.kind,
      scope: 'person',
      prophet: prophet.id,
      ...(pair.length === 2 ? { dilemma: 1 } : {}),
    })
  })
  s.lastRelayTick = state.tick
}

// ── The player's acts ───────────────────────────────────────────────────────

/** What letting a prayer pass costs, now (the UI shows it before the choice). A wish costs nothing. */
export function declineCost(state: WorldState, p: Prayer): { perPerson: number; people: number } {
  if (p.kind === 'child') return { perPerson: 0, people: 0 }
  if (p.scope === 'tribe') return { perPerson: TRIBE_FADED_BELIEF, people: believers(state).length }
  return { perPerson: FADED_BELIEF, people: 1 }
}

/** Why comfort can't be given now, or null. A wish for a child is not comforted: it is granted or it waits. */
export function comfortBlocked(state: WorldState, p: Prayer): string | null {
  if (p.kind === 'child') return 'a wish is granted or it waits'
  if (state.spirit.faith < COMFORT_COST) return `needs ${COMFORT_COST} faith`
  return null
}

/**
 * Comfort a prayer instead of answering it (a recorded input): a little faith, a little belief, and the hardship goes
 * on — the need may bring a prayer again. Not a miracle: no misreading, no thanks, no goal counts it as answered.
 */
export function comfortPrayer(state: WorldState, prayerId: number): { ok: true } | { ok: false; reason: string } {
  const s = state.spirit
  const p = s.prayers.find((x) => x.id === prayerId)
  if (!p) return { ok: false, reason: 'that prayer is no longer open' }
  const blocked = comfortBlocked(state, p)
  if (blocked) return { ok: false, reason: blocked }
  s.faith -= COMFORT_COST
  s.prayers = s.prayers.filter((x) => x !== p)
  for (const x of s.prayers) if (x.rivalId === p.id) delete x.rivalId
  if (p.scope === 'tribe') {
    s.lastPetitionClosed = { kind: p.kind, tick: state.tick }
    s.lastPetitionTick = state.tick
    for (const c of believers(state)) c.belief = clampBelief(c.belief + COMFORT_TRIBE_BELIEF)
    pushEvent(state, 'prayerComforted', [], { kind: p.kind, scope: 'tribe' })
    return { ok: true }
  }
  const c = byId(state, p.citizenId)
  if (c?.alive) c.belief = clampBelief(c.belief + COMFORT_BELIEF)
  s.lastRelayTick = state.tick
  pushEvent(state, 'prayerComforted', [p.citizenId], { kind: p.kind, scope: 'person' })
  return { ok: true }
}

/**
 * Let a prayer pass, on purpose (a recorded input; the user: "there's no clear consequence for skipping, nor is it
 * possible to skip"). The cost is the one an unanswered prayer pays when it runs out, paid now; the need itself goes on.
 */
export function declinePrayer(state: WorldState, prayerId: number): { ok: true } | { ok: false; reason: string } {
  const s = state.spirit
  const p = s.prayers.find((x) => x.id === prayerId)
  if (!p) return { ok: false, reason: 'that prayer is no longer open' }
  s.prayers = s.prayers.filter((x) => x !== p)
  for (const x of s.prayers) if (x.rivalId === p.id) delete x.rivalId // the other of a dilemma is simply open now
  const { perPerson } = declineCost(state, p)
  if (p.scope === 'tribe') {
    s.lastPetitionClosed = { kind: p.kind, tick: state.tick }
    s.lastPetitionTick = state.tick
    for (const c of believers(state)) c.belief = clampBelief(c.belief - perPerson)
    s.counters.faded++
    pushEvent(state, 'prayerFaded', [], { kind: p.kind, scope: 'tribe', declined: 1 })
    return { ok: true }
  }
  const c = byId(state, p.citizenId)
  if (c?.alive && perPerson > 0) {
    c.belief = clampBelief(c.belief - perPerson)
    s.counters.faded++
  }
  s.lastRelayTick = state.tick
  pushEvent(state, 'prayerFaded', p.otherId === undefined ? [p.citizenId] : [p.citizenId, p.otherId], { kind: p.kind, scope: 'person', declined: 1 })
  return { ok: true }
}

export interface OmenTarget {
  citizenId?: number
  tile?: number
  /** Calm: the person they should make peace with (a prayer names the pair); otherwise their latest quarrel. */
  otherId?: number
}

export type CastResult = { ok: true; act: SpiritAct } | { ok: false; reason: string }

export function omenUnlocked(state: WorldState, omen: OmenKind): boolean {
  return state.spirit.unlocked.includes(omen)
}

/** How much faith the spirit can hold: more with each age, while a prophet lives, and for some goals. */
export function vesselCap(state: WorldState): number {
  const s = state.spirit
  const prophet = s.prophetId === null ? undefined : byId(state, s.prophetId)
  const reached = new Set(s.goals.map((g) => g.id))
  const bonus = GOALS.reduce((n, g) => n + (reached.has(g.id) ? (g.reward.vessel ?? 0) : 0), 0)
  return VESSEL_BASE + VESSEL_PER_AGE * Math.min(4, currentAge(state)) + (prophet?.alive ? VESSEL_PROPHET : 0) + bonus
}

/** What an omen costs this spirit: half (rounded up) for omens of its nature. */
export function omenCost(state: WorldState, omen: OmenKind): number {
  const d = state.spirit.domain
  const base = OMENS[omen].cost
  const own = d !== null && (DOMAIN_OMENS[d] as readonly OmenKind[]).includes(omen) ? Math.ceil((base * DOMAIN_COST_PERMILLE) / 1000) : base
  return own + (omen === 'rain' ? RAIN_WINTER_COST_STEP * rainsThisWinter(state) : 0)
}

/** Rains already sent this winter (0 outside winter): each makes the next dearer. From the recorded acts. */
export function rainsThisWinter(state: WorldState): number {
  if (seasonAt(state.tick) !== 'winter') return 0
  const start = seasonStartTickAt(state.tick)
  return state.spirit.acts.filter((a) => a.omen === 'rain' && a.tick >= start).length
}

/** Choose the spirit's nature, once. A recorded input, like an omen. */
export function chooseDomain(state: WorldState, domain: Domain): { ok: true } | { ok: false; reason: string } {
  if (state.spirit.domain !== null) return { ok: false, reason: 'the spirit has already chosen its nature' }
  state.spirit.domain = domain
  state.spirit.domainTick = state.tick
  pushEvent(state, 'domainChosen', [], { domain })
  return { ok: true }
}

/** Why this omen cannot be cast on this target right now, or null if it can. */
export function omenBlocked(state: WorldState, omen: OmenKind, target: OmenTarget): string | null {
  const s = state.spirit
  if (!omenUnlocked(state, omen)) return 'not unlocked yet: reach the tribe goal that grants it'
  if (s.faith < omenCost(state, omen)) return `needs ${omenCost(state, omen)} faith`
  if (omen === 'sign') {
    const last = s.acts.findLast((a) => a.omen === 'sign')
    const rest = last ? last.tick + SIGN_REST_DAYS * TICKS_PER_DAY - state.tick : 0
    if (rest > 0) return `the island still remembers the last sign: ${Math.ceil(rest / TICKS_PER_DAY)} more ${Math.ceil(rest / TICKS_PER_DAY) === 1 ? 'day' : 'days'}`
  }
  const c = target.citizenId === undefined ? undefined : byId(state, target.citizenId)
  if (omen === 'dream' || omen === 'calm' || omen === 'healing' || omen === 'blessing') {
    if (!c?.alive) return 'choose a living person'
    if (c.turnedAwayUntil > state.tick) return 'they turned from the spirit today: you chose another'
    if (omen === 'blessing' && c.blessed && !grantableWish(state, c)) return 'they are already blessed'
    const otherAway = target.otherId === undefined ? undefined : byId(state, target.otherId)
    if (omen === 'calm' && otherAway && otherAway.turnedAwayUntil > state.tick) return `${otherAway.name} turned from the spirit today: you chose another`
    if (omen === 'calm' && !quarrelPartner(state, c, target.otherId) && !(fearOpen(state) && c.tribe === 0)) return target.otherId === undefined ? 'they have no quarrel to ease' : 'they have not quarrelled'
    if (omen === 'healing' && c.sickUntil === null && c.needs.health >= HEALING_WELL_HEALTH) return 'they are well' // (a playtest: "100 → 100")
  }
  if (omen === 'plenty') {
    const tile = plentyTile(state, target)
    if (tile === null) return 'choose a person or a place'
    const bushes = plentyBushes(state, tile)
    if (bushes.length === 0) return 'no fruiting bushes on known land nearby'
    const gain = bushes.reduce((n, i) => n + state.map.resources[i]!.max - state.map.resources[i]!.amount, 0)
    if (gain === 0) return 'the bushes there are already full'
    if (gain < PLENTY_MIN_GAIN) return 'the bushes there are nearly full' // (a playtest: Plenty for "+1 food")
  }
  if (omen === 'grove' || omen === 'wildwood') {
    const tile = plentyTile(state, target)
    if (tile === null) return 'choose a person or a place'
    const kind = omen === 'grove' ? 'berries' : 'wood'
    if (sowSeedlings(state, kind, tile, omen === 'grove' ? GROVE_RADIUS : WILDWOOD_RADIUS, 1, false).length === 0) return 'no open ground there for new growth'
  }
  if (omen === 'rain' && s.rainUntil > state.tick) return 'it is already raining'
  // A playtest made a prophet with four Dreams on someone wide awake.
  if (omen === 'dream' && c && c.needs.energy >= DREAM_MAX_ENERGY) return 'they are already rested'
  return null
}

/** Who Calm reconciles them with: the named person if they really quarrelled, else their latest quarrel. */
function quarrelPartner(state: WorldState, c: Citizen, otherId?: number): Citizen | undefined {
  const m = c.memories.findLast((x) => x.kind === 'argument' && x.subjectId !== undefined && (otherId === undefined || x.subjectId === otherId))
  const other = m ? byId(state, m.subjectId!) : undefined
  if (!other?.alive) return undefined
  // A quarrel already mended is not one to ease again (playtest 10: Calm on a pair at 100/100, for belief each time).
  // The same test that makes them pray for peace (playtest 13: they prayed on the lower feeling, Calm judged the average,
  // so "they have not quarrelled" on a prayer an hour old).
  const feeling = ((c.relationships[String(other.id)]?.affinity ?? 0) + (other.relationships[String(c.id)]?.affinity ?? 0)) / 2
  return grudge(c, other) || feeling < CALM_MENDED_AFFINITY ? other : undefined
}

function plentyTile(state: WorldState, t: OmenTarget): number | null {
  if (t.tile !== undefined) return t.tile
  const c = t.citizenId === undefined ? undefined : byId(state, t.citizenId)
  return c ? c.pos.y * state.map.width + c.pos.x : null
}

function plentyBushes(state: WorldState, tile: number): number[] {
  const { map } = state
  const at = { x: tile % map.width, y: Math.floor(tile / map.width) }
  const out: number[] = []
  map.resources.forEach((r, i) => {
    if (!r || r.kind !== 'berries' || r.stage === 'seedling' || r.stage === 'dead' || map.discovered[i] !== 1) return
    if (manhattan(at, { x: i % map.width, y: Math.floor(i / map.width) }) <= PLENTY_RADIUS) out.push(i)
  })
  return out
}

/**
 * Cast an omen between ticks. Validates, pays, applies, answers matching
 * prayers and records the act. The only way the player changes the world.
 */
export function castOmen(state: WorldState, omen: OmenKind, target: OmenTarget = {}): CastResult {
  const blocked = omenBlocked(state, omen, target)
  if (blocked) return { ok: false, reason: blocked }
  const s = state.spirit
  const cost = omenCost(state, omen)
  s.faith -= cost
  s.counters.omens++
  const prophet = s.prophetId === null ? undefined : byId(state, s.prophetId)
  const doubt = prophet?.alive ? (100 - prophet.belief) * MISREAD_PER_DOUBT : NO_PROPHET_MISREAD_PERMILLE
  const misread = nextInt(s.rng, 0, 999) < doubt
  const c = target.citizenId === undefined ? undefined : byId(state, target.citizenId)
  let at = c ? { x: c.pos.x, y: c.pos.y } : null
  const act: SpiritAct = { tick: state.tick, omen, answered: 0, misread }
  if (c) act.targetId = c.id
  // Other tribes believe only in miracles that met a real need (playtest 10: a tribe was won in one paused moment with
  // Dreams on the rested and Calms on friends): healing the ailing, a live quarrel mended, the truly exhausted, the land.
  // Strangers believe in help they needed (playtest 11: four Blessings on anyone turned a tribe in ten days, while
  // the panel promised healing and mending): Healing on the ailing, Blessing only as a couple's wish for a child.
  const partnerOf = c?.partnerId == null ? undefined : byId(state, c.partnerId)
  // Judged before the effect (it heals, rests, mends) for people; for the land, where it lands (known only below).
  const personNeed: boolean | null =
    omen === 'dream' ? (c?.needs.energy ?? 100) < PRAY_ENERGY_BELOW
    : omen === 'calm' ? c !== undefined && quarrelPartner(state, c, target.otherId) !== undefined
    : omen === 'healing' ? c !== undefined && ailing(c)
    : omen === 'blessing' ? Boolean(c && partnerOf && readyForChild(state, c, partnerOf))
    : null
  // Land omens: only where strangers go hungry (playtest 11: one Plenty on a well-fed stranger won 9 belief).
  const metNeed = (): boolean =>
    personNeed ?? state.citizens.some((w) => w.alive && w.tribe !== 0 && w.needs.satiety < PRAY_SATIETY_BELOW && (at === null || manhattan(w.pos, at) <= OMEN_WITNESS_RADIUS))
  // ── The effect: real changes to the world, misread or not.
  let answers: (p: Prayer) => boolean
  switch (omen) {
    case 'dream':
      act.effect = { energyFrom: Math.round(c!.needs.energy) }
      c!.needs.energy = Math.min(100, c!.needs.energy + DREAM_ENERGY)
      act.effect.energyTo = Math.round(c!.needs.energy)
      c!.needs.social = Math.min(100, c!.needs.social + DREAM_SOCIAL)
      if (!misread) c!.belief = clampBelief(c!.belief + DREAM_BELIEF)
      answers = (p) => p.kind === 'weariness' && (p.scope === 'tribe' || p.citizenId === c!.id)
      break
    case 'healing': {
      const wasSick = ailing(c!)
      const sickNow = (state.tribes.length > 0 ? faithful(state) : living(state)).filter(ailing).length // live, not the count it opened with
      act.effect = { healthFrom: Math.round(c!.needs.health) }
      c!.needs.health = Math.min(100, c!.needs.health + HEALING_HEALTH)
      act.effect.healthTo = Math.round(c!.needs.health)
      if (c!.sickUntil !== null) {
        c!.sickUntil = null // healing also ends an illness (schema v18)…
        c!.immuneUntil = state.tick + IMMUNE_DAYS * TICKS_PER_DAY // …and they won't catch it straight back (v22)
        act.effect.cured = 1
      }
      if (wasSick || act.effect.cured) s.counters.healed++ // someone who needed it (schema v19)
      // Their own prayer, or the tribe's petition about sickness if they were among the sick.
      // (One healing answers the tribe only when few are sick: a review found +7 belief for all, for 2 faith.)
      answers = (p) => p.kind === 'sickness' && (p.scope === 'tribe' ? wasSick && sickNow <= HEAL_ANSWERS_TRIBE_MAX_SICK : p.citizenId === c!.id)
      break
    }
    case 'calm': {
      // Answering the fear of strangers (no pair named) steadies the band; it doesn't mend some quarrel instead.
      const other = fearOpen(state) && c!.tribe === 0 && target.otherId === undefined ? undefined : quarrelPartner(state, c!, target.otherId)
      if (!other) {
        // No quarrel: Calm eases the tribe's fear of strangers (omenBlocked allows this only while it is open).
        act.effect = { courage: 1 }
        answers = (p) => p.kind === 'fear'
        break
      }
      const before = (c!.relationships[String(other.id)]?.affinity ?? 0) + (other.relationships[String(c!.id)]?.affinity ?? 0)
      for (const [a, b] of [[c!, other], [other, c!]] as const) {
        const r = a.relationships[String(b.id)]
        if (r) r.affinity = Math.min(100, r.affinity + CALM_AFFINITY)
      }
      const after = (c!.relationships[String(other.id)]?.affinity ?? 0) + (other.relationships[String(c!.id)]?.affinity ?? 0)
      act.effect = { otherId: other.id, affinityFrom: Math.round(before / 2), affinityTo: Math.round(after / 2) }
      // Their pair's prayer, or the tribe's petition about discord (calming any quarrel helps).
      answers = (p) =>
        p.kind === 'fear' || // calm is calm: mending a quarrel steadies the band too
        (p.kind === 'quarrel' &&
          (p.scope === 'tribe' || (p.citizenId === c!.id && p.otherId === other.id) || (p.citizenId === other.id && p.otherId === c!.id)))
      break
    }
    case 'plenty': {
      const tile = plentyTile(state, target)!
      act.tile = tile
      at = { x: tile % state.map.width, y: Math.floor(tile / state.map.width) }
      let grown = 0
      for (const i of plentyBushes(state, tile)) {
        const r = state.map.resources[i]!
        grown += r.max - r.amount
        r.amount = r.max
      }
      act.effect = { berries: grown, bushes: plentyBushes(state, tile).length }
      state.ledger.foodRegrown += grown // blessed growth is still growth: conservation holds
      state.map.version++
      answers = (p) => p.kind === 'hunger'
      break
    }
    case 'grove':
    case 'wildwood': {
      const tile = plentyTile(state, target)!
      act.tile = tile
      at = { x: tile % state.map.width, y: Math.floor(tile / state.map.width) }
      const planted = omen === 'grove' ? sowSeedlings(state, 'berries', tile, GROVE_RADIUS, GROVE_SEEDLINGS) : sowSeedlings(state, 'wood', tile, WILDWOOD_RADIUS, WILDWOOD_SEEDLINGS)
      act.effect = { seedlings: planted.length }
      // Pay only for what took root (a playtest: full price for 2 bushes of 6). Casting is player input, so replays are unaffected.
      const most = omen === 'grove' ? GROVE_SEEDLINGS : WILDWOOD_SEEDLINGS
      const refund = Math.floor((cost * (most - planted.length)) / most)
      if (refund > 0) {
        s.faith += refund
        act.effect.refund = refund
      }
      answers = () => false // new life for the years ahead, not an answer to today's need
      break
    }
    case 'sign': {
      // The Great Sign: seen across the island. Your people and every tribe you have met believe more (if the sign is
      // read rightly). It steadies a band afraid of strangers, and answers nothing else.
      let lifted = 0
      if (!misread) {
        for (const w of state.citizens) {
          if (!w.alive) continue
          const known = w.tribe === 0 || state.tribes.some((t) => t.id === w.tribe && t.metTick !== null)
          if (!known) continue
          w.belief = clampBelief(w.belief + SIGN_BELIEF)
          lifted++
        }
      }
      act.effect = { lifted }
      answers = (p) => p.kind === 'fear'
      break
    }
    case 'blessing': {
      const p = c!.personality
      // Blessed once: a second Blessing (to grant a wish) doesn't raise their traits again (a review: it stacked).
      const raise = (v: number) => (c!.blessed ? v : Math.round(Math.min(1, v + BLESSING_TRAIT) * TRAIT_PRECISION) / TRAIT_PRECISION)
      act.effect = { diligenceFrom: p.diligence, resilienceFrom: p.resilience }
      p.diligence = raise(p.diligence)
      p.resilience = raise(p.resilience)
      c!.blessed = true
      act.effect.diligenceTo = p.diligence
      act.effect.resilienceTo = p.resilience
      // A couple's wish for a child (v25): blessing either partner brings the child now.
      const wish = s.prayers.find((w) => w.kind === 'child' && (w.citizenId === c!.id || w.otherId === c!.id))
      const partner = wish ? byId(state, wish.citizenId === c!.id ? wish.otherId! : wish.citizenId) : undefined
      const born = wish && partner ? bearWished(state, c!, partner) : false
      if (born) act.effect.child = state.citizens[state.citizens.length - 1]!.id
      answers = (w) => born && w === wish
      break
    }
    case 'rain':
      {
        const days = seasonAt(state.tick) === 'winter' ? RAIN_WINTER_DAYS : RAIN_DAYS
        s.rainUntil = state.tick + days * TICKS_PER_DAY
        act.effect = { days }
      }
      answers = (p) => p.kind === 'hunger'
      break
  }
  // A miracle for someone of another tribe answers none of your people's prayers (V2 stage 3).
  if (c && c.tribe !== 0 && !turned(state, c.tribe)) answers = () => false
  // ── Answered prayers and belief.
  const answered = s.prayers.filter(answers)
  // Dilemmas: answering one prayer of a pair passes the other over — it closes now.
  const passedOver = s.prayers.filter((p) => p.rivalId !== undefined && !answers(p) && answered.some((a) => a.id === p.rivalId))
  s.prayers = s.prayers.filter((p) => !answers(p) && !passedOver.includes(p))
  for (const p of passedOver) {
    const who = byId(state, p.citizenId)
    const chosen = byId(state, answered.find((a) => a.id === p.rivalId)!.citizenId)
    if (!who?.alive || !chosen) continue
    who.belief = clampBelief(who.belief - PASSED_OVER_BELIEF)
    who.turnedAwayUntil = state.tick + TURNED_AWAY_DAYS * TICKS_PER_DAY // the choice holds (v24: they were healed from the grid at once)
    const rel = who.relationships[String(chosen.id)]
    if (rel) rel.affinity = Math.max(-100, rel.affinity - PASSED_OVER_AFFINITY)
    // Being passed over has a price beyond pride: their trouble goes on.
    if (p.kind === 'sickness' && who.sickUntil !== null) who.sickUntil += PASSED_OVER_ILL_DAYS * TICKS_PER_DAY
    if (p.kind === 'hunger') who.needs.satiety = Math.max(0, who.needs.satiety - PASSED_OVER_NEED)
    if (p.kind === 'weariness') who.needs.energy = Math.max(0, who.needs.energy - PASSED_OVER_NEED)
    if (p.kind === 'quarrel' && p.otherId !== undefined) {
      const grudge = who.relationships[String(p.otherId)]
      if (grudge) grudge.affinity = Math.max(-100, grudge.affinity - PASSED_OVER_AFFINITY)
    }
    pushEvent(state, 'passedOver', [who.id, chosen.id], { kind: p.kind })
  }
  act.answered = answered.length
  s.counters.answered += answered.length
  if (misread) s.counters.misread++
  const tribeAnswered = answered.some((p) => p.scope === 'tribe')
  // Thanks (v23, a playtest: "broke most of the time"): an answered prayer brings an offering back.
  // Never more than the omen cost less one (a review: half-price omens became free or profitable), nor above the vessel.
  const thanks = !misread && answered.length > 0 ? Math.max(0, Math.min(THANKS_FAITH, cost - 1, vesselCap(state) - s.faith)) : 0
  s.faith += thanks
  s.faithEarned += thanks
  if (thanks > 0) act.effect = { ...act.effect, thanks } // so the UI can say why less was spent than the price
  // Harmony's gift: once per act that mends a quarrel or answers the tribe (one Calm may answer a personal prayer
  // and the tribe's petition at once). Widened in v22: with most prayers about illness, Harmony starved.
  if (!misread && s.domain === 'harmony' && answered.some((p) => p.kind === 'quarrel' || p.scope === 'tribe')) for (const w of living(state)) w.belief = clampBelief(w.belief + HARMONY_QUARREL_BELIEF)
  for (const p of answered) {
    const who = byId(state, p.citizenId)
    if (p.scope === 'tribe') {
      if (!misread) for (const w of state.tribes.length > 0 ? faithful(state) : living(state)) w.belief = clampBelief(w.belief + TRIBE_ANSWERED_BELIEF)
      s.lastPetitionClosed = { kind: p.kind, tick: state.tick }
      pushEvent(state, 'prayerAnswered', [], { kind: p.kind, omen, scope: 'tribe', misread: misread ? 1 : 0 })
      continue
    }
    if (!who) continue
    if (!misread) who.belief = clampBelief(who.belief + ANSWERED_BELIEF)
    pushEvent(state, 'prayerAnswered', [who.id], { kind: p.kind, omen, scope: 'person', misread: misread ? 1 : 0 })
  }
  // (The Great Sign is its own witness: its belief is SIGN_BELIEF, not that plus every onlooker's. Playtest 12.)
  if (!misread && !tribeAnswered && omen !== 'sign') {
    const credited = new Set(answered.filter((p) => p.scope === 'person').map((p) => p.citizenId))
    for (const w of living(state)) {
      if (credited.has(w.id) || w === c) continue
      if (at === null || manhattan(w.pos, at) <= OMEN_WITNESS_RADIUS) w.belief = clampBelief(w.belief + WITNESS_BELIEF)
    }
  }
  // Other tribes (V2 stage 3): a miracle done for one of them, and every one of them who sees it, believes more.
  if (!misread && metNeed() && state.tribes.length > 0) {
    // Recorded, so the UI says "believes in you more" only when they do (playtest 12: a Blessing on a stranger with no
    // wish said so, and moved nothing).
    if (c && c.tribe !== 0) act.effect = { ...act.effect, strangerBelieved: 1 }
    if (c && c.tribe !== 0) c.belief = clampBelief(c.belief + STRANGER_MIRACLE_BELIEF)
    for (const w of state.citizens) {
      if (!w.alive || w.tribe === 0 || w === c || at === null || manhattan(w.pos, at) > OMEN_WITNESS_RADIUS) continue
      w.belief = clampBelief(w.belief + STRANGER_WITNESS_BELIEF)
    }
  }
  pushEvent(state, 'omen', c ? [c.id] : [], { omen, misread: misread ? 1 : 0, answered: answered.length })
  s.acts.push(act)
  if (s.acts.length > SPIRIT_ACTS_MAX) s.acts.splice(0, s.acts.length - SPIRIT_ACTS_MAX)
  checkGoals(state) // an answered prayer may reach a goal at once
  return { ok: true, act }
}
