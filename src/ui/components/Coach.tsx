import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { TOUCH } from '../format/touch.ts'
import { currentTutorialStep, nextTutorialStep, tutorialStep, TUTORIAL, type TutorialStepId } from '../format/tutorial.ts'

// The guided start's coach: one bubble beside one spotlighted element.

interface Props {
  controller: SimulationController
  snapshot: SimulationSnapshot
  selected: boolean
  step: TutorialStepId
  onStep: (id: TutorialStepId) => void
  onEnd: () => void
}

interface Place {
  top: number
  left: number
  width: number
}

const BUBBLE_W = 300

export function Coach({ controller, snapshot, selected, step, onStep, onEnd }: Props) {
  const state = controller.state
  const facts = { selected, speed: snapshot.speed, paused: snapshot.paused }
  const shown = currentTutorialStep(step, state, facts)
  const s = tutorialStep(shown)
  const index = TUTORIAL.findIndex((x) => x.id === shown)

  // Remember progress made by doing (the parent stores it).
  useEffect(() => {
    if (shown !== step) onStep(shown)
  }, [shown, step, onStep])

  // Pause on reading steps; resume on the first non-reading step after one we paused. Decided in the new
  // step from the controller's live state (a review: two reading steps in a row left the second running).
  const pausedByUs = useRef(false)
  useEffect(() => {
    if (s.pause) {
      if (!controller.isPaused) {
        controller.setPaused(true)
        pausedByUs.current = true
      }
    } else if (pausedByUs.current) {
      pausedByUs.current = false
      controller.setPaused(false)
    }
  }, [shown, s.pause, controller])
  useEffect(
    () => () => {
      if (pausedByUs.current) controller.setPaused(false) // the guide closed while it held the pause
    },
    [controller],
  )

  // Spotlight the target and place the bubble beside it.
  const [place, setPlace] = useState<Place | null>(null)
  // Re-place on scroll and resize (while paused, no snapshot would trigger it).
  const [moved, setMoved] = useState(0)
  useEffect(() => {
    const bump = () => setMoved((n) => n + 1)
    window.addEventListener('scroll', bump, true)
    window.addEventListener('resize', bump)
    return () => {
      window.removeEventListener('scroll', bump, true)
      window.removeEventListener('resize', bump)
    }
  }, [])
  const scrolledFor = useRef<string | null>(null)
  useLayoutEffect(() => {
    const el = s.target ? document.querySelector<HTMLElement>(s.target) : null
    let next: Place | null = null
    if (el) {
      el.classList.add('coach-target')
      if (scrolledFor.current !== shown) {
        scrolledFor.current = shown
        el.scrollIntoView({ block: 'nearest' }) // instant: the bubble is placed from where it ends up
      }
      const r = el.getBoundingClientRect()
      const vw = window.innerWidth
      if (vw < 800) next = { top: -1, left: 8, width: vw - 16 } // bottom sheet
      else if (r.left > vw / 2) next = { top: Math.max(8, r.top), left: Math.max(8, r.left - BUBBLE_W - 14), width: BUBBLE_W }
      else if (r.height < 260) next = { top: r.bottom + 12, left: Math.max(8, Math.min(r.left, vw - BUBBLE_W - 8)), width: BUBBLE_W } // below a small target, never over it
      else next = { top: Math.max(8, r.bottom - 220), left: r.left + 16, width: BUBBLE_W } // inside a big one (the map), at its bottom
    }
    // Measured from the DOM, so it can only be set after layout (the case layout effects exist for).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlace((old) => (old === next || (old && next && old.top === next.top && old.left === next.left && old.width === next.width) ? old : next))
    return () => el?.classList.remove('coach-target')
  }, [s.target, shown, snapshot.tick, snapshot.paused, selected, moved])

  const style =
    place === null
      ? undefined
      : place.top === -1
        ? { left: place.left, width: place.width, bottom: 8 }
        : { top: place.top, left: place.left, width: place.width }
  const last = shown === 'done'
  return (
    <div className={`coach${place === null ? ' coach-floating' : ''}`} style={style} role="dialog" aria-label={`Guided start: ${s.title}`}>
      <div className="coach-head">
        <span className="coach-step num">
          {index + 1}/{TUTORIAL.length}
        </span>
        <strong>{s.title}</strong>
      </div>
      <p>{s.text(state, TOUCH)}</p>
      <div className="coach-actions">
        {/* The last card's own button is the primary one (a playtest closed a nearby toast instead and the card stayed). */}
        <button type="button" className={last ? 'btn primary-btn' : 'chip'} onClick={onEnd}>
          {last ? 'Play on' : 'Skip guide'}
        </button>
        {!s.doneWhen && !last && (
          <button
            type="button"
            className="btn primary-btn"
            onClick={() => {
              const n = nextTutorialStep(shown)
              if (n === null) onEnd()
              else onStep(n)
            }}
          >
            Got it
          </button>
        )}
        {last && (
          <button type="button" className="btn primary-btn" onClick={onEnd}>
            Play
          </button>
        )}
      </div>
    </div>
  )
}
