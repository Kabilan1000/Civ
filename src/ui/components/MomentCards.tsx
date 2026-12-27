import { memo, useEffect, useRef, useState } from 'react'
import type { SimulationController } from '../../app/SimulationController.ts'
import { AGES, COMFORT_COST, comfortBlocked, GOALS, HEAL_ANSWERS_TRIBE_MAX_SICK, omenCost, OMENS, TICKS_PER_DAY, type OmenKind, type SimEvent } from '../../sim/index.ts'
import { FIRST_TIME_TIPS } from '../format/learning.ts'
import { answerFor, choiceStakes, helpChance, OMEN_INFO } from '../format/faith.ts'
import { formatDate } from '../format/calendar.ts'
import { newMoments, pausesFor, slowsDown, type Moment } from '../format/moments.ts'
import { personLabel } from '../format/person.ts'
import { describeEvent } from '../format/text.ts'
import { heartbreakText } from '../format/drama.ts'

// Moment cards (overhaul O1): births, deaths, new couples and comings of age
// pop up over the map as they happen, each with "Follow". Optionally the
// game slows to 3× for births and deaths so they aren't missed at speed.

/** Answer a prayer straight from its card, if it is still open (O2). */
function AnswerButton({ controller, prayerOf, onAnswered, onPassed }: { controller: SimulationController; prayerOf: SimEvent; onAnswered: () => void; onPassed: () => void }) {
  const state = controller.state
  const prayer = state.spirit.prayers.find((p) => p.citizenId === prayerOf.citizenIds[0] && p.tick === prayerOf.tick)
  if (!prayer) {
    // Answered (an act after the prayer that answered something for them), or it passed.
    const answered = state.spirit.acts.some((x) => x.tick >= prayerOf.tick && x.answered > 0 && !x.misread && (x.targetId === prayerOf.citizenIds[0] || x.targetId === undefined))
    const comforted = state.events.some((e) => e.kind === 'prayerComforted' && e.tick >= prayerOf.tick && (e.data?.scope === 'tribe' || e.citizenIds[0] === prayerOf.citizenIds[0]))
    if (comforted) return <span className="small stake-comfort">You comforted them: they believe a little more, but the hardship goes on.</span>
    const passed = state.events.some((e) => e.kind === 'prayerFaded' && e.data?.declined === 1 && e.tick >= prayerOf.tick && (e.data?.scope === 'tribe' || e.citizenIds[0] === prayerOf.citizenIds[0]))
    return <span className={passed ? 'small stake-pass' : 'muted small'}>{answered ? 'Answered ✓' : passed ? 'You let it pass: their belief fell, and the hardship goes on.' : 'No longer praying.'}</span>
  }
  const a = answerFor(state, prayer)
  const stakes = choiceStakes(state, prayer)
  const epidemic = prayer.scope === 'tribe' && prayer.kind === 'sickness' && (prayer.count ?? 1) > HEAL_ANSWERS_TRIBE_MAX_SICK
  return (
    <>
    <button
      type="button"
      className="chip answer-chip"
      disabled={a.blocked !== null}
      title={a.blocked ?? OMEN_INFO[a.omen].does}
      onClick={() => {
        if (!controller.castOmen(a.omen, a.target).ok) return
        // An epidemic stays open after one healing: keep the card, now naming the next sick (playtest 13: the card
        // closed, time stayed stopped, and the prayer was nowhere to be seen).
        if (!controller.state.spirit.prayers.some((x) => x.id === prayer.id)) onAnswered()
      }}
    >
      {epidemic ? `Heal ${personLabel(state, prayer.citizenId)} (1 of ${prayer.count})` : `Answer: ${OMEN_INFO[a.omen].name}`} · {omenCost(state, a.omen)}
    </button>
    {/* Shown, not only as a hover title: on a tablet the reason was invisible, and an unanswerable prayer doesn't
        stop time (playtest 11: "a prayer did not pause the game"). */}
    {a.blocked !== null && <span className="muted small answer-blocked">Not yet: {a.blocked}. Time goes on meanwhile.</span>}
    {stakes.comfort && (
      <button type="button" className="chip pass-chip comfort-chip" disabled={comfortBlocked(state, prayer) !== null} title={comfortBlocked(state, prayer) ?? stakes.comfort} onClick={() => { if (controller.comfortPrayer(prayer.id).ok) onPassed() }}>
        Comfort · {COMFORT_COST}
      </button>
    )}
    <button type="button" className="chip pass-chip" title={stakes.pass} onClick={() => { if (controller.declinePrayer(prayer.id)) onPassed() }}>
      Let it pass
    </button>
    {/* The consequence of each choice, before choosing (the user: "no clear consequence for skipping"). */}
    <span className="small stake-line">
      <span className="stake-answer">{stakes.answer}</span>{' '}
      {stakes.comfort && <><span className="stake-comfort">{stakes.comfort}</span>{' '}</>}
      <span className="stake-pass">{stakes.pass}</span>
    </span>
    </>
  )
}

