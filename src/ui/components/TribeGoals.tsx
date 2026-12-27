import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { AGES, currentAge, goalsFor } from '../../sim/index.ts'
import { GOAL_HINTS, rewardText } from '../format/goals.ts'

// Tribe goals (schema v17): the milestones of the current age, with real
// progress and what each unlocks. Reaching them is how the spirit grows.

export function TribeGoals({ controller, snapshot, onLegacy }: { controller: SimulationController; snapshot: SimulationSnapshot; onLegacy: () => void }) {
  const state = controller.state
  const GOALS = goalsFor(state)
  void snapshot.tick
  const age = currentAge(state)
  const done = new Map(state.spirit.goals.map((g) => [g.id, g.tick]))
  const reached = state.spirit.goals.length
  // Goals left open in earlier ages can still be reached (an age needs all but one).
  const earlier = GOALS.filter((g) => g.age < age && !done.has(g.id))
  if (age === 5 && earlier.length === 0) {
    return (
      <section className="panel goals-panel" aria-label="Tribe goals">
        <h2>Tribe goals</h2>
        <p className="small">Every goal is reached: your people's story is their own now. ({reached} of {GOALS.length})</p>
        <button type="button" className="btn primary-btn" onClick={onLegacy}>
          Your island's story
        </button>
      </section>
    )
  }
  return (
    <section className="panel goals-panel" aria-label="Tribe goals">
      <div className="panel-title-row">
        <h2>Tribe goals</h2>
        <span className="muted small">{age === 5 ? 'All four ages complete' : `Age ${age} of 4 · ${AGES[age]}`}</span>
      </div>
      {[...GOALS.filter((g) => g.age === age), ...earlier].map((g) => {
        const { have, need } = g.progress(state)
        const isDone = done.has(g.id)
        const pct = Math.min(100, Math.round((Math.min(have, need) / need) * 100))
        return (
          <div key={g.id} className={`goal${isDone ? ' done' : ''}`}>
            <span className="step-mark" aria-hidden>
              {isDone ? '✓' : ''}
            </span>
            <span>
              {g.title}
              {g.age < age && <span className="muted small"> · still open from age {g.age}</span>}
              {need > 1 && !isDone && (
                <span className="muted small num">
                  {' '}
                  · {g.when ? 'now ' : ''}
                  {Math.min(have, need)}/{need}
                  {g.when ? ` · judged on the first day of ${g.id === 'stores' ? 'winter' : 'spring'}` : ''}
                </span>
              )}
              <span className="goal-reward"> · {rewardText(g.reward)}</span>
              {!isDone && <span className="goal-hint">{GOAL_HINTS[g.id]}</span>}
              {need > 1 && !isDone && (
                <span className="goal-progress">
                  <span style={{ width: `${pct}%` }} />
                </span>
              )}
            </span>
          </div>
        )
      })}
      <p className="muted small">Goals are checked each dawn. Reach all but one of an age's goals to begin the next; the one left stays open.</p>
    </section>
  )
}
