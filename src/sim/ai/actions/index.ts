import type { ActionKind } from '../../types.ts'
import type { DecisionContext } from '../context.ts'
import { scoreBuild, startBuild } from './build.ts'
import { scoreDeliver, startDeliver } from './deliver.ts'
import { scoreEat, startEat } from './eat.ts'
import { scoreExplore, startExplore } from './explore.ts'
import { scoreShare, startShare } from './share.ts'
import { scoreSocialize, startSocialize } from './socialize.ts'
import { scoreChop, scoreForage, startChop, startForage } from './gather.ts'
import { scoreRest, startRest } from './rest.ts'
import { scoreWander, startWander } from './wander.ts'
import { scoreVisit, startVisit } from './visit.ts'

export interface ActionDef {
  kind: ActionKind
  score(ctx: DecisionContext): number
  /** Assign the task; false if it turned out impossible (e.g. unreachable). */
  start(ctx: DecisionContext): boolean
}

/** Fixed order: also the tie-break order for equal scores. */
export const ACTIONS: readonly ActionDef[] = [
  { kind: 'eat', score: scoreEat, start: startEat },
  { kind: 'rest', score: scoreRest, start: startRest },
  { kind: 'deliver', score: scoreDeliver, start: startDeliver },
  { kind: 'forage', score: scoreForage, start: startForage },
  { kind: 'chop', score: scoreChop, start: startChop },
  { kind: 'build', score: scoreBuild, start: startBuild },
  { kind: 'share', score: scoreShare, start: startShare },
  { kind: 'socialize', score: scoreSocialize, start: startSocialize },
  { kind: 'explore', score: scoreExplore, start: startExplore },
  { kind: 'wander', score: scoreWander, start: startWander },
  // Last, and only in worlds with rivals (utility.ts): older worlds keep their exact list and RNG draws.
  { kind: 'visit', score: scoreVisit, start: startVisit },
]
