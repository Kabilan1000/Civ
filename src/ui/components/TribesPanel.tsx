import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { getRivalTribes, omenBlocked, omenCost, TICKS_PER_DAY, TURN_BELIEF, TURN_LAPSE_BELIEF, type WorldState } from '../../sim/index.ts'
import { resultText } from '../format/faith.ts'
import { formatDate } from '../format/calendar.ts'
import { tribeColorCss } from '../format/tribes.ts'

interface Props {
  controller: SimulationController
  snapshot: SimulationSnapshot
  onShowTile: (tile: number) => void
  notify: (kind: 'ok' | 'error', text: string) => void
}

/** After a month, which way an unfound tribe's smoke rises from your camp (playtest 10: on a Huge island the third
 *  tribe was never found, with no hint why). Reads only where camps stand; the people still have to walk there. */
function smokeHint(state: WorldState): string | null {
  if (state.tick < SMOKE_HINT_DAYS * TICKS_PER_DAY) return null
  const home = state.structures.find((x) => x.kind === 'campfire' && x.tribe === 0)
  const unmet = state.tribes.find((t) => t.metTick === null && t.lostTick === undefined)
  const fire = unmet && state.structures.find((x) => x.kind === 'campfire' && x.tribe === unmet.id)
  if (!home || !fire) return null
  const w = state.map.width
  const dx = (fire.tile % w) - (home.tile % w)
  const dy = Math.floor(fire.tile / w) - Math.floor(home.tile / w)
  const ns = Math.abs(dy) * 2 > Math.abs(dx) ? (dy < 0 ? 'north' : 'south') : ''
  const ew = Math.abs(dx) * 2 > Math.abs(dy) ? (dx < 0 ? 'west' : 'east') : ''
  return `Your explorers have seen smoke far to the ${ns && ew ? `${ns}-${ew}` : ns || ew}: another tribe lives there.`
}
const SMOKE_HINT_DAYS = 30

/** Other tribes on the land (V2): only those your people have met. */
export function TribesPanel({ controller, snapshot, onShowTile, notify }: Props) {
  void snapshot // re-render with the snapshot
  const tribes = getRivalTribes(controller.state)
  if (tribes.length === 0) return null
  const met = tribes.filter((t) => t.metTick !== null)
  const hint = smokeHint(controller.state)
  return (
    <section className="panel tribes" aria-label="Other tribes">
      <div className="panel-head">
        <h2>Other tribes</h2>
        <span className="muted small">
          {met.length} of {tribes.length} found
        </span>
      </div>
      {hint && <p className="small tribe-hint">{hint}</p>}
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
                  {t.living === 0 ? (
                    <strong className="muted">None of them are left{t.turnedTick !== null ? `: they had followed you since ${formatDate(t.turnedTick)}` : ''}.</strong>
                  ) : t.turnedTick !== null ? (
                    <span><strong className="tribe-turned">Follows you since {formatDate(t.turnedTick)}</strong> · belief {t.belief} · their belief feeds your faith, and their sick pray to you{t.belief < TURN_LAPSE_BELIEF + 4 ? <strong className="tribe-lapse"> · Drifting: below {TURN_LAPSE_BELIEF} they stop following you. Heal their sick.</strong> : ` · keep it above ${TURN_LAPSE_BELIEF} or they drift away`}</span>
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
      {tribes.every((t) => t.turnedTick !== null) ? (
        <p className="muted small">Every tribe on the island follows you. Their sick pray to you with your own people's.</p>
      ) : (
        <p className="muted small">Until they turn to you they follow their own gods, but they see your miracles. Heal their sick, mend their quarrels, grant a couple's wish: the one you help and everyone who sees it believe more. Help nobody needed wins nothing. At {TURN_BELIEF} a tribe turns to you.</p>
      )}
    </section>
  )
}
