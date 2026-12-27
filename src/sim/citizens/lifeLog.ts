// Life log (schema v14, overhaul O1). Every person keeps a short, durable
// record of the real events of their life, so the UI can tell their story
// long after the event feed has moved on. Entries are written in exactly one
// place — when the event itself is recorded (events.ts) — so nothing is
// inferred or invented. Pure bookkeeping: never read by any decision, never
// draws randomness.

import { LIFE_LOG_MAX } from '../constants.ts'
import type { Citizen, LifeEntry, SimEvent, WorldState } from '../types.ts'

function add(c: Citizen | undefined, entry: LifeEntry): void {
  if (!c) return
  c.life.push(entry)
  // Keep the first entry (how this life began) and the most recent ones.
  if (c.life.length > LIFE_LOG_MAX) c.life.splice(1, c.life.length - LIFE_LOG_MAX)
}

const byId = (state: WorldState, id: number) => state.citizens.find((c) => c.id === id)

/** Copy a recorded event into the life logs of the people it concerns. */
export function recordLife(state: WorldState, e: SimEvent): void {
  const [first, second, third] = e.citizenIds
  const at = e.tick
  switch (e.kind) {
    case 'worldCreated':
      for (const id of e.citizenIds) add(byId(state, id), { tick: at, kind: 'arrived' })
      return
    case 'born': {
      // citizenIds = [child, parent, parent]
      add(byId(state, first!), { tick: at, kind: 'born', otherIds: [second!, third!], ...(e.data?.blessed === 1 ? { data: { blessed: 1 } } : {}) })
      add(byId(state, second!), { tick: at, kind: 'childBorn', otherIds: [first!, third!] })
      add(byId(state, third!), { tick: at, kind: 'childBorn', otherIds: [first!, second!] })
      return
    }
    case 'cameOfAge':
    case 'roleChanged':
    case 'movedIn':
      add(byId(state, first!), { tick: at, kind: e.kind, ...(e.data ? { data: { ...e.data } } : {}) })
      return
    case 'visited':
      // citizenIds = [visitor, host who greeted them?]; data.tribe = whose camp (V2, playtest 10)
      add(byId(state, first!), { tick: at, kind: 'visited', ...(second !== undefined ? { otherIds: [second] } : {}), data: { tribe: Number(e.data?.tribe ?? 0) } })
      if (second !== undefined) add(byId(state, second), { tick: at, kind: 'visited', otherIds: [first!], data: { tribe: Number(e.data?.tribe ?? 0), hosted: 1 } })
      return
    case 'partnered':
    case 'friendship':
    case 'rivalry':
      add(byId(state, first!), { tick: at, kind: e.kind, otherIds: [second!] })
      add(byId(state, second!), { tick: at, kind: e.kind, otherIds: [first!] })
      return
    case 'discovered': {
      // Survey trips come often: consecutive ones merge into one running entry.
      const c = byId(state, first!)
      if (!c) return
      const tiles = Number(e.data?.tiles ?? 0)
      const last = c.life.at(-1)
      if (last?.kind === 'discovered' && last.data) {
        last.data.tiles = Number(last.data.tiles) + tiles
        last.data.surveys = Number(last.data.surveys) + 1
        last.data.until = at
        return
      }
      add(c, { tick: at, kind: 'discovered', data: { tiles, surveys: 1, until: at } })
      return
    }
    case 'died': {
      const dead = byId(state, first!)
      add(dead, { tick: at, kind: 'died', ...(e.data ? { data: { ...e.data } } : {}) })
      if (!dead) return
      const kin: [number | null | undefined, string][] = [
        [dead.partnerId, 'partner'],
        // To the dead person's parents they were a child; to their children, a parent.
        ...(dead.parentIds ?? []).map((p): [number, string] => [p, 'child']),
        ...dead.childIds.map((k): [number, string] => [k, 'parent']),
      ]
      for (const [id, relation] of kin) {
        const k = id == null ? undefined : byId(state, id)
        // The living remember their dead: the relation is what the dead person was to them.
        if (k?.alive) add(k, { tick: at, kind: 'lost', otherIds: [dead.id], data: { relation } })
      }
      return
    }
    case 'prophetChosen':
      add(byId(state, first!), { tick: at, kind: 'prophet' })
      return
    case 'omen':
      if (first !== undefined) add(byId(state, first), { tick: at, kind: 'blessed', ...(e.data ? { data: { ...e.data } } : {}) })
      return
    case 'passedOver':
      add(byId(state, first!), { tick: at, kind: 'passedOver', otherIds: [e.citizenIds[1]!], ...(e.data ? { data: { ...e.data } } : {}) })
      return
    case 'prayerAnswered':
      add(byId(state, first!), { tick: at, kind: 'answered', ...(e.data ? { data: { ...e.data } } : {}) })
      return
    default:
      return
  }
}
