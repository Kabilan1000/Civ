import type { SimulationController, SimulationSnapshot } from '../../app/SimulationController.ts'
import { AGES, currentAge, GOALS } from '../../sim/index.ts'
import { GOAL_HINTS, rewardText } from '../format/goals.ts'

// Tribe goals (schema v17): the milestones of the current age, with real
// progress and what each unlocks. Reaching them is how the spirit grows.

export function TribeGoals({ controller, snapshot }: { controller: SimulationController; snapshot: SimulationSnapshot }) {
  const state = controller.state
  void snapshot.tick
  const age = currentAge(state)
  const done = new Map(state.spirit.goals.map((g) => [g.id, g.tick]))
  const reached = state.spirit.goals.length
  if (age === 5) {
    return (
      <section className="panel goals-panel" aria-label="Tribe goals">
        <h2>Tribe goals</h2>
        <p className="small">Every goal is reached: your people's story is their own now. ({reached} of {GOALS.length})</p>
      </section>
    )
  }
  return (
    <section className="panel goals-panel" aria-label="Tribe goals">
      <div className="panel-title-row">
        <h2>Tribe goals</h2>
        <span className="muted small">
          Age {age} of 4 · {AGES[age]}
        </span>
      </div>
      {GOALS.filter((g) => g.age === age).map((g) => {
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
              {need > 1 && !isDone && <span className="muted small num"> · {Math.min(have, need)}/{need}</span>}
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
      <p className="muted small">Goals are checked each dawn. Complete an age to begin the next.</p>
    </section>
  )
}
