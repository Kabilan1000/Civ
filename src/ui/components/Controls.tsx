import { useState, type ReactNode } from 'react'
import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { SPEEDS, TICKS_PER_DAY } from '../../sim/index.ts'
import { calendarHint, formatDate } from '../format/calendar.ts'
import type { ConfirmRequest } from './Modal.tsx'
import { prayerWaiting } from '../format/waiting.ts'
import { DEFAULT_WORLD_SIZE, WORLD_SIZES, type WorldSize } from '../format/worldSize.ts'

const pad = (n: number) => String(n).padStart(2, '0')
const PHASE_LABEL = { dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' } as const
const MAX_SEED = 40

function sizeOf(width: number, height: number): WorldSize {
  const hit = (Object.keys(WORLD_SIZES) as WorldSize[]).find((k) => WORLD_SIZES[k].width === width && WORLD_SIZES[k].height === height)
  return hit ?? DEFAULT_WORLD_SIZE
}

interface Props {
  controller: SimulationController
  snapshot: SimulationSnapshot
  onOpenSaves: (mode: 'save' | 'load') => void
  confirm: (request: ConfirmRequest) => void
  notify: (kind: 'ok' | 'error', text: string) => void
  /** Told when the player changes speed (the learning curve notes it). */
  onSpeed?: () => void
  /** Phones: more tools that live in the World menu (desktop shows them elsewhere). */
  extraTools?: ReactNode
}

/** A fresh random seed (UI only — the simulation itself never uses Math.random). */
function randomSeed(): string {
  const words = ['amber', 'birch', 'cove', 'dune', 'ember', 'fern', 'glade', 'heath', 'isle', 'juniper', 'kelp', 'larch', 'moss', 'nook', 'oak', 'pine']
  return `${words[Math.floor(Math.random() * words.length)]}-${Math.floor(Math.random() * 9000 + 1000)}`
}

function SeedRestart({ controller, unsaved, initialSeed, confirm, notify }: { controller: SimulationController; unsaved: boolean; initialSeed: string } & Pick<Props, 'confirm' | 'notify'>) {
  const [seed, setSeed] = useState(initialSeed)
  const [size, setSize] = useState<WorldSize>(() => sizeOf(controller.state.map.width, controller.state.map.height))
  const trimmed = seed.trim()
  const restart = () => {
    const go = () => {
      const { width, height, rivals, label } = WORLD_SIZES[size]
      controller.restart({ seed: trimmed, width, height, rivals })
      notify('ok', `New ${label.toLowerCase()} from seed “${trimmed}”. Paused: press Play to start.`)
    }
    // Always ask once a world has a story (playtest 11: right after an autosave, a 66-day world went without a word).
    if (unsaved || controller.state.tick > TICKS_PER_DAY) {
      confirm({
        title: unsaved ? 'Restart and discard progress?' : 'Start a new world?',
        message: unsaved
          ? 'The current world has progress that is not saved. Save it first if you want to keep it. Saved slots are never changed by restarting.'
          : 'This world is saved, and you can load it again later. Saved slots are never changed by restarting.',
        confirmLabel: 'Restart',
        danger: true,
        onConfirm: go,
      })
    } else go()
  }
  return (
    <form
      className="seed-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (trimmed) restart()
      }}
    >
      <input
        aria-label="Seed"
        title="World seed: the same seed always creates the same starting world"
        value={seed}
        maxLength={MAX_SEED}
        onChange={(e) => setSeed(e.target.value)}
        placeholder="seed"
      />
      <button type="button" onClick={() => setSeed(randomSeed())} title="Pick a random seed" aria-label="Random seed">
        🎲
      </button>
      <select aria-label="World size" title="Size of the next world" value={size} onChange={(e) => setSize(e.target.value as WorldSize)}>
        {(Object.keys(WORLD_SIZES) as WorldSize[]).map((k) => (
          <option key={k} value={k}>
            {WORLD_SIZES[k].label}
          </option>
        ))}
      </select>
      <button type="submit" disabled={!trimmed} title="Create a fresh world from this seed">
        Restart
      </button>
    </form>
  )
}

export function Controls({ controller, snapshot, onOpenSaves, confirm, notify, onSpeed, extraTools }: Props) {
  // On phones the world tools (seed, size, restart, save, load) fold into one menu so the speed row fits on screen
  // (playtest 10: 3×/10× were off the edge of a sideways-scrolling header). On wider screens they stay inline.
  const [worldOpen, setWorldOpen] = useState(false)
  return (
    <div className="controls" aria-label="Simulation controls">
      <span className="clock" aria-live="off" data-testid="clock" title={calendarHint(snapshot.tick)}>
        {/* A day runs dawn to dawn, so the small hours still belong to it: say so (playtest 11: "Spring 4 · 03:54" after
            "Spring 4 · 06:06" read as time going backwards). */}
        {snapshot.hour < 6 && 'Night of '}
        <span data-testid="clock-date">{formatDate(snapshot.tick)}</span> · {pad(snapshot.hour)}:{pad(snapshot.minute)} ·{' '}
        {snapshot.hour < 6 ? 'before dawn' : PHASE_LABEL[snapshot.phase]}
        <span className="clock-day" data-testid="clock-day">Day {snapshot.day}</span>
      </span>
      <button
        className="primary"
        onClick={() => controller.togglePause()}
        aria-pressed={snapshot.paused}
        aria-keyshortcuts="Space"
        title={snapshot.paused ? 'Resume the simulation (Space)' : 'Pause the simulation (Space)'}
      >
        {snapshot.paused ? 'Play' : 'Pause'}
      </button>
      <div className="segmented" role="group" aria-label="Simulation speed">
        {SPEEDS.map((s, i) => (
          <button
            key={s}
            onClick={() => {
              controller.setSpeed(s)
              // Picking a speed means "play at this speed" (a playtest), unless a prayer is waiting for an answer.
              if (controller.isPaused && !prayerWaiting(controller.state)) controller.setPaused(false)
              onSpeed?.()
            }}
            aria-pressed={snapshot.speed === s}
            aria-keyshortcuts={String(i + 1)}
            title={`${s}× speed (${i + 1})`}
            aria-label={`${s} times speed`}
          >
            {s}x
          </button>
        ))}
      </div>
      <button type="button" className="world-menu-toggle" aria-expanded={worldOpen} onClick={() => setWorldOpen((o) => !o)}>
        World ▾
      </button>
      <div className={`world-tools${worldOpen ? ' open' : ''}`}>
      {extraTools}
      {/* Re-mounted per world so the field shows the loaded/restarted world's seed. */}
      <SeedRestart key={snapshot.worldId} controller={controller} unsaved={snapshot.unsaved} initialSeed={snapshot.seed} confirm={confirm} notify={notify} />
      <button onClick={() => onOpenSaves('save')} title="Save the current world to a slot">
        Save{snapshot.unsaved ? ' •' : ''}
      </button>
      <button onClick={() => onOpenSaves('load')} title="Load a saved world">
        Load
      </button>
      </div>
    </div>
  )
}
