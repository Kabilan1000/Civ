// Visit (V2 rival tribes, stage 2b): a sociable adult with a free day walks to
// the camp of a tribe their people know — over land they know, within reach —
// and lingers there; ordinary chatting does the rest. It is how people of
// different tribes meet, befriend, quarrel and fall in love. Only in worlds
// with rivals (utility.ts leaves it out otherwise, so older worlds are exact).

import { VISIT_COOLDOWN_DAYS, VISIT_LATEST_START, VISIT_MAX_STEPS, VISIT_MIN_NEED, VISIT_SCORE, TICKS_PER_DAY } from '../../constants.ts'
import { tickOfDayAt } from '../../systems/time.ts'
import type { Structure } from '../../types.ts'
import type { DecisionContext } from '../context.ts'
import { clamp01 } from '../curves.ts'
import { beginTask } from '../travel.ts'

/** Do these two tribes know each other? Your people and a rival once met; two rivals never (yet). */
function acquainted(ctx: DecisionContext, host: number): boolean {
  const own = ctx.citizen.tribe
  if (own === host) return false
  const rival = own === 0 ? host : host === 0 ? own : -1
  return rival > 0 && ctx.state.tribes.find((t) => t.id === rival)?.metTick != null
}

/** The nearest known camp of another tribe they could walk to now (ties: lower tile), or null. */
export function visitTarget(ctx: DecisionContext): { fire: Structure; steps: number } | null {
  let best: { fire: Structure; steps: number } | null = null
  for (const s of ctx.state.structures) {
    if (s.kind !== 'campfire' || !acquainted(ctx, s.tribe)) continue
    const steps = ctx.steps[s.tile]!
    if (steps < 0 || steps > VISIT_MAX_STEPS) continue
    if (!best || steps < best.steps || (steps === best.steps && s.tile < best.fire.tile)) best = { fire: s, steps }
  }
  return best
}

const visitedLately = (ctx: DecisionContext) =>
  ctx.citizen.memories.some((m) => m.kind === 'visited' && ctx.state.tick - m.tick < VISIT_COOLDOWN_DAYS * TICKS_PER_DAY)

export function scoreVisit(ctx: DecisionContext): number {
  const c = ctx.citizen
  if (tickOfDayAt(ctx.state.tick) > VISIT_LATEST_START || c.needs.satiety < VISIT_MIN_NEED || c.needs.energy < VISIT_MIN_NEED || visitedLately(ctx)) return 0
  if (!visitTarget(ctx)) return 0
  const loneliness = 1 - c.needs.social / 100
  return clamp01(VISIT_SCORE * (0.4 + c.personality.sociability) * (0.5 + 0.5 * c.personality.curiosity) * (0.5 + loneliness))
}

export function startVisit(ctx: DecisionContext): boolean {
  const target = visitTarget(ctx)
  return target !== null && beginTask(ctx.state, ctx.citizen, 'visit', target.fire.tile, target.fire.id)
}
