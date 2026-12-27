import {
  ANSWERED_BELIEF,
  BELIEF_BASELINE,
  BELIEF_DRIFT_EVERY_DAYS,
  BELIEF_HIGH,
  BELIEF_HIGH_DRIFT,
  FADED_BELIEF,
  PROPHET_CHAT_BELIEF,
  TRIBE_ANSWERED_BELIEF,
  TRIBE_FADED_BELIEF,
  VESSEL_PER_AGE,
  VESSEL_PROPHET,
  WITNESS_BELIEF,
  beliefPerFaith,
  believers,
  vesselCap,
  type WorldState,
} from '../../sim/index.ts'

// How faith works, with this world's own numbers (the user: "we don't know how faith is accumulated and how it
// works"). Open until the player has answered a few prayers; a tap away after that.

export function FaithHowTo({ state, open, onToggle }: { state: WorldState; open: boolean; onToggle: (open: boolean) => void }) {
  const s = state.spirit
  const people = believers(state)
  const sum = people.reduce((n, c) => n + c.belief, 0)
  const per = beliefPerFaith(state)
  const atDawn = Math.floor((s.faithCarry + sum) / per)
  const cap = vesselCap(state)
  return (
    <>
    {/* One line and a bar, always (playtest 13: the five-point explanation was "a maths wall" that pushed everything down). */}
    <div className="faith-next small" title="All your people's belief together fills this bar; each time it fills, you gain 1 faith at dawn.">
      <div className="faith-next-row">
        <span>
          Next faith: <strong className="num">{Math.min(per, (s.faithCarry + sum) % per)}</strong>/{per} belief
          {atDawn > 0 ? <> · <strong>+{atDawn}</strong> at dawn</> : null}
        </span>
      </div>
      <div className="faith-next-bar"><span style={{ width: `${Math.min(100, Math.round((((s.faithCarry + sum) % per) / per) * 100))}%` }} /></div>
    </div>
    <details className="faith-howto" open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>How faith works</summary>
      <ol className="small">
        <li>
          <strong>Belief becomes faith at dawn.</strong> Each of your people holds some belief (0–100). Every dawn, all of it
          together turns into faith: {per} belief = 1 faith, and the rest carries over to the next dawn.
          <span className="howto-now">
            {' '}
            Now: {people.length} {people.length === 1 ? 'person holds' : 'people hold'} {sum} belief
            {s.faithCarry > 0 ? `, plus ${s.faithCarry} carried over from earlier dawns` : ''} = {s.faithCarry + sum} → <strong>+{atDawn}</strong> at the next dawn.
          </span>
        </li>
        <li>
          <strong>Raise belief by answering prayers.</strong> The one who prayed +{ANSWERED_BELIEF}, each of your people who sees the
          miracle +{WITNESS_BELIEF}; a whole-tribe prayer +{TRIBE_ANSWERED_BELIEF} for everyone. Your prophet adds +{PROPHET_CHAT_BELIEF} a day to whoever they talk with.
          More people, believing more, means more faith.
        </li>
        <li>
          <strong>Belief falls when prayers go unanswered</strong>, whether they run out or you let them pass: −{FADED_BELIEF} for the
          one who prayed, −{TRIBE_FADED_BELIEF} for everyone on a whole-tribe prayer. And every {BELIEF_DRIFT_EVERY_DAYS === 2 ? 'other ' : ''}dawn, belief drifts back toward {BELIEF_BASELINE}: 1 point, or
          {' '}{BELIEF_HIGH_DRIFT} for anyone above {BELIEF_HIGH}. Devotion needs tending, so a spirit that stays silent slowly fades.
        </li>
        <li>
          <strong>Spend it on omens.</strong> Each answer costs faith; reaching a tribe goal can also grant faith or a new omen.
        </li>
        <li>
          <strong>Your faith has a limit: {cap}.</strong> It grows by {VESSEL_PER_AGE} with each new age, and by {VESSEL_PROPHET} while you
          have a prophet. Faith beyond it is lost at dawn, so spend it rather than hoard it.
        </li>
      </ol>
    </details>
    </>
  )
}
