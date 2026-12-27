import { useCallback, useEffect, useRef, useState } from 'react'
import { Autosaver } from '../app/Autosaver.ts'
import { useSimulation } from '../app/useSimulation.ts'
import { SaveStore } from '../persistence/storage.ts'
import { Controls } from './components/Controls.tsx'
import { TribesPanel } from './components/TribesPanel.tsx'
import type { WorldRenderer } from '../render/WorldRenderer.ts'
import { DEFAULT_WORLD_SIZE, WORLD_SIZES } from './format/worldSize.ts'
import { Dashboard } from './components/Dashboard.tsx'
import { EventFeed } from './components/EventFeed.tsx'
import { HistoryCharts } from './components/HistoryCharts.tsx'
import { LandPanel } from './components/LandPanel.tsx'
import { MomentCards } from './components/MomentCards.tsx'
import { Modal } from './components/Modal.tsx'
import { SpiritPanel } from './components/SpiritPanel.tsx'
import { TribeGoals } from './components/TribeGoals.tsx'
import { FirstSteps } from './components/FirstSteps.tsx'
import { Coach } from './components/Coach.tsx'
import type { TutorialStepId } from './format/tutorial.ts'
import { stepsShownByWorld, type StepId } from './format/learning.ts'
import { Inspector } from './components/Inspector.tsx'
import { MapView } from './components/MapView.tsx'
import { ConfirmDialog, type ConfirmRequest } from './components/Modal.tsx'
import { SaveDialog } from './components/SaveDialog.tsx'
import { selectedIn, type Selection } from './selection.ts'
import { shortcutFor } from './shortcuts.ts'
import { prayerWaiting } from './format/waiting.ts'
import { Legacy } from './components/Legacy.tsx'
import { TOUCH } from './format/touch.ts'
import { PersonPeek } from './components/PersonPeek.tsx'
import type { Speed } from '../sim/index.ts'

interface Toast {
  id: number
  kind: 'ok' | 'error'
  text: string
}

const INTRO_KEY = 'little-worlds:intro-seen'
const INTRO_KEY_JSON = INTRO_KEY // stored as '1' when seen
const PICKED_KEY = 'little-worlds:picked-someone'
const LEARNED_KEY = 'little-worlds:learned'
const SIMPLE_KEY = 'little-worlds:simple-view'
const GUIDE_HIDDEN_KEY = 'little-worlds:guide-hidden'
const TUTORIAL_KEY = 'little-worlds:tutorial'

/** Per-browser preferences: read and write JSON, never throwing (storage may be unavailable). */
function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return fallback
    if (key === INTRO_KEY_JSON) return (raw === '1' ? 'seen' : fallback) as T
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* preference only */
  }
}


/** The world a fresh visit starts in (V2: a large world). */
const FIRST_WORLD = { width: WORLD_SIZES[DEFAULT_WORLD_SIZE].width, height: WORLD_SIZES[DEFAULT_WORLD_SIZE].height, rivals: WORLD_SIZES[DEFAULT_WORLD_SIZE].rivals }

