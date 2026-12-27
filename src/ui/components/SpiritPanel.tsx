import { useState } from 'react'
import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { isChild, believers, beliefPerFaith, DOMAIN_OMENS, seasonAt, vesselCap, omenBlocked, omenCost, omenUnlocked, COMFORT_COST, comfortBlocked, MISREAD_PER_DOUBT, PROPHET_MIN_BELIEF, TICKS_PER_DAY, type Domain, type OmenKind, type OmenTarget, type Prayer, type WorldState } from '../../sim/index.ts'
import { FaithHowTo } from './FaithHowTo.tsx'
import { answersFor, choiceStakes, nextUnlock, OMEN_INFO, OMEN_ORDER, openStories, petitionText, resultText } from '../format/faith.ts'
import { PRAYER_TEXT } from '../format/text.ts'
import { CitizenLink } from './CitizenLink.tsx'

// The Spirit (O2, redesigned after the first playtest). The tribe comes
// first: one petition at a time, with plain stakes and only the omens that
// would help, each saying what it will do. Once someone believes enough they
// become your prophet and relay personal prayers. After every act, its real
// result is shown. All acts go through SimulationController.castOmen.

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

/** The spirit's possible natures (schema v17), chosen once after the first answered prayer. */
const DOMAINS: Record<Domain, { name: string; blurb: string }> = {
  harvest: { name: 'the Harvest', blurb: 'You feed your people: bushes bear and rain falls at your word, and even in winter your bushes stir.' },
  healing: { name: 'Healing', blurb: 'You mend your people: the sick recover at half the price.' },
  harmony: { name: 'Harmony', blurb: 'You bind your people: quarrels end, the weary rest, and every quarrel you mend or tribe prayer you answer lifts everyone.' },
}

/** The omens that would answer a prayer, each saying what it will do here. */
function Offer({ state, p, cast, decline, comfort }: { state: WorldState; p: Prayer; cast: (omen: OmenKind, target: OmenTarget) => void; decline?: (id: number) => void; comfort?: (id: number) => void }) {
  const stakes = choiceStakes(state, p)
  return (
    <>
    <div className="offers">
      {answersFor(state, p).map((a) => (
        <button key={a.omen} type="button" className="offer" disabled={a.blocked !== null} onClick={() => cast(a.omen, a.target)} title={a.blocked ?? undefined}>
          <span className="offer-head">
            <strong>{OMEN_INFO[a.omen].name}</strong> <span className="num">{omenCost(state, a.omen)} faith</span>
          </span>
          <span className="offer-will">{a.blocked ? `Not yet: ${a.blocked}.` : a.will}</span>
        </button>
      ))}
    </div>
    <ul className="choice-stakes small">
      <li className="stake-answer">{stakes.answer}</li>
      {stakes.comfort && comfort && <li className="stake-comfort">{stakes.comfort}</li>}
      <li className="stake-pass">{stakes.pass}</li>
    </ul>
    <div className="choice-alt">
      {stakes.comfort && comfort && (
        <button type="button" className="pass-btn comfort-btn" disabled={comfortBlocked(state, p) !== null} title={comfortBlocked(state, p) ?? undefined} onClick={() => comfort(p.id)}>
          Comfort · {COMFORT_COST}
        </button>
      )}
      {decline && (
        <button type="button" className="pass-btn" onClick={() => decline(p.id)}>
          Let it pass
        </button>
      )}
    </div>
    </>
  )
}

