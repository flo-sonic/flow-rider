import { create } from 'zustand'
import type { Checkpoint } from '../route/chapters'
import type { ChapterAttempt } from './chapterTiming'

export const ChapterStore = create<{ checkpoints: Checkpoint[]; attempt: ChapterAttempt | null }>(() => ({
  checkpoints: [], attempt: null,
}))
