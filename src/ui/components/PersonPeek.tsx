import type { SimulationController } from '../../app/SimulationController.ts'
import { whyNow } from '../format/why.ts'
import { personLabel } from '../format/person.ts'

interface Props {
  controller: SimulationController
  citizenId: number
  following: boolean
  onFollow: (id: number | null) => void
  onClose: () => void
}

/** A small card over the map for the person you tapped (playtest 11: on phones and tablets the full panel sits far
 *  below the map, so a tap seemed to show only a name). Hidden on wide screens, where the panel is beside the map. */
export function PersonPeek({ controller, citizenId, following, onFollow, onClose }: Props) {
  const state = controller.state
  const c = state.citizens.find((x) => x.id === citizenId)
  if (!c) return null
  const more = () => document.querySelector('.inspector')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <div className="person-peek" role="dialog" aria-label={`About ${c.name}`}>
      <div className="person-peek-head">
        <strong>{personLabel(state, c.id)}</strong>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="small">{whyNow(state, c)}</p>
      <div className="person-peek-actions">
        {c.alive && (
          <button type="button" className="chip" aria-pressed={following} onClick={() => onFollow(following ? null : c.id)}>
            {following ? 'Following · Stop' : `Follow ${c.name}`}
          </button>
        )}
        <button type="button" className="chip" onClick={more}>
          Life story ↓
        </button>
      </div>
    </div>
  )
}