export function SpiritPanel({ controller, snapshot, selectedId, onSelect, notify }: Props) {
  const state = controller.state
  void snapshot.tick // re-read the world on every published snapshot
  const s = state.spirit
  const [pickedDomain, setPickedDomain] = useState<Domain | null>(null)
  const [howTo, setHowTo] = useState<boolean | null>(null) // null: open until a few prayers are answered
  const howToOpen = howTo ?? false // closed by default: the bar above says the gist (playtest 13)
  const living = state.citizens.filter((c) => c.alive && c.tribe === 0)
  const beliefSum = believers(state).reduce((n, c) => n + c.belief, 0)
  const per = beliefPerFaith(state)
  const nextDawn = Math.floor((s.faithCarry + beliefSum) / per)
  // Below one point a day: when the next point comes (belief builds faith over several dawns).
  const daysToNext = nextDawn > 0 || beliefSum === 0 ? 0 : Math.ceil((per - s.faithCarry) / beliefSum)
  const average = living.length ? Math.round(living.reduce((n, c) => n + c.belief, 0) / living.length) : 0
  const prophet = s.prophetId === null ? undefined : state.citizens.find((c) => c.id === s.prophetId && c.alive)
  // Who is closest to becoming prophet: as at dawn, children can't be chosen.
  const devout = living.filter((c) => !isChild(state, c)).reduce<(typeof living)[number] | null>((best, c) => (!best || c.belief > best.belief ? c : best), null)
  const selected = selectedId === null ? undefined : state.citizens.find((c) => c.id === selectedId && c.alive)
  const petition = s.prayers.find((p) => p.scope === 'tribe')
  const requests = s.prayers.filter((p) => p.scope === 'person')
  const dilemma = requests.length === 2 && requests[0]!.rivalId === requests[1]!.id
  const cap = vesselCap(state)
  const full = s.faith + nextDawn > cap
  const season = seasonAt(state.tick)
  const nameOf = (id: number) => state.citizens.find((c) => c.id === id)?.name ?? 'someone'
  const last = s.acts.at(-1)
  const recent = last && state.tick - last.tick <= 2 * TICKS_PER_DAY ? last : undefined
  const unlock = nextUnlock(state)
  const stories = openStories(state)

  const decline = (id: number) => {
    const p = s.prayers.find((x) => x.id === id)
    if (!p) return
    const said = p.kind === 'child' ? 'You let the wish pass. It cost nothing.' : choiceStakes(state, p).pass.replace('Pass: ', 'You let it pass: ')
    if (controller.declinePrayer(id)) notify('ok', said)
  }
  const comfort = (id: number) => {
    const p = s.prayers.find((x) => x.id === id)
    if (!p) return
    const said = (choiceStakes(state, p).comfort ?? '').replace(/^Comfort \([^)]*\): /, 'You comforted them: ')
    const r = controller.comfortPrayer(id)
    if (r.ok) notify('ok', said)
    else notify('error', `Comfort: ${r.reason}.`)
  }

  const cast = (omen: OmenKind, target: OmenTarget) => {
    const r = controller.castOmen(omen, target)
    if (!r.ok) return notify('error', `${OMEN_INFO[omen].name}: ${r.reason}.`)
    notify('ok', resultText(controller.state, r.act))
  }

  return (
    <section className="panel spirit" aria-label="The spirit">
      <div className="panel-title-row">
        <h2>The Spirit</h2>
        <span className="faith num" role="button" tabIndex={0} onClick={() => setHowTo(!howToOpen)} onKeyDown={(e) => { if (e.key === 'Enter') setHowTo(!howToOpen) }} title={`Faith comes each dawn from everyone's belief (one point per ${per}). ${s.faithEarned} earned so far.`}>
          <span className="faith-value">{s.faith}</span>
          <span className="muted small">/{cap}</span> faith <span className="muted small">· {s.faith >= cap ? 'at the limit: spend it' : nextDawn > 0 ? `+${nextDawn} at dawn` : `+1 in ${daysToNext} day${daysToNext === 1 ? '' : 's'}`}</span>
        </span>
      </div>
      <FaithHowTo state={state} open={howToOpen} onToggle={(o) => { if (o !== howToOpen) setHowTo(o) }} />
      {full && <p className="small vessel-full">Your vessel is full: faith beyond {cap} is lost at dawn. Spend it — or let it go.</p>}
      {season === 'winter' && <p className="small winter-note">Winter: the bushes lie dormant until spring. Only Rain wakes them.</p>}

      <div className="tribe-faith" title="The average belief of your people. Answering their prayers raises it; ignoring them lets it fade.">
        <div className="tribe-faith-row small">
          <span>Tribe's belief</span>
          <span className="num">{average}/100</span>
        </div>
        <div className="meter-track">
          <div className="meter-fill faith-fill" style={{ width: `${average}%` }} />
        </div>
        <p className="small prophet">
          {prophet ? (
            <>
              Your prophet: <CitizenLink id={prophet.id} name={prophet.name} onSelect={onSelect} />{' '}
              <span className="muted">
                (belief {prophet.belief}: they misread {Math.round(((100 - prophet.belief) * MISREAD_PER_DOUBT) / 10)}% of your signs, and a misread sign is paid for but believed by no one. The surer they are, the truer they read)
              </span>
            </>
          ) : devout ? (
            <span className="muted">
              No prophet yet. <CitizenLink id={devout.id} name={devout.name} onSelect={onSelect} /> believes most ({devout.belief}/{PROPHET_MIN_BELIEF})
              {devout.belief >= PROPHET_MIN_BELIEF
                ? ': they will rise as your prophet at dawn.' // (playtest 11: "39/35 and no prophet" — it comes at dawn)
                : ": answer the tribe's prayers and someone will rise to speak for you."}
            </span>
          ) : null}
        </p>
      </div>

      {petition ? (
        <div className="petition">
          <div className="petition-head">
            <strong>{petitionText(state, petition).title}</strong>
            <span className="muted small">fades in {timeLeft(petition.expiresTick - state.tick)}</span>
          </div>
          <p className="small">{petitionText(state, petition).stakes}</p>
          <Offer state={state} p={petition} cast={cast} decline={decline} comfort={comfort} />
        </div>
      ) : requests.length === 0 ? (
        <p className="empty">The tribe is not praying. They will, when hardship comes: sickness, hunger or quarrels.</p>
      ) : null}

      {requests.length > 0 && (
        <div className={`petition request${dilemma ? ' dilemma' : ''}`}>
          <div className="petition-head">
            <strong>
              {dilemma
                ? `${prophet?.name ?? 'Two of your people'} ${prophet ? 'brings' : 'bring'} two prayers — you can answer only one`
                : prophet
                  ? requestHeading(prophet, requests[0]!, nameOf)
                  : `${nameOf(requests[0]!.citizenId)} prays to you ${PRAYER_TEXT[requests[0]!.kind] ?? ''}`}
            </strong>
            <span className="muted small">fades in {timeLeft(requests[0]!.expiresTick - state.tick)}</span>
          </div>
          {dilemma && <p className="small">The one you pass over will feel it: their belief falls, they resent the one you chose, and for a day no omen reaches them.</p>}
          {requests.map((r) => (
            <div key={r.id} className="dilemma-side">
              {dilemma && (
                <p className="small">
                  <CitizenLink id={r.citizenId} name={nameOf(r.citizenId)} onSelect={onSelect} /> prays {PRAYER_TEXT[r.kind]}
                  {r.otherId !== undefined && <> (with {nameOf(r.otherId)})</>}.
                </p>
              )}
              <Offer state={state} p={r} cast={cast} decline={dilemma ? undefined : decline} comfort={dilemma ? undefined : comfort} />
            </div>
          ))}
        </div>
      )}

      {s.domain === null && s.counters.answered > 0 && (
        <div className="domain-choice">
          <strong>What kind of spirit are you?</strong>
          <p className="small muted">Choose once. Omens of your nature cost half.</p>
          <div className="domains">
            {(Object.keys(DOMAINS) as Domain[]).map((d) => (
              <button key={d} type="button" className="domain" aria-pressed={pickedDomain === d} onClick={() => setPickedDomain(d)}>
                <strong>{DOMAINS[d].name}</strong>
                <span className="small">{DOMAINS[d].blurb}</span>
                <span className="small muted">Cheaper: {DOMAIN_OMENS[d].map((o) => OMEN_INFO[o].name).join(', ')}</span>
              </button>
            ))}
          </div>
          {pickedDomain && (
            <div className="domain-confirm">
              <button
                type="button"
                className="btn primary-btn"
                onClick={() => {
                  if (controller.chooseDomain(pickedDomain)) notify('ok', `You are the spirit of ${DOMAINS[pickedDomain].name}. ${DOMAINS[pickedDomain].blurb}`)
                  setPickedDomain(null)
                }}
              >
                Become the spirit of {DOMAINS[pickedDomain].name}
              </button>
              <button type="button" className="chip" onClick={() => setPickedDomain(null)}>
                Not yet
              </button>
            </div>
          )}
        </div>
      )}
      {s.domain !== null && (
        <p className="small muted domain-line">
          Spirit of {DOMAINS[s.domain].name}: {listAnd(DOMAIN_OMENS[s.domain].map((o) => OMEN_INFO[o].name))} {DOMAIN_OMENS[s.domain].length === 1 ? 'costs' : 'cost'} half.
        </p>
      )}

      {recent && (
        <p className="last-act small">
          <span className="muted">Your last act · </span>
          {resultText(state, recent)}
        </p>
      )}

      <details className="all-omens">
        <summary>All omens {unlock && <span className="muted small">· next: {OMEN_INFO[unlock.omen].name}, for “{unlock.goal}”</span>}</summary>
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
                <span className="omen-cost num">{locked ? 'goal' : omenCost(state, omen)}</span>
                {/* The reason in words, not only a tooltip (playtest 10: a tablet can't hover, and a disabled tap did nothing). */}
                <span className="omen-aim small">{locked ? 'locked' : blocked && selected ? blocked : aim}</span>
              </button>
            )
          })}
        </div>
        <ul className="omen-help small">
          {OMEN_ORDER.map((omen) => (
            <li key={omen}>
              <strong>{OMEN_INFO[omen].name}</strong> — {OMEN_INFO[omen].does}
            </li>
          ))}
        </ul>
      </details>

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

/** The relayed prayer's heading — the prophet's own prayer, and a couple's wish, read as such (a playtest: "Vale brings you Vale's prayer"). */
function requestHeading(prophet: { id: number; name: string }, p: { citizenId: number; otherId?: number; kind: string }, nameOf: (id: number) => string): string {
  const who = p.kind === 'child' && p.otherId !== undefined ? `${nameOf(p.citizenId)} and ${nameOf(p.otherId)}` : nameOf(p.citizenId)
  const own = p.citizenId === prophet.id || p.otherId === prophet.id
  if (p.kind === 'child') return own ? `${prophet.name}, your prophet, wishes for a child with ${nameOf(p.citizenId === prophet.id ? p.otherId! : p.citizenId)}` : `${prophet.name} brings you ${who}'s wish for a child`
  if (p.citizenId === prophet.id) return `${prophet.name}, your prophet, prays ${PRAYER_TEXT[p.kind] ?? ''}`
  return `${prophet.name} brings you ${who}'s prayer ${PRAYER_TEXT[p.kind] ?? ''}`
}

/** "A", "A and B", "A, B and C". */
function listAnd(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
