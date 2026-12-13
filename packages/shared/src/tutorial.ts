// 最初のチュートリアル: 見本の案件を、本人が実際に操作して覚える。
// 手が進んだかは、画面の説明を読んだかではなく、実際の記録の変化で決める。

/** 見本として作った記録の id（ワークスペースの sample に置く） */
export type SampleIds = { project: string; target: string; finding: string; tasks: string[] };

export const TOUR_STEPS = ['openProject', 'setSeverity', 'addFinding', 'moveTask'] as const;
export type TourStep = (typeof TOUR_STEPS)[number];

export type TourFacts = {
  /** 見本の案件の画面を開いたことがある */
  openedProject: boolean;
  /** 見本の所見に深刻度が付いている */
  severitySet: boolean;
  /** 本人が足した（見本でない）所見の数 */
  ownFindings: number;
  /** 見本の作業を「未着手」から動かした */
  taskMoved: boolean;
};

export const tourProgress = (facts: TourFacts): { done: Record<TourStep, boolean>; current: TourStep | 'finished'; doneCount: number } => {
  const done: Record<TourStep, boolean> = {
    openProject: facts.openedProject,
    setSeverity: facts.severitySet,
    addFinding: facts.ownFindings > 0,
    moveTask: facts.taskMoved,
  };
  const current = TOUR_STEPS.find((step) => !done[step]) ?? 'finished';
  return { done, current, doneCount: TOUR_STEPS.filter((step) => done[step]).length };
};

export const sampleIdList = (sample: SampleIds | null): string[] => (sample ? [sample.project, sample.target, sample.finding, ...sample.tasks] : []);

/** 「はじめの一歩」などの数から、見本の記録を除く */
export const withoutSample = <T extends { id: string }>(records: readonly T[], sample: SampleIds | null): T[] => {
  const ids = new Set(sampleIdList(sample));
  return records.filter((record) => !ids.has(record.id));
};
