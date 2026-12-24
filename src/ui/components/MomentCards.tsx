import { memo, useEffect, useRef, useState } from 'react'
import type { SimulationController } from '../../app/SimulationController.ts'
import { getPersonName, OMENS, type SimEvent } from '../../sim/index.ts'
import { answerFor, OMEN_INFO } from '../format/faith.ts'
import { formatDate } from '../format/calendar.ts'
import { newMoments, slowsDown, type Moment } from '../format/moments.ts'
import { describeEvent } from '../format/text.ts'

// Moment cards (overhaul O1): births, deaths, new couples and comings of age
// pop up over the map as they happen, each with "Follow". Optionally the
// game slows to 3× for births and deaths so they aren't missed at speed.

/** Answer a prayer straight from its card, if it is still open (O2). */
function AnswerButton({ controller, prayerOf, onAnswered }: { controller: SimulationController; prayerOf: SimEvent; onAnswered: () => void }) {
  const state = controller.state
  const prayer = state.spirit.prayers.find((p) => p.citizenId === prayerOf.citizenIds[0] && p.tick === prayerOf.tick)
  if (!prayer) return <span className="muted small">No longer praying.</span>
  const a = answerFor(state, prayer)
  return (
    <button
      type="button"
      className="chip answer-chip"
      disabled={a.blocked !== null}
      title={a.blocked ?? OMEN_INFO[a.omen].does}
      onClick={() => {
        if (controller.castOmen(a.omen, a.target).ok) onAnswered()
      }}
    >
      Answer: {OMEN_INFO[a.omen].name} · {OMENS[a.omen].cost}
    </button>
  )
}

const CARD_MS = 12000
const MAX_CARDS = 3
const SLOW_KEY = 'little-worlds:slow-for-moments'

function readSlow(): boolean {
  try {
    return localStorage.getItem(SLOW_KEY) === '1'
  } catch {
    return false
  }
}

interface Props {
  controller: SimulationController
  lastEventId: number
  worldId: number
  speed: number
  paused: boolean
  onFollow: (id: number) => void
}

interface Card extends Moment {
  shownAt: number
  /** Paused time already elapsed when the card appeared. */
  pausedBase: number
}

export const MomentCards = memo(function MomentCards({ controller, lastEventId, worldId, speed, paused, onFollow }: Props) {
  const [cards, setCards] = useState<Card[]>([])
  const [slow, setSlow] = useState(readSlow)
  const seen = useRef({ worldId, eventId: lastEventId })
  // Real time spent paused does not age cards: you may be deciding how to answer a prayer.
  const pauseStart = useRef<number | null>(null) // set by the effect below
  const pausedTotal = useRef(0)
  useEffect(() => {
    if (paused && pauseStart.current === null) pauseStart.current = Date.now()
    if (!paused && pauseStart.current !== null) {
      pausedTotal.current += Date.now() - pauseStart.current
      pauseStart.current = null
    }
  }, [paused])
  const ageOf = (c: Card, now: number) => now - c.shownAt - (pausedTotal.current - c.pausedBase) - (pauseStart.current === null ? 0 : now - pauseStart.current)

  // New moments since the last look. A different world starts from its current events (no backlog).
  useEffect(() => {
    if (seen.current.worldId !== worldId) {
      seen.current = { worldId, eventId: lastEventId }
      setCards([])
      return
    }
    const fresh = newMoments(controller.state.events, seen.current.eventId, MAX_CARDS)
    seen.current.eventId = lastEventId
    if (fresh.length === 0) return
    const now = Date.now() // UI timing only
    const base = pausedTotal.current + (pauseStart.current === null ? 0 : now - pauseStart.current)
    setCards((old) => [...old, ...fresh.map((m) => ({ ...m, shownAt: now, pausedBase: base }))].slice(-MAX_CARDS))
    if (slow && slowsDown(fresh, speed, paused)) controller.setSpeed(3)
  }, [controller, lastEventId, worldId, slow, speed, paused])

  // Cards fade after CARD_MS of unpaused time.
  useEffect(() => {
    if (paused || cards.length === 0) return
    const now = Date.now()
    const next = Math.min(...cards.map((c) => CARD_MS - ageOf(c, now)))
    const t = window.setTimeout(() => setCards((old) => old.filter((c) => ageOf(c, Date.now()) < CARD_MS)), Math.max(50, next))
    return () => window.clearTimeout(t)
  }, [cards, paused]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggleSlow = () => {
    const v = !slow
    setSlow(v)
    try {
      localStorage.setItem(SLOW_KEY, v ? '1' : '0')
    } catch {
      /* preference only */
    }
  }

  const state = controller.state
  const nameOf = (id: number) => getPersonName(state, id)
  return (
    <div className="moments" aria-live="polite" aria-label="Moments">
      {cards.map((c) => (
        <div key={c.event.id} className={`moment moment-${c.kind}`}>
          <div className="moment-head">
            <strong>{c.title}</strong>
            <span className="muted small">{formatDate(c.event.tick)}</span>
          </div>
          <p>{describeEvent(c.event, nameOf).map((s) => (typeof s === 'string' ? s : s.name)).join('')}</p>
          <div className="moment-actions">
            {c.kind === 'prayed' && <AnswerButton controller={controller} prayerOf={c.event} onAnswered={() => setCards((old) => old.filter((x) => x !== c))} />}
            {state.citizens.some((x) => x.id === c.subjectId && x.alive) && (
              <button type="button" className="chip" onClick={() => onFollow(c.subjectId)}>
                Follow {nameOf(c.subjectId)}
              </button>
            )}
          </div>
        </div>
      ))}
      <button type="button" className="chip moments-slow" aria-pressed={slow} onClick={toggleSlow} title="At 10× or 100×, drop to 3× when someone is born, dies or prays">
        Slow for moments
      </button>
    </div>
  )
})
