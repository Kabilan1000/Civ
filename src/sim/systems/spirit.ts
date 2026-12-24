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
//   • The prophet is the most devoted adult (belief ≥ PROPHET_MIN_BELIEF),
//     chosen at dawn when there is none.
//   • Omens (castOmen) are the player's acts: validated, paid for, applied
//     between ticks and recorded with their tick, so a world plus its acts
//     replays exactly. A misreading (the prophet's doubt, drawn from the
//     spirit's own RNG stream) still changes the world but earns no belief.
//
// Nothing here is read by any citizen decision: with no omens cast, every
// villager behaves exactly as before this system existed.

import {
  ANSWERED_BELIEF,
  WITNESS_BELIEF,
  BELIEF_BASELINE,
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
  MAX_OPEN_PRAYERS,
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
  PROPHET_MIN_BELIEF,
  RAIN_DAYS,
  SPIRIT_ACTS_MAX,
  TICKS_PER_DAY,
} from '../constants.ts'
import { lifeStage } from '../citizens/life.ts'
import { pushEvent } from '../events.ts'
import { manhattan } from '../grid.ts'
import { nextInt } from '../rng.ts'
import type { Citizen, OmenKind, Personality, Prayer, PrayerKind, RngState, SpiritAct, SpiritState, WorldState } from '../types.ts'

