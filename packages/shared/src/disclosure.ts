// 報告（開示の調整）の決まり。画面・集計・公開ページで同じ値を使う。

/** 報告した日から、公開の期限までの日数（よく使われる 90 日） */
export const DISCLOSURE_DAYS = 90;
/** これより長く返事がなければ「催促の候補」 */
export const STALE_REPLY_DAYS = 30;
/** 期限がこの日数以内なら「期限が近い」 */
export const DEADLINE_SOON_DAYS = 14;

/** まだ相手と調整している（ホームの「対応中」に数える）状態 */
export const OPEN_REPORT_STATUSES = ['reported', 'accepted', 'fixed'] as const;
/** 公開ページに出してよい状態（候補・終了は出さない） */
export const PUBLIC_REPORT_STATUSES = ['reported', 'accepted', 'fixed', 'published'] as const;

export const addDays = (date: string, days: number): string => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
export const daysBetween = (from: string, to: string): number =>
  Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000);

/** 公開ページに出す 1 件。中身を公開してよい（disclosed）ときだけ題名・説明などが入る */
export type PublicReport = {
  identifier: string;
  product: string | null;
  vendor: string | null;
  status: string;
  reportedAt: string | null;
  disclosed: boolean;
  title: string | null;
  summary: string | null;
  severity: string | null;
  cve: string | null;
  advisory: string | null;
  fixedIn: string | null;
};

export type PublicPage = {
  title: string;
  policy: string;
  reports: PublicReport[];
};
