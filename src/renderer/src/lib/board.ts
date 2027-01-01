/** Kaydedilenler panosu: her aşamaya bir sütun; aşamasız kayıtlar ilk sütunda. */
import type { Idea } from '@shared/types'
import { IDEA_STAGES, type IdeaStage } from './discover'

export const BOARD_STAGES: (IdeaStage | '')[] = ['', ...IDEA_STAGES]

export const boardColumns = (ideas: Idea[]): { stage: IdeaStage | ''; ideas: Idea[] }[] =>
  BOARD_STAGES.map((stage) => ({ stage, ideas: ideas.filter((idea) => (idea.stage ?? '') === stage) }))