const CARD_MS = 12000

/** Teaching cards (a first-time tip, a new omen) are sticky: they stay twice as long and are pushed out last. */
const milestone = (c: { moment?: Moment }) => c.moment?.kind === 'goalReached' || c.moment?.kind === 'ageReached' || c.moment?.kind === 'tribeMet' || c.moment?.kind === 'tribeTurned' || c.moment?.kind === 'tribeDwindling' || c.moment?.kind === 'tribeLost'
const sticky = (c: { tip?: string; unlock?: OmenKind; moment?: Moment }) => c.tip !== undefined || c.unlock !== undefined || milestone(c)
const lifetime = (c: { tip?: string; unlock?: OmenKind; moment?: Moment }) => (sticky(c) ? 2 * CARD_MS : CARD_MS)

/** At most MAX_CARDS, newest kept — dropping the oldest ordinary cards before any sticky one. */
function keepCards<T extends { tip?: string; unlock?: OmenKind; moment?: Moment }>(all: T[]): T[] {
  const out = [...all]
  // Ordinary cards go first, then tips; a reached goal or a new age last (QA: a burst of first-time tips in the
  // early days could push the first goal's card out before it was seen).
  while (out.length > MAX_CARDS) {
    let i = out.findIndex((c) => !sticky(c))
    if (i === -1) i = out.findIndex((c) => !milestone(c))
    out.splice(i === -1 ? 0 : i, 1)
  }
  return out
}
const MAX_CARDS = 3
/** …and after this much game time, whatever the speed (a playtest at 10×: cards outlived what they told). */
const CARD_GAME_TICKS = TICKS_PER_DAY / 2
const liveInGame = (c: { tip?: string; unlock?: OmenKind; moment?: Moment }, tick: number) =>
  !c.moment || tick - c.moment.event.tick < (sticky(c) ? 2 : 1) * CARD_GAME_TICKS
const SLOW_KEY = 'little-worlds:slow-for-moments'
const TIPS_KEY = 'little-worlds:tips-seen'

function readSlow(): boolean {
  try {
    return localStorage.getItem(SLOW_KEY) !== '0' // on unless turned off (a playtest: prayers were missed at speed)
  } catch {
    return true
  }
}

interface Props {
  controller: SimulationController
  lastEventId: number
  worldId: number
  speed: number
  paused: boolean
  onFollow: (id: number) => void
  /** Centre the map on a tile (a tribe that turns to you). */
  onShowTile?: (tile: number) => void
  /** The guided start is running: it pauses on its own steps, so prayers don't pause here. */
  guided?: boolean
}

/** A card: a life moment (with a one-time tip the first time its kind appears), or a newly unlocked omen. */
interface Card {
  key: string
  moment?: Moment
  unlock?: OmenKind
  tip?: string
  shownAt: number
  /** Paused time already elapsed when the card appeared. */
  pausedBase: number
}

function readTipsSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(TIPS_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export const MomentCards = memo(function MomentCards({ controller, lastEventId, worldId, speed, paused, guided = false, onFollow, onShowTile }: Props) {
  const [nudgeDay, setNudgeDay] = useState(-1)
  const [cards, setCards] = useState<Card[]>([])
  // Said out loud when a moment drops the speed (a playtest: "speed silently drops to 3x").
  const [slowedFor, setSlowedFor] = useState<string | null>(null)
  useEffect(() => {
    if (slowedFor === null) return
    const t = window.setTimeout(() => setSlowedFor(null), 5000)
    return () => window.clearTimeout(t)
  }, [slowedFor])
  const [slow, setSlow] = useState(readSlow)
  const seen = useRef({ worldId, eventId: lastEventId, faithEarned: controller.state.spirit.faithEarned })
  const [tipsSeen] = useState(readTipsSeen) // mutated in place: which kinds have had their first-time tip
  // Real time spent paused does not age cards: you may be deciding how to answer a prayer.
  const pauseStart = useRef<number | null>(null) // set by the effect below
  const pausedTotal = useRef(0)
  useEffect(() => {
    if (paused && pauseStart.current === null) pauseStart.current = Date.now()
    if (!paused && pauseStart.current !== null) {
      pausedTotal.current += Date.now() - pauseStart.current
      pauseStart.current = null
    }
  }, [paused])
  const pausedForPrayer = useRef(false)
  const ageOf = (c: Card, now: number) => now - c.shownAt - (pausedTotal.current - c.pausedBase) - (pauseStart.current === null ? 0 : now - pauseStart.current)

  // A fanfare over the map for the big turns of the story (playtest 10: "ages and goals are lines in the log, with no
  // fanfare"). UI only; the newest wins; it fades by itself.
  const [banner, setBanner] = useState<{ key: number; kicker: string; title: string } | null>(null)
  const bannerSeen = useRef<{ worldId: number; eventId: number }>({ worldId: -1, eventId: 0 })
  useEffect(() => {
    const state = controller.state
    if (bannerSeen.current.worldId !== worldId) {
      bannerSeen.current = { worldId, eventId: lastEventId }
      return
    }
    const big = state.events.filter((e) => e.id > bannerSeen.current.eventId && (e.kind === 'ageReached' || e.kind === 'tribeTurned' || e.kind === 'legacy' || e.kind === 'goalReached' || e.kind === 'tribeLost'))
    bannerSeen.current.eventId = lastEventId
    const e = big.at(-1)
    if (!e) return
    const d = e.data ?? {}
    const next =
      e.kind === 'ageReached' ? { kicker: `Age ${d.age}`, title: AGES[Number(d.age) as 1 | 2 | 3 | 4] ?? 'A new age' }
      : e.kind === 'tribeTurned' ? { kicker: 'A tribe turns to you', title: `The ${String(d.name ?? '')} follow you` }
      : e.kind === 'legacy' ? { kicker: 'Every goal reached', title: "The island's story is told" }
      : e.kind === 'tribeLost' ? { kicker: 'A people is gone', title: `The ${String(d.name ?? '')} are no more` }
      : { kicker: 'Goal reached', title: GOALS.find((g) => g.id === d.goal)?.title ?? '' }
    setBanner({ key: e.id, ...next })
    // A tribe that turns is shown, not only told (playtest 11): the camera goes to its camp.
    if (e.kind === 'tribeTurned' && onShowTile) {
      const fire = state.structures.find((x) => x.kind === 'campfire' && x.tribe === Number(d.tribe))
      if (fire) onShowTile(fire.tile)
    }
  }, [controller, lastEventId, worldId, onShowTile])
  // Its own timer: one tied to the effect above was cleared by the next event, so the banner never left (playtest 11).
  useEffect(() => {
    if (!banner) return
    const t = window.setTimeout(() => setBanner((b) => (b?.key === banner.key ? null : b)), 4200)
    return () => window.clearTimeout(t)
  }, [banner])

  // New moments since the last look. A different world starts from its current events (no backlog).
  useEffect(() => {
    const state = controller.state
    if (seen.current.worldId !== worldId) {
      seen.current = { worldId, eventId: lastEventId, faithEarned: state.spirit.faithEarned }
      setCards([])
      return
    }
    const fresh = newMoments(state.events, seen.current.eventId, MAX_CARDS)
    const unlocked: OmenKind[] = [] // since v17 new omens come with goal moments
    seen.current.eventId = lastEventId
    seen.current.faithEarned = state.spirit.faithEarned
    if (fresh.length === 0 && unlocked.length === 0) return
    const now = Date.now() // UI timing only
    const base = pausedTotal.current + (pauseStart.current === null ? 0 : now - pauseStart.current)
    const added: Card[] = [
      ...unlocked.map((omen) => ({ key: `unlock-${omen}-${now}`, unlock: omen, shownAt: now, pausedBase: base })),
      ...fresh.map((m) => {
        const first = !tipsSeen.has(m.kind)
        if (first) tipsSeen.add(m.kind)
        return { key: `e${m.event.id}`, moment: m, tip: first ? FIRST_TIME_TIPS[m.kind] : undefined, shownAt: now, pausedBase: base }
      }),
    ]
    try {
      localStorage.setItem(TIPS_KEY, JSON.stringify([...tipsSeen]))
    } catch {
      /* preference only */
    }
    // Cards past their game time leave first, so they never take a fresh card's place (a review).
    setCards((old) => keepCards([...old.filter((c) => liveInGame(c, state.tick)), ...added]))
    const answerable = controller.state.spirit.prayers.some((p) => answerFor(controller.state, p).blocked === null)
    if (slow && !guided && answerable && pausesFor(fresh, paused)) {
      controller.setPaused(true)
      pausedForPrayer.current = true
    } else if (slow && slowsDown(answerable ? fresh : fresh.filter((m) => m.kind !== 'prayed'), speed, paused)) {
      // (A prayer you can't answer yet doesn't slow the game: playtest 10 saw 100× drop to 3× for days, for nothing.)
      controller.setSpeed(3)
      const why = fresh.find((m) => m.kind === 'died') ? 'a death' : fresh.find((m) => m.kind === 'born') ? 'a birth' : 'a prayer'
      setSlowedFor(why)
    }
  }, [controller, lastEventId, worldId, slow, speed, paused, tipsSeen, guided])

  // Paused for a prayer: once every prayer is answered (or gone), play on by itself. A manual resume ends it.
  // Prayers can't close while paused, so wait only while one can still be answered now (unlocked, affordable).
  const openPrayers = controller.state.spirit.prayers.filter((p) => answerFor(controller.state, p).blocked === null).length
  const wasPaused = useRef(paused)
  // A restart or load is a new world: whatever pause it starts with is not ours to lift (a review: it began running).
  useEffect(() => {
    pausedForPrayer.current = false
  }, [worldId])
  useEffect(() => {
    const resumed = wasPaused.current && !paused // (not merely "not paused": the pause may be this very render's)
    wasPaused.current = paused
    if (resumed) pausedForPrayer.current = false
    else if (paused && pausedForPrayer.current && openPrayers === 0) {
      pausedForPrayer.current = false
      controller.setPaused(false)
    }
  }, [paused, openPrayers, controller])

  // Cards fade after CARD_MS of unpaused time.
  useEffect(() => {
    if (paused || cards.length === 0) return
    const now = Date.now()
    const next = Math.min(...cards.map((c) => lifetime(c) - ageOf(c, now)))
    const t = window.setTimeout(() => setCards((old) => old.filter((c) => ageOf(c, Date.now()) < lifetime(c))), Math.max(50, next))
    return () => window.clearTimeout(t)
  }, [cards, paused]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggleSlow = () => {
    const v = !slow
    setSlow(v)
    try {
      localStorage.setItem(SLOW_KEY, v ? '1' : '0')
    } catch {
      /* preference only */
    }
  }

  const state = controller.state
  const nameOf = (id: number) => personLabel(state, id)
  // A chance to help, when no one prays: at most one a day, "Not now" hides it until tomorrow (playtest 13: dead air).
  const today = Math.floor(state.tick / TICKS_PER_DAY)
  const chance = !guided && nudgeDay !== today && !cards.some((c) => c.moment?.kind === 'prayed') ? helpChance(state) : null
  return (
    <>
    {banner && (
      <div key={banner.key} className="map-banner" role="status">
        <span className="map-banner-kicker">{banner.kicker}</span>
        <strong>{banner.title}</strong>
      </div>
    )}
    <div className="moments" aria-live="polite" aria-label="Moments">
      {chance && (
        <div className="moment moment-chance">
          <div className="moment-head">
            <strong>Someone you could help</strong>
            <button type="button" className="icon-button moment-close" aria-label="Not now" onClick={() => setNudgeDay(today)}>×</button>
          </div>
          <p>{chance.text}</p>
          <div className="moment-actions">
            <button type="button" className="chip chance-chip" onClick={() => {
              const r = controller.castOmen(chance.omen, { citizenId: chance.citizenId })
              setNudgeDay(today)
              if (r.ok && state.citizens.some((x) => x.id === chance.citizenId && x.alive)) onFollow(chance.citizenId)
            }}>
              {OMEN_INFO[chance.omen].name} · {omenCost(state, chance.omen)}
            </button>
            <button type="button" className="chip pass-chip" onClick={() => setNudgeDay(today)}>Not now</button>
          </div>
        </div>
      )}
      {cards.filter((c) => liveInGame(c, state.tick)).map((c) =>
        c.unlock ? (
          <div key={c.key} className="moment moment-unlock">
            <div className="moment-head">
              <strong>A new omen: {OMEN_INFO[c.unlock].name}</strong>
              <span className="muted small num">{OMENS[c.unlock].cost} faith</span>
              <button type="button" className="icon-button moment-close" aria-label="Close" onClick={() => setCards((old) => old.filter((x) => x !== c))}>×</button>
            </div>
            <p>{OMEN_INFO[c.unlock].does} Your people's growing belief has given you this power.</p>
          </div>
        ) : (
          c.moment && (
            <div key={c.key} className={`moment moment-${c.moment.kind}`}>
              <div className="moment-head">
                <strong>{c.moment.title}</strong>
                <span className="muted small">{formatDate(c.moment.event.tick)}</span>
                <button type="button" className="icon-button moment-close" aria-label="Close" onClick={() => {
                  setCards((old) => old.filter((x) => x !== c))
                  // Closing the prayer that stopped time lets time go on (playtest 13: "the world froze and I didn't
                  // know why"); the prayer itself stays open in the Spirit panel.
                  if (c.moment!.kind === 'prayed' && pausedForPrayer.current && !cards.some((x) => x !== c && x.moment?.kind === 'prayed')) {
                    pausedForPrayer.current = false
                    controller.setPaused(false)
                  }
                }}>×</button>
              </div>
              <p>{describeEvent(c.moment.event, nameOf).map((s) => (typeof s === 'string' ? s : s.name)).join('')}</p>
              {c.moment.kind === 'partnered' && heartbreakText(state, c.moment.event) && <p className="heartbreak">{heartbreakText(state, c.moment.event)}</p>}
              {c.tip && <p className="moment-tip">{c.tip}</p>}
              <div className="moment-actions">
                {c.moment.kind === 'prayed' && (
                  <AnswerButton controller={controller} prayerOf={c.moment.event} onPassed={() => undefined /* the card stays a moment, saying what came of it (playtest 13) */} onAnswered={() => {
                    setCards((old) => old.filter((x) => x !== c))
                    // Show the miracle where it lands (playtest 11: the heal happened off-camera, "only text").
                    if (state.citizens.some((x) => x.id === c.moment!.subjectId && x.alive)) onFollow(c.moment!.subjectId)
                  }} />
                )}
                {state.citizens.some((x) => x.id === c.moment!.subjectId && x.alive) && (
                  <button type="button" className="chip" onClick={() => { onFollow(c.moment!.subjectId); setCards((old) => old.filter((x) => x !== c)) }}>
                    Follow {nameOf(c.moment.subjectId)}
                  </button>
                )}
              </div>
            </div>
          )
        ),
      )}
      <button type="button" className="chip moments-slow" aria-pressed={slow} onClick={toggleSlow} title="Pause when someone prays (play resumes once no prayer can be answered); at 10× or 100×, drop to 3× when someone is born or dies">
        {slowedFor ? `Slowed to 3× for ${slowedFor}` : slow ? '✓ Stop time when someone prays' : 'Time keeps going when someone prays'}
      </button>
    </div>
    </>
  )
})
