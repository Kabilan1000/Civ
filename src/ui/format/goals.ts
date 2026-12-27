// Tribe goals in plain words: how to reach each one, and what it gives.

import type { Goal, GoalId } from '../../sim/index.ts'
import { OMEN_INFO } from './faith.ts'

/** How to get there, in a line (a playtest: "no hint what would cause it"). */
export const GOAL_HINTS: Record<GoalId, string> = {
  firstAnswer: 'When the tribe prays, answer from the Spirit panel.',
  prophet: 'Answer the tribe’s prayers: after three answers (or once someone believes enough), the most devoted adult becomes your prophet.',
  firstBirth: 'Couples with a home and enough food have children.',
  homes: 'Builders raise shelters when there is wood. Plenty keeps them fed while they work.',
  healed: 'When someone falls ill and the tribe prays for them, answer with Healing.',
  stores: 'Checked on the first day of each winter from the second. Autumn bushes bear the most: send Plenty while they still bear.',
  grow16: 'Births come with homes and food. Keep the sick alive.',
  cameOfAge: 'Children born here grow up in a few seasons. Keep them alive.',
  healer: 'Heal people who are ill or badly hurt (health below 50).',
  hardWinter: 'Judged on the first day of spring: grow the tribe, store food, send Rain, heal the sick.',
  grow24: 'More homes, more food, fewer deaths.',
  bornBlessed: 'Bless someone with a partner: their children are born blessed.',
  thirdGeneration: 'Children born here must grow up, find a partner and have children.',
  grow28: 'A large tribe needs homes, food and health.',
  peacemaker: 'Cast Calm on a pair who quarrelled. Partners at odds have no children, so peace also grows the tribe.',
  oneIsland: 'Heal the other tribes’ sick, mend their quarrels, grant their wishes: those who see your miracles believe. A tribe that turns follows you for good. After day 120, a tribe your people never found no longer counts.',
  faithful: 'Belief, not faith: keep answering. Belief above 35 slips away each day unless tended.',
}

/** A goal's reward in a few words. */
export function rewardText(r: Goal['reward']): string {
  const parts: string[] = []
  if (r.unlock) parts.push(`unlocks ${OMEN_INFO[r.unlock].name}`)
  if (r.vessel) parts.push(`faith limit +${r.vessel}`)
  if (r.faith) parts.push(`+${r.faith} faith`)
  return parts.join(', ')
}

