import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { getRivalTribes, omenBlocked, omenCost, TURN_BELIEF } from '../../sim/index.ts'
import { resultText } from '../format/faith.ts'
import { formatDate } from '../format/calendar.ts'
import { tribeColorCss } from '../format/tribes.ts'

interface Props {
  controller: SimulationController
  snapshot: SimulationSnapshot
  onShowTile: (tile: number) => void
  notify: (kind: 'ok' | 'error', text: string) => void
}

/** Other tribes on the land (V2): only those your people have met. */
export function TribesPanel({ controller, snapshot, onShowTile, notify }: Props) {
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
                <span className="tribe-belief small">
                  {t.turnedTick !== null ? (
                    <strong className="tribe-turned">Follows you since {formatDate(t.turnedTick)}</strong>
                  ) : (
                    <>
                      Belief in you {t.belief}/{TURN_BELIEF}
                      <span className="tribe-belief-bar" aria-hidden>
                        <span style={{ width: `${Math.min(100, (100 * t.belief) / TURN_BELIEF)}%` }} />
                      </span>
                    </>
                  )}
                </span>
                {t.ailing.slice(0, 2).map((p) => {
                  const blocked = omenBlocked(controller.state, 'healing', { citizenId: p.id })
                  return (
                    <span key={p.id} className="tribe-sick small">
                      {p.name} is {p.health < 50 ? 'weak' : 'sick'} ({p.health} health)
                      <button
                        type="button"
                        className="chip"
                        disabled={blocked !== null}
                        title={blocked ?? 'A miracle they and everyone near them will see'}
                        onClick={() => {
                          const r = controller.castOmen('healing', { citizenId: p.id })
                          notify(r.ok ? 'ok' : 'error', r.ok ? resultText(controller.state, r.act) : `Healing: ${r.reason}.`)
                        }}
                      >
                        Heal · {omenCost(controller.state, 'healing')}
                      </button>
                    </span>
                  )
                })}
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
      <p className="muted small">They follow their own gods and never pray to you, but they see your miracles: every omen for one of them, and every one they witness, raises their belief. At {TURN_BELIEF} a tribe turns to you.</p>
    </section>
  )
}