export default function App() {
  const { controller, snapshot } = useSimulation(FIRST_WORLD)
  const rendererRef = useRef<WorldRenderer | null>(null)
  const { width, height } = controller.state.config
  const [store] = useState(() => new SaveStore())
  const [autosaver] = useState(() => new Autosaver(controller, store))

  // UI-only state: which citizen is inspected, tied to the world it belongs to.
  const [selection, setSelection] = useState<Selection | null>(null)
  const selectedId = selectedIn(selection, snapshot.worldId)
  const [everPicked, setEverPicked] = useState(() => readJson<boolean>(PICKED_KEY, false))
  useEffect(() => {
    if (selectedId === null || everPicked) return
    setEverPicked(true) // eslint-disable-line react-hooks/set-state-in-effect -- remembered once, per browser
    try {
      localStorage.setItem(PICKED_KEY, 'true')
    } catch {
      /* preference only */
    }
  }, [selectedId, everPicked])
  const showTile = useCallback((tile: number) => rendererRef.current?.showTile(tile), [])
  const select = useCallback(
    (id: number | null) => setSelection(id === null ? null : { worldId: controller.currentWorldId, citizenId: id }),
    [controller],
  )

  // Learning curve (O2.5): first steps, simple view, guide visibility — per browser.
  const [learnedStored, setLearnedStored] = useState<Set<StepId>>(() => new Set(readJson<StepId[]>(LEARNED_KEY, [])))
  const learn = useCallback((id: StepId) => {
    setLearnedStored((old) => {
      if (old.has(id)) return old
      const next = new Set(old).add(id)
      writeJson(LEARNED_KEY, [...next])
      return next
    })
  }, [])
  const shownByWorld = stepsShownByWorld(controller.state)
  const learned = new Set<StepId>([...learnedStored, ...shownByWorld])
  useEffect(() => {
    // Keep what the world showed, so a new world doesn't un-learn it (storage only).
    // Also into memory: a restart used to un-tick steps until the page reloaded (playtest 10).
    const shown = stepsShownByWorld(controller.state)
    const all = new Set([...readJson<StepId[]>(LEARNED_KEY, []), ...shown])
    writeJson(LEARNED_KEY, [...all])
    setLearnedStored((old) => (shown.every((id) => old.has(id)) ? old : new Set([...old, ...shown]))) // eslint-disable-line react-hooks/set-state-in-effect -- mirrors storage
  }, [controller, snapshot.tick, snapshot.worldId])
  const [simple, setSimple] = useState(() => readJson<boolean>(SIMPLE_KEY, readJson<string>(INTRO_KEY_JSON, '') !== 'seen'))
  const toggleSimple = useCallback(() => {
    setSimple((v) => {
      writeJson(SIMPLE_KEY, !v)
      return !v
    })
  }, [])
  const [guide, setGuide] = useState(() => !readJson<boolean>(GUIDE_HIDDEN_KEY, false) && readJson<string | null>(TUTORIAL_KEY, null) === null)
  const hideGuide = useCallback(() => {
    setGuide(false)
    writeJson(GUIDE_HIDDEN_KEY, true)
  }, [])

  // Follow camera (O1): also UI-only, tied to its world.
  const [following, setFollowing] = useState<Selection | null>(null)
  const followId = selectedIn(following, snapshot.worldId)
  const follow = useCallback(
    (id: number | null) => {
      setFollowing(id === null ? null : { worldId: controller.currentWorldId, citizenId: id })
      if (id !== null) {
        setSelection({ worldId: controller.currentWorldId, citizenId: id })
        learn('follow')
      }
    },
    [controller, learn],
  )
  // Picking someone else on the map while following follows them instead.
  const pick = useCallback(
    (id: number | null) => {
      select(id)
      if (id !== null && following !== null) follow(id)
    },
    [select, follow, following],
  )

  // The opening (O2): shown once per browser, until dismissed.
  const [intro, setIntro] = useState(() => {
    try {
      return localStorage.getItem(INTRO_KEY) !== '1'
    } catch {
      return true
    }
  })
  // Nothing happens behind the opening (a playtest: the world ran on while they read it).
  useEffect(() => {
    if (!intro) return
    controller.setPaused(true)
    return () => controller.setPaused(false)
  }, [intro, controller])
  const closeIntro = useCallback(() => {
    setIntro(false)
    try {
      localStorage.setItem(INTRO_KEY, '1')
    } catch {
      /* preference only */
    }
  }, [])

  // The guided start: chosen in the intro; its step is kept per browser until finished or skipped.
  const [tutorial, setTutorial] = useState<TutorialStepId | null>(() => readJson<TutorialStepId | null>(TUTORIAL_KEY, null))
  const tutorialTo = useCallback((id: TutorialStepId | null) => {
    setTutorial(id)
    writeJson(TUTORIAL_KEY, id)
  }, [])
  const startGuided = useCallback(() => {
    closeIntro()
    tutorialTo('meet')
    setGuide(false) // the coach replaces the first-steps list meanwhile
  }, [closeIntro, tutorialTo])
  const endGuided = useCallback(() => {
    tutorialTo(null)
    setGuide(!readJson<boolean>(GUIDE_HIDDEN_KEY, false))
  }, [tutorialTo])

  const [saves, setSaves] = useState<'save' | 'load' | null>(null)
  // The legacy screen: opens by itself when the world's last goal is reached (a 'legacy' event), or from the goals panel.
  const [legacyOpen, setLegacyOpen] = useState(false)
  const legacySeen = useRef(-1)
  useEffect(() => {
    const e = controller.state.events.findLast((x) => x.kind === 'legacy')
    if (legacySeen.current === -1) legacySeen.current = e?.id ?? 0 // a loaded world that already reached it: don't pop up
    else if (e && e.id > legacySeen.current) {
      legacySeen.current = e.id
      controller.setPaused(true)
      setLegacyOpen(true)
    }
  }, [controller, snapshot.lastEventId])
  useEffect(() => {
    legacySeen.current = -1
  }, [snapshot.worldId])
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const spaceWarned = useRef(0)
  const notify = useCallback((kind: 'ok' | 'error', text: string) => setToast({ id: Date.now(), kind, text }), [])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 8000 : 4000)
    return () => window.clearTimeout(t)
  }, [toast])

  // Autosave lifecycle (one timer; stopped on unmount). Failures surface as a toast.
  useEffect(() => {
    autosaver.start()
    const unsubscribe = autosaver.subscribe(() => {
      const err = autosaver.getStatus().lastError
      if (err) notify('error', `Autosave failed: ${err.message}`)
    })
    // Best effort only: browsers may not complete work during page unload.
    const onHide = () => {
      if (controller.getSnapshot().unsaved) autosaver.saveNow()
    }
    window.addEventListener('pagehide', onHide)
    return () => {
      autosaver.stop()
      unsubscribe()
      window.removeEventListener('pagehide', onHide)
    }
  }, [autosaver, controller, notify])

  // Latest follow/selection for the key handler (read at key time, so the listener isn't re-attached).
  const followingRef = useRef(followId !== null)
  const selectedRef = useRef(selectedId)
  useEffect(() => {
    followingRef.current = followId !== null
    selectedRef.current = selectedId
  }, [followId, selectedId])
  // Keyboard shortcuts (see ui/shortcuts.ts). Escape inside a dialog is handled by the dialog.
  const dialogOpen = saves !== null || confirmRequest !== null || intro
  // A question waits with the world paused (playtest 10: time ran on behind "Restart and discard progress?").
  const pausedForDialog = useRef<object | null>(null) // the world we paused, so a restart or load stays paused
  useEffect(() => {
    if (confirmRequest !== null && !controller.isPaused) {
      controller.setPaused(true)
      pausedForDialog.current = controller.state
    } else if (confirmRequest === null && pausedForDialog.current !== null) {
      const same = pausedForDialog.current === controller.state
      pausedForDialog.current = null
      if (same) controller.setPaused(false)
    }
  }, [confirmRequest, controller])
  // Was focus last moved by a pointer (click) or the keyboard (Tab)? Chrome marks a clicked button
  // :focus-visible as soon as a key is pressed, so that can't tell (a playtest: Space pressed the button).
  const byPointer = useRef(false)
  useEffect(() => {
    const onPointer = () => {
      byPointer.current = true
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') byPointer.current = false
      const target = e.target as HTMLElement | null
      const action = shortcutFor({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        targetTag: target?.tagName,
        targetEditable: target?.isContentEditable,
        targetRole: target?.getAttribute?.('role') ?? null,
        targetFocusVisible: !byPointer.current,
        dialogOpen,
      })
      if (!action) return
      e.preventDefault()
      if (action === 'togglePause') {
        // A playtest: Space while reading a prayer resumed the game and the prayer ran out. While paused with a
        // prayer that can be answered, the first Space only warns; a second within a few seconds plays on.
        const waiting = controller.isPaused && prayerWaiting(controller.state)
        if (waiting && Date.now() - spaceWarned.current > 4000) {
          spaceWarned.current = Date.now()
          notify('ok', 'A prayer is waiting for your answer. Press Space again to play on without answering.')
        } else controller.togglePause()
      }
      else if (action.startsWith('speed')) {
        controller.setSpeed(Number(action.slice(5)) as Speed)
        // Picking a speed means "play at this speed" (a playtest), unless a prayer is waiting for an answer.
        if (controller.isPaused && !prayerWaiting(controller.state)) controller.setPaused(false)
      }
      if (action === 'togglePause' || action.startsWith('speed')) learn('pace')
      else if (action === 'deselect') {
        if (followingRef.current) {
          setFollowing(null)
          rendererRef.current?.resetView('camp') // "Esc zooms back out", as the guide says (playtest 11)
        } else setSelection(null)
      } else if (action === 'follow') {
        if (followingRef.current) setFollowing(null)
        else if (selectedRef.current !== null) follow(selectedRef.current)
      }
    }
    // A button clicked with the mouse or a finger gives focus back, so Space plays/pauses instead of pressing it again
    // (playtest 11: Space re-pressed the last clicked button). Outside dialogs only: a dialog keeps its focus.
    const onClick = (e: MouseEvent) => {
      const b = (e.target as HTMLElement | null)?.closest?.('button')
      if (e.detail > 0 && b && !b.closest('.modal') && document.activeElement === b) b.blur()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('click', onClick)
    }
  }, [controller, dialogOpen, follow, learn, notify])

  // Dev-only handle for automated browser checks (stripped from production builds).
  useEffect(() => {
    if (import.meta.env.DEV) {
      ;(window as unknown as { __littleWorlds?: unknown }).__littleWorlds = { controller, store, autosaver }
    }
  }, [controller, store, autosaver])

  const inspector = <Inspector controller={controller} snapshot={snapshot} selectedId={selectedId} onSelect={select} onTab={(t) => t === 'story' && learn('story')} />

  return (
    <div className="app">
      <header className="topbar">
        <h1>Little Worlds</h1>
        <Controls
          controller={controller}
          snapshot={snapshot}
          onOpenSaves={setSaves}
          confirm={setConfirmRequest}
          notify={notify}
          onSpeed={() => learn('pace')}
          extraTools={
            <button type="button" className="phone-only" aria-pressed={!simple} onClick={toggleSimple}>
              {simple ? 'Show village details' : 'Hide village details'}
            </button>
          }
        />
        <button type="button" className="chip details-chip" aria-pressed={!simple} onClick={toggleSimple} title="Show or hide the village's history and land charts">
          Village details
        </button>
      </header>

      <main className="layout">
        <div className="world-col">
          <MapView controller={controller} aspect={`${width} / ${height}`} selectedId={selectedId} onSelect={pick} followId={followId} onFollow={follow} onRenderer={(r) => (rendererRef.current = r)}>
            {selectedId !== null && <PersonPeek controller={controller} citizenId={selectedId} following={followId === selectedId} onFollow={follow} onStop={() => { follow(null); rendererRef.current?.resetView('camp') }} onClose={() => { follow(null); select(null) }} />}
            {/* Until the first tap on a person, the map says how (playtest 10: a phone player tapped nothing, then left). */}
            {!everPicked && !intro && (tutorial === null || tutorial === 'done') && (
              <div className="tap-hint" aria-hidden>
                {TOUCH ? 'Tap a person to meet them' : 'Click a person to meet them'}
              </div>
            )}
            <MomentCards controller={controller} lastEventId={snapshot.lastEventId} worldId={snapshot.worldId} speed={snapshot.speed} paused={snapshot.paused} guided={tutorial !== null && tutorial !== 'done' && !intro} onFollow={follow} onShowTile={showTile} />
          </MapView>
          <div className={`below-map${simple ? ' simple' : ''}`}>
            <EventFeed controller={controller} lastEventId={snapshot.lastEventId} worldId={snapshot.worldId} onSelect={select} />
            {!simple && <HistoryCharts controller={controller} historyTick={snapshot.historyTick} worldId={snapshot.worldId} />}
            {!simple && <LandPanel controller={controller} historyTick={snapshot.historyTick} worldId={snapshot.worldId} />}
          </div>
        </div>
        <aside className="sidebar">
          {guide && <FirstSteps learned={learned} simple={simple} onShowDetails={toggleSimple} onDismiss={hideGuide} />}
          <SpiritPanel controller={controller} snapshot={snapshot} selectedId={selectedId} onSelect={select} notify={notify} />
          <TribesPanel controller={controller} snapshot={snapshot} onShowTile={(tile) => rendererRef.current?.showTile(tile)} notify={notify} />
          {/* The person you picked comes first (a playtest found the inspector below the fold). */}
          {selectedId !== null && inspector}
          <TribeGoals controller={controller} snapshot={snapshot} onLegacy={() => setLegacyOpen(true)} />
          <Dashboard snapshot={snapshot} />
          {selectedId === null && inspector}
        </aside>
      </main>

      <footer className="footer" aria-label="Keyboard shortcuts">
        <span><kbd>Space</kbd> play / pause</span>
        <span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> speed 1× / 3× / 10× / 100×</span>
        <span><kbd>F</kbd> follow the selected citizen</span>
        <span><kbd>Esc</kbd> stop following, close dialog or deselect</span>
        <span className="muted">Click a citizen to inspect them</span>
      </footer>

      {intro && (
        <Modal title="A spirit wakes" onClose={closeIntro}>
          <div className="intro">
            {/* Short on purpose (playtest 10: a phone player skipped a wall of story and never learned what to do). */}
            <p className="intro-lead">
              A small band has come ashore on your island. You are its spirit: you can't command them, but <strong>when they pray, you answer</strong> with small miracles.
            </p>
            <ul>
              <li>They live, love and quarrel on their own. Tap anyone to meet them.</li>
              <li>Answered prayers make them believe; belief is your strength (<strong>faith</strong>).</li>
              <li>Other tribes live on the island too. Win them over.</li>
            </ul>
            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  closeIntro()
                  // Watching starts at 3×, so the first prayer comes within about a minute (playtest 10: at 1× it took
                  // three, and an impatient player had left by then).
                  controller.setSpeed(3)
                  controller.setPaused(false)
                }}
              >
                Just watch
              </button>
              <button type="button" className="btn primary-btn" onClick={startGuided} autoFocus>
                Guided start · 2 min
              </button>
            </div>
          </div>
        </Modal>
      )}

      {tutorial && !intro && (
        <Coach controller={controller} snapshot={snapshot} selected={selectedId !== null} step={tutorial} onStep={tutorialTo} onEnd={endGuided} />
      )}

      {saves && (
        <SaveDialog
          mode={saves}
          controller={controller}
          store={store}
          autosaver={autosaver}
          unsaved={snapshot.unsaved}
          onClose={() => setSaves(null)}
          confirm={setConfirmRequest}
          notify={notify}
        />
      )}
      {legacyOpen && (
        <Legacy
          state={controller.state}
          onClose={() => setLegacyOpen(false)}
          onNewIsland={() => {
            setLegacyOpen(false)
            const { width, height, rivals } = controller.state.config
            controller.restart({ seed: `isle-${Math.floor(Math.random() * 9000 + 1000)}`, width, height, rivals }) // UI-only randomness
          }}
        />
      )}
      {confirmRequest && <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />}
      {toast && (
        <div key={toast.id} className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.text}
          <button type="button" className="icon-button" onClick={() => setToast(null)} aria-label="Dismiss">×</button>
        </div>
      )}
    </div>
  )
}