/** A world's spirit before anyone has prayed. */
export function newSpirit(rng: RngState): SpiritState {
  return {
    faith: 0,
    faithEarned: 0,
    faithCarry: 0,
    prophetId: null,
    prayers: [],
    nextPrayerId: 1,
    rainUntil: 0,
    acts: [],
    rng,
    counters: { prayers: 0, answered: 0, faded: 0, omens: 0, misread: 0 },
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

const living = (state: WorldState) => state.citizens.filter((c) => c.alive)
const byId = (state: WorldState, id: number) => state.citizens.find((c) => c.id === id)

// ── Per tick ────────────────────────────────────────────────────────────────

export function updateSpirit(state: WorldState): void {
  if (state.tick % TICKS_PER_DAY === 0 && state.tick > 0) dawn(state)
  if (state.tick % PRAYER_INTERVAL === 0) prayers(state)
}

function dawn(state: WorldState): void {
  const s = state.spirit
  const people = living(state)
  // Talking with the prophet yesterday strengthens belief.
  const prophet = s.prophetId === null ? undefined : byId(state, s.prophetId)
  for (const c of people) {
    if (prophet?.alive && c !== prophet && c.memories.some((m) => m.kind === 'chat' && m.subjectId === prophet.id && state.tick - m.tick <= TICKS_PER_DAY)) {
      c.belief = clampBelief(c.belief + PROPHET_CHAT_BELIEF)
    }
    if (c.belief > BELIEF_BASELINE) c.belief--
    else if (c.belief < BELIEF_BASELINE) c.belief++
  }
  // Faith from belief.
  s.faithCarry += people.reduce((n, c) => n + c.belief, 0)
  const earned = Math.floor(s.faithCarry / BELIEF_PER_FAITH)
  s.faithCarry -= earned * BELIEF_PER_FAITH
  s.faith += earned
  s.faithEarned += earned
  // A prophet when there is none (or they died).
  if (!prophet?.alive) {
    s.prophetId = null
    let best: Citizen | null = null
    for (const c of people) {
      if (lifeStage(state, c) === 'child' || c.belief < PROPHET_MIN_BELIEF) continue
      if (!best || c.belief > best.belief) best = c // ties: lower id (scanned first)
    }
    if (best) {
      s.prophetId = best.id
      pushEvent(state, 'prophetChosen', [best.id], { belief: best.belief })
    }
  }
}

/** The need a person would pray about now, with its urgency (lower = more urgent), or null. */
export function prayerNeed(state: WorldState, c: Citizen): { kind: PrayerKind; urgency: number; otherId?: number } | null {
  if (!c.alive) return null
  if (c.needs.health < PRAY_HEALTH_BELOW) return { kind: 'sickness', urgency: c.needs.health }
  if (c.needs.satiety < PRAY_SATIETY_BELOW) return { kind: 'hunger', urgency: 100 + c.needs.satiety }
  if (c.needs.energy < PRAY_ENERGY_BELOW) return { kind: 'weariness', urgency: 200 + c.needs.energy }
  const fight = c.memories.findLast((m) => m.kind === 'argument' && state.tick - m.tick <= TICKS_PER_DAY)
  if (fight?.subjectId !== undefined) {
    const other = byId(state, fight.subjectId)
    if (other?.alive) return { kind: 'quarrel', urgency: 300, otherId: other.id }
  }
  return null
}

function prayers(state: WorldState): void {
  const s = state.spirit
  // Close prayers: the dead pray no more; a need that passed closes quietly; an expired one in need fades.
  const keep: Prayer[] = []
  for (const p of s.prayers) {
    const c = byId(state, p.citizenId)
    const need = c ? prayerNeed(state, c) : null
    if (!c?.alive || !need || need.kind !== p.kind) continue
    if (state.tick >= p.expiresTick) {
      c.belief = clampBelief(c.belief - FADED_BELIEF)
      s.counters.faded++
      pushEvent(state, 'prayerFaded', [c.id], { kind: p.kind })
      continue
    }
    keep.push(p)
  }
  s.prayers = keep
  // New prayers, most urgent first (ties: lower id).
  if (s.prayers.length >= MAX_OPEN_PRAYERS) return
  const praying = new Set(s.prayers.map((p) => p.citizenId))
  const cooldown = PRAYER_COOLDOWN_DAYS * TICKS_PER_DAY
  const candidates: { c: Citizen; kind: PrayerKind; urgency: number; otherId?: number }[] = []
  for (const c of living(state)) {
    if (praying.has(c.id) || (c.lastPrayerTick !== null && state.tick - c.lastPrayerTick < cooldown)) continue
    const need = prayerNeed(state, c)
    if (need) candidates.push({ c, ...need })
  }
  candidates.sort((a, b) => a.urgency - b.urgency || a.c.id - b.c.id)
  for (const cand of candidates.slice(0, MAX_OPEN_PRAYERS - s.prayers.length)) {
    const p: Prayer = { id: s.nextPrayerId++, citizenId: cand.c.id, kind: cand.kind, tick: state.tick, expiresTick: state.tick + PRAYER_EXPIRE_DAYS * TICKS_PER_DAY }
    if (cand.otherId !== undefined) p.otherId = cand.otherId
    s.prayers.push(p)
    cand.c.lastPrayerTick = state.tick
    s.counters.prayers++
    pushEvent(state, 'prayed', cand.otherId === undefined ? [cand.c.id] : [cand.c.id, cand.otherId], { kind: cand.kind })
  }
}

// ── The player's acts ───────────────────────────────────────────────────────

export interface OmenTarget {
  citizenId?: number
  tile?: number
}

export type CastResult = { ok: true; act: SpiritAct } | { ok: false; reason: string }

export function omenUnlocked(state: WorldState, omen: OmenKind): boolean {
  return state.spirit.faithEarned >= OMENS[omen].unlock
}

/** Why this omen cannot be cast on this target right now, or null if it can. */
export function omenBlocked(state: WorldState, omen: OmenKind, target: OmenTarget): string | null {
  const s = state.spirit
  if (!omenUnlocked(state, omen)) return `unlocks after ${OMENS[omen].unlock} faith earned`
  if (s.faith < OMENS[omen].cost) return `needs ${OMENS[omen].cost} faith`
  const c = target.citizenId === undefined ? undefined : byId(state, target.citizenId)
  if (omen === 'dream' || omen === 'calm' || omen === 'healing') {
    if (!c?.alive) return 'choose a living person'
    if (omen === 'calm' && !lastQuarrel(state, c)) return 'they have no quarrel to ease'
    if (omen === 'healing' && c.needs.health >= 100) return 'they are not hurt'
  }
  if (omen === 'plenty') {
    const tile = plentyTile(state, target)
    if (tile === null) return 'choose a person or a place'
    if (plentyBushes(state, tile).length === 0) return 'no fruiting bushes on known land nearby'
  }
  if (omen === 'rain' && s.rainUntil > state.tick) return 'it is already raining'
  return null
}

function lastQuarrel(state: WorldState, c: Citizen): Citizen | undefined {
  const m = c.memories.findLast((x) => x.kind === 'argument' && x.subjectId !== undefined)
  const other = m ? byId(state, m.subjectId!) : undefined
  return other?.alive ? other : undefined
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
  s.faith -= OMENS[omen].cost
  s.counters.omens++
  const prophet = s.prophetId === null ? undefined : byId(state, s.prophetId)
  const doubt = prophet?.alive ? (100 - prophet.belief) * MISREAD_PER_DOUBT : NO_PROPHET_MISREAD_PERMILLE
  const misread = nextInt(s.rng, 0, 999) < doubt
  const c = target.citizenId === undefined ? undefined : byId(state, target.citizenId)
  let at = c ? { x: c.pos.x, y: c.pos.y } : null
  const act: SpiritAct = { tick: state.tick, omen, answered: 0, misread }
  if (c) act.targetId = c.id
  // ── The effect: real changes to the world, misread or not.
  let answers: (p: Prayer) => boolean
  switch (omen) {
    case 'dream':
      c!.needs.energy = Math.min(100, c!.needs.energy + DREAM_ENERGY)
      c!.needs.social = Math.min(100, c!.needs.social + DREAM_SOCIAL)
      if (!misread) c!.belief = clampBelief(c!.belief + DREAM_BELIEF)
      answers = (p) => p.citizenId === c!.id && p.kind === 'weariness'
      break
    case 'healing':
      c!.needs.health = Math.min(100, c!.needs.health + HEALING_HEALTH)
      answers = (p) => p.citizenId === c!.id && p.kind === 'sickness'
      break
    case 'calm': {
      const other = lastQuarrel(state, c!)!
      for (const [a, b] of [[c!, other], [other, c!]] as const) {
        const r = a.relationships[String(b.id)]
        if (r) r.affinity = Math.min(100, r.affinity + CALM_AFFINITY)
      }
      answers = (p) => p.kind === 'quarrel' && ((p.citizenId === c!.id && p.otherId === other.id) || (p.citizenId === other.id && p.otherId === c!.id))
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
      state.ledger.foodRegrown += grown // blessed growth is still growth: conservation holds
      state.map.version++
      answers = (p) => p.kind === 'hunger'
      break
    }
    case 'rain':
      s.rainUntil = state.tick + RAIN_DAYS * TICKS_PER_DAY
      answers = (p) => p.kind === 'hunger'
      break
  }
  // ── Answered prayers and belief.
  const answered = s.prayers.filter(answers)
  s.prayers = s.prayers.filter((p) => !answers(p))
  act.answered = answered.length
  s.counters.answered += answered.length
  if (misread) s.counters.misread++
  for (const p of answered) {
    const who = byId(state, p.citizenId)!
    if (!misread) who.belief = clampBelief(who.belief + ANSWERED_BELIEF)
    pushEvent(state, 'prayerAnswered', [who.id], { kind: p.kind, omen, misread: misread ? 1 : 0 })
  }
  if (!misread) {
    const credited = new Set(answered.map((p) => p.citizenId))
    for (const w of living(state)) {
      if (credited.has(w.id) || w === c) continue
      if (at === null || manhattan(w.pos, at) <= OMEN_WITNESS_RADIUS) w.belief = clampBelief(w.belief + WITNESS_BELIEF)
    }
  }
  pushEvent(state, 'omen', c ? [c.id] : [], { omen, misread: misread ? 1 : 0, answered: answered.length })
  s.acts.push(act)
  if (s.acts.length > SPIRIT_ACTS_MAX) s.acts.splice(0, s.acts.length - SPIRIT_ACTS_MAX)
  return { ok: true, act }
}
