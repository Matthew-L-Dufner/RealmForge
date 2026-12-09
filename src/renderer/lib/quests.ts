import { CircleCheck, CircleDashed, CirclePause, CircleX, Flame, type LucideIcon } from 'lucide-react'
import type { QuestStage, QuestStatus } from '@shared/domain'

export const QUEST_META: Record<QuestStatus, { label: string; color: string; icon: LucideIcon }> = {
  rumor: { label: 'Rumor', color: '#8b92a8', icon: CircleDashed },
  active: { label: 'Active', color: '#f5b544', icon: Flame },
  'on-hold': { label: 'On hold', color: '#60a5fa', icon: CirclePause },
  completed: { label: 'Completed', color: '#3fb27f', icon: CircleCheck },
  failed: { label: 'Failed', color: '#e5484d', icon: CircleX }
}

/** Order quests are grouped in on the Quests page. */
export const QUEST_STATUS_ORDER: QuestStatus[] = ['active', 'rumor', 'on-hold', 'completed', 'failed']

export function questProgress(stages: QuestStage[]): { done: number; total: number } {
  return { done: stages.filter((s) => s.done).length, total: stages.length }
}
