import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { getRivalTribes } from '../../sim/index.ts'
import { formatDate } from '../format/calendar.ts'
import { tribeColorCss } from '../format/tribes.ts'

interface Props {
  controller: SimulationController
  snapshot: SimulationSnapshot
  onShowTile: (tile: number) => void
}

/** Other tribes on the land (V2): only those your people have met. */
export function TribesPanel({ controller, snapshot, onShowTile }: Props) {
  void snapshot // re-render with the snapshot
  const tribes = getRivalTribes(controller.state)
  if (tribes.length === 0) return null
  const met = tribes.filter((t) => t.metTick !== null)
  return (
    <section className="panel tribes" aria-label="Other tribes">
      <div className="panel-head">
        <h2>Other tribes</h2>
        <span className="muted small">
          {met.length} of {tribes.length} found
        </span>
      </div>
      {met.length === 0 ? (
        <p className="muted small">Other tribes live somewhere on this land. Your explorers will find them.</p>
      ) : (
        <ul className="tribe-list">
          {met.map((t) => (
            <li key={t.id}>
              <span className="tribe-dot" style={{ background: tribeColorCss(t.id) }} aria-hidden />
              <span>
                <strong>The {t.name} tribe</strong>
                <span className="muted small">
                  {' '}
                  · {t.living === 0 ? 'none left' : `${t.living} ${t.living === 1 ? 'person' : 'people'}`} · found {formatDate(t.metTick!)}
                  {t.meetsYours && <span className="tribe-border"> · their land meets yours</span>}
                </span>
                <span className="tribe-relations muted small">
                  {t.friends === 0 ? 'No friends among your people yet' : `${t.friends} ${t.friends === 1 ? 'friendship' : 'friendships'} with your people`}
                  {t.lastVisitTick !== null && ` · last visit ${formatDate(t.lastVisitTick)}`}
                </span>
              </span>
              {t.campTile !== null && (
                <button type="button" className="chip" onClick={() => onShowTile(t.campTile!)} title="Show their camp on the map">
                  Show
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">They follow their own gods and do not pray to you. Lines on the map mark each tribe’s land; people forage on their own.</p>
    </section>
  )
}
