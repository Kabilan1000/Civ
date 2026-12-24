import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { BELIEF_PER_FAITH, OMENS, omenBlocked, omenUnlocked, TICKS_PER_DAY, type OmenKind, type OmenTarget } from '../../sim/index.ts'
import { answerFor, nextUnlock, OMEN_INFO, OMEN_ORDER, openStories } from '../format/faith.ts'
import { PRAYER_TEXT } from '../format/text.ts'
import { CitizenLink } from './CitizenLink.tsx'

// The Spirit (overhaul O2): faith, the prophet, prayers waiting for an
// answer, the omens, and the band's open stories. The only place the player
// acts on the world — every act goes through SimulationController.castOmen.

interface Props {
  controller: SimulationController
  snapshot: SimulationSnapshot
  selectedId: number | null
  onSelect: (id: number) => void
  notify: (kind: 'ok' | 'error', text: string) => void
}

function timeLeft(ticks: number): string {
  const hours = Math.max(0, Math.round((ticks / TICKS_PER_DAY) * 24))
  return hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours}h`
}

export function SpiritPanel({ controller, snapshot, selectedId, onSelect, notify }: Props) {
  const state = controller.state
  void snapshot.tick // re-read the world on every published snapshot
  const s = state.spirit
  const living = state.citizens.filter((c) => c.alive)
  const nextDawn = Math.floor((s.faithCarry + living.reduce((n, c) => n + c.belief, 0)) / BELIEF_PER_FAITH)
  const prophet = s.prophetId === null ? undefined : state.citizens.find((c) => c.id === s.prophetId && c.alive)
  const selected = selectedId === null ? undefined : state.citizens.find((c) => c.id === selectedId && c.alive)
  const unlock = nextUnlock(state)
  const stories = openStories(state)

  const cast = (omen: OmenKind, target: OmenTarget) => {
    const r = controller.castOmen(omen, target)
    if (!r.ok) return notify('error', `${OMEN_INFO[omen].name}: ${r.reason}.`)
    const answered = r.act.answered ? ` ${r.act.answered} prayer${r.act.answered === 1 ? '' : 's'} answered.` : ''
    notify('ok', r.act.misread ? `${OMEN_INFO[omen].name} came to pass — but the prophet misread the sign, and no one thanked the spirit.` : `The spirit sent ${OMEN_INFO[omen].name}.${answered}`)
  }

  return (
    <section className="panel spirit" aria-label="The spirit">
      <div className="panel-title-row">
        <h2>The Spirit</h2>
        <span className="faith num" title={`Faith is earned each dawn from everyone's belief (one point per ${BELIEF_PER_FAITH}). ${s.faithEarned} earned so far.`}>
          <span className="faith-value">{s.faith}</span> faith <span className="muted small">· +{nextDawn} at dawn</span>
        </span>
      </div>

      <p className="prophet small">
        {prophet ? (
          <>
            Prophet: <CitizenLink id={prophet.id} name={prophet.name} onSelect={onSelect} /> <span className="muted">(belief {prophet.belief})</span>
          </>
        ) : (
          <span className="muted">No prophet yet: answer prayers, and the most devoted will speak for you.</span>
        )}
      </p>

      <h3>Prayers</h3>
      {s.prayers.length === 0 ? (
        <p className="empty">No one is praying right now. Prayers rise from real hardship: sickness, hunger, weariness, quarrels.</p>
      ) : (
        <ul className="prayers">
          {s.prayers.map((p) => {
            const who = state.citizens.find((c) => c.id === p.citizenId)
            const other = p.otherId === undefined ? undefined : state.citizens.find((c) => c.id === p.otherId)
            const a = answerFor(state, p)
            return (
              <li key={p.id}>
                <span>
                  {who ? <CitizenLink id={who.id} name={who.name} onSelect={onSelect} /> : 'Someone'} prays {PRAYER_TEXT[p.kind]}
                  {other && <> with <CitizenLink id={other.id} name={other.name} onSelect={onSelect} /></>}
                  <span className="muted small"> · fades in {timeLeft(p.expiresTick - state.tick)}</span>
                </span>
                <button type="button" className="btn answer" disabled={a.blocked !== null} title={a.blocked ?? OMEN_INFO[a.omen].does} onClick={() => cast(a.omen, a.target)}>
                  {OMEN_INFO[a.omen].name} · {OMENS[a.omen].cost}
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <h3>Omens</h3>
      <div className="omens">
        {OMEN_ORDER.map((omen) => {
          const info = OMEN_INFO[omen]
          const target: OmenTarget = info.target === 'island' ? {} : selected ? { citizenId: selected.id } : {}
          const locked = !omenUnlocked(state, omen)
          const blocked = omenBlocked(state, omen, target)
          const aim = info.target === 'island' ? 'the island' : selected ? (info.target === 'place' ? `around ${selected.name}` : selected.name) : 'select someone'
          return (
            <button key={omen} type="button" className={`omen${locked ? ' locked' : ''}`} disabled={blocked !== null} onClick={() => cast(omen, target)} title={`${info.does}${blocked ? ` — ${blocked}` : ''}`}>
              <span className="omen-name">{info.name}</span>
              <span className="omen-cost num">{locked ? `at ${OMENS[omen].unlock}` : OMENS[omen].cost}</span>
              <span className="omen-aim small">{locked ? 'locked' : aim}</span>
            </button>
          )
        })}
      </div>
      {unlock && (
        <p className="muted small">
          {OMEN_INFO[unlock.omen].name} unlocks after {unlock.remaining} more faith is earned.
        </p>
      )}

      {stories.length > 0 && (
        <>
          <h3>Open stories</h3>
          <ul className="stories">
            {stories.map((st, i) => (
              <li key={i} className={`story-${st.tone}`}>
                {st.text}
                {st.citizenId !== undefined && (
                  <button type="button" className="chip" onClick={() => onSelect(st.citizenId!)}>
                    Show
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
