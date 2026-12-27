import { TICKS_PER_DAY, TICKS_PER_YEAR, type WorldState } from '../../sim/index.ts'
import { formatDate } from '../format/calendar.ts'
import { Modal } from './Modal.tsx'

// The legacy (playtest 10: "a win/legacy screen so a player who wants to beat the game can finish"): when every goal
// of the world is reached, the island's story in numbers and names. Watching can go on; nothing is taken away.

interface Props {
  state: WorldState
  onClose: () => void
  onNewIsland: () => void
}

export function Legacy({ state, onClose, onNewIsland }: Props) {
  const s = state.spirit
  const mine = state.citizens.filter((c) => c.alive && c.tribe === 0)
  const oldest = mine.reduce<(typeof mine)[number] | null>((a, c) => (!a || c.bornTick < a.bornTick ? c : a), null)
  const devout = mine.reduce<(typeof mine)[number] | null>((a, c) => (!a || c.belief > a.belief ? c : a), null)
  const prophet = s.prophetId === null ? undefined : state.citizens.find((c) => c.id === s.prophetId)
  const turned = state.tribes.filter((t) => t.turnedTick !== undefined)
  const lost = state.tribes.filter((t) => t.lostTick !== undefined)
  const days = Math.floor(state.tick / TICKS_PER_DAY)
  const years = Math.round(state.tick / TICKS_PER_YEAR)
  const span = state.tick < TICKS_PER_YEAR * 0.75 ? `${days} days` : years <= 1 ? 'A year' : `${years} years`
  return (
    <Modal title="Your island's story" onClose={onClose} wide>
      <div className="legacy">
        <p className="intro-lead">
          {formatDate(state.tick)}. {span} since a small band came ashore and one of them, afraid of the dark, prayed.
        </p>
        <ul className="legacy-stats">
          <li>
            <strong className="num">{mine.length}</strong> people of your tribe live today
          </li>
          <li>
            <strong className="num">{state.population.counters.births}</strong> born on the island, <strong className="num">{state.population.counters.deaths}</strong> lost
          </li>
          <li>
            <strong className="num">{s.counters.answered}</strong> prayers answered of <strong className="num">{s.counters.prayers}</strong>
          </li>
          <li>
            <strong className="num">{s.counters.healed}</strong> healed by your hand
          </li>
          <li>
            <strong className="num">{s.counters.prophets}</strong> {s.counters.prophets === 1 ? 'prophet' : 'prophets'}
            {prophet?.alive ? `, ${prophet.name} speaking for you now` : ''}
          </li>
          {state.tribes.length > 0 && (
            <li>
              {turned.length > 0 ? `The ${turned.map((t) => t.name).join(' and ')} ${turned.length === 1 ? 'tribe follows' : 'tribes follow'} you` : 'No other tribe followed you'}
              {lost.length > 0 ? `; the ${lost.map((t) => t.name).join(' and ')} ${lost.length === 1 ? 'is' : 'are'} gone` : ''}
            </li>
          )}
          {state.spirit.domain && <li>You were the spirit of {state.spirit.domain === 'harvest' ? 'the Harvest' : state.spirit.domain === 'healing' ? 'Healing' : 'Harmony'}</li>}
        </ul>
        {(oldest || devout) && (
          <p className="small">
            {oldest && `${oldest.name} is the eldest now. `}
            {devout && devout !== oldest && `${devout.name} believes in you most.`}
          </p>
        )}
        <p className="small muted">Your people go on living. You can keep watching over them, or wake over a new island.</p>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onNewIsland}>
            A new island
          </button>
          <button type="button" className="btn primary-btn" onClick={onClose} autoFocus>
            Keep watching
          </button>
        </div>
      </div>
    </Modal>
  )
}
