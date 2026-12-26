import { FIRST_STEPS, nextStep, type StepId } from '../format/learning.ts'
import { TOUCH } from '../format/touch.ts'

// First steps (overhaul O2.5): five things to try, completed by doing them.
// Shown until dismissed; once they're done it offers the fuller view.

interface Props {
  learned: ReadonlySet<StepId>
  simple: boolean
  onShowDetails: () => void
  onDismiss: () => void
}

export function FirstSteps({ learned, simple, onShowDetails, onDismiss }: Props) {
  const next = nextStep(learned)
  const done = FIRST_STEPS.filter((s) => learned.has(s.id)).length
  return (
    <section className="panel first-steps" aria-label="First steps">
      <div className="panel-title-row">
        <h2>
          First steps <span className="muted small num">{done}/{FIRST_STEPS.length}</span>
        </h2>
        <button type="button" className="chip" onClick={onDismiss} title="Hide the guide (it won't come back)">
          Hide
        </button>
      </div>
      <ol className="steps">
        {FIRST_STEPS.map((s) => (
          <li key={s.id} className={learned.has(s.id) ? 'done' : s === next ? 'current' : ''}>
            <span className="step-mark" aria-hidden>
              {learned.has(s.id) ? '✓' : ''}
            </span>
            <span>
              <strong>{s.title}</strong>
              {s === next && <span className="step-hint">{(TOUCH && s.touchHint) || s.hint}</span>}
            </span>
          </li>
        ))}
      </ol>
      {!next && (
        <div className="steps-done">
          <p>You know the basics. The rest you'll learn by watching.</p>
          {simple && (
            <button type="button" className="btn primary-btn" onClick={onShowDetails}>
              Show village details
            </button>
          )}
        </div>
      )}
    </section>
  )
}
