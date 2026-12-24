import { memo, useEffect, useRef, useState } from 'react'
import type { SimulationController } from '../../app/SimulationController.ts'
import { getPersonName } from '../../sim/index.ts'
import { formatDate } from '../format/calendar.ts'
import { newMoments, slowsDown, type Moment } from '../format/moments.ts'
import { describeEvent } from '../format/text.ts'

// Moment cards (overhaul O1): births, deaths, new couples and comings of age
// pop up over the map as they happen, each with "Follow". Optionally the
// game slows to 3× for births and deaths so they aren't missed at speed.

const CARD_MS = 9000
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
}

export const MomentCards = memo(function MomentCards({ controller, lastEventId, worldId, speed, paused, onFollow }: Props) {
  const [cards, setCards] = useState<Card[]>([])
  const [slow, setSlow] = useState(readSlow)
  const seen = useRef({ worldId, eventId: lastEventId })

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
    setCards((old) => [...old, ...fresh.map((m) => ({ ...m, shownAt: now }))].slice(-MAX_CARDS))
    if (slow && slowsDown(fresh, speed, paused)) controller.setSpeed(3)
  }, [controller, lastEventId, worldId, slow, speed, paused])

  // Cards fade after a while.
  useEffect(() => {
    if (cards.length === 0) return
    const next = Math.min(...cards.map((c) => c.shownAt)) + CARD_MS - Date.now()
    const t = window.setTimeout(() => setCards((old) => old.filter((c) => Date.now() - c.shownAt < CARD_MS)), Math.max(50, next))
    return () => window.clearTimeout(t)
  }, [cards])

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
          {state.citizens.some((x) => x.id === c.subjectId && x.alive) && (
            <button type="button" className="chip" onClick={() => onFollow(c.subjectId)}>
              Follow {nameOf(c.subjectId)}
            </button>
          )}
        </div>
      ))}
      <button type="button" className="chip moments-slow" aria-pressed={slow} onClick={toggleSlow} title="At 10× or 100×, drop to 3× when someone is born or dies">
        Slow for moments
      </button>
    </div>
  )
})
