import { DEADLINE_SOON_DAYS, OPEN_REPORT_STATUSES, STALE_REPLY_DAYS } from '@bench/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, requireRole } from '../auth.js';
import { sql } from '../db.js';
import { parse } from '../validation.js';

type WorkspaceParams = { workspaceId: string };

const querySchema = z.object({
  days: z.coerce.number().int().refine((value) => [7, 28, 90].includes(value), '期間は 7・28・90 日のどれか').default(28),
  tz: z.string().regex(/^[A-Za-z_]+(\/[A-Za-z_+-]+){0,2}$/).max(64).default('Asia/Tokyo'),
});

const CLOSED_FINDING = ['fixed', 'wontfix'];

// 日ごとの数を、抜けた日を 0 で埋めて「今の期間」と「その前の期間」に分ける
const toSeries = (rows: { day: string; count: number }[], dates: string[]) => {
  const map = new Map(rows.map((row) => [row.day, Number(row.count)]));
  return dates.map((date) => map.get(date) ?? 0);
};

export const dashboardRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: WorkspaceParams }>('/dashboard', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const { days, tz } = parse(querySchema, request.query);
    const [known] = await sql<{ ok: boolean }[]>`select exists (select 1 from pg_timezone_names where name = ${tz}) as ok`;
    if (!known?.ok) throw new HttpError(400, 'タイムゾーンが分かりません');

    const [{ today } = { today: '' }] = await sql<{ today: string }[]>`select to_char((now() at time zone ${tz})::date, 'YYYY-MM-DD') as today`;
    const end = new Date(`${today}T00:00:00Z`);
    const dates = Array.from({ length: days * 2 }, (_, index) => {
      const date = new Date(end);
      date.setUTCDate(end.getUTCDate() - (days * 2 - 1 - index));
      return date.toISOString().slice(0, 10);
    });
    const since = dates[0]!;
    const localDay = (column: ReturnType<typeof sql>) => sql`to_char((${column} at time zone ${tz})::date, 'YYYY-MM-DD')`;
    const inRange = (column: ReturnType<typeof sql>) => sql`(${column} at time zone ${tz})::date >= ${since}::date`;

    const [found, closed, tasksDone, aiJobs, todayHours, severity, byProject, taskStatus, overdue] = await Promise.all([
      sql<{ day: string; count: number }[]>`
        select ${localDay(sql`created_at`)} as day, count(*)::int as count from records
        where workspace_id = ${workspaceId} and object_key = 'finding' and deleted_at is null and ${inRange(sql`created_at`)}
        group by 1`,
      sql<{ day: string; count: number }[]>`
        select ${localDay(sql`created_at`)} as day, count(*)::int as count from events
        where workspace_id = ${workspaceId} and type = 'record.updated' and object_key = 'finding'
          and payload->'after'->>'status' = any(${CLOSED_FINDING}) and ${inRange(sql`created_at`)}
        group by 1`,
      sql<{ day: string; count: number }[]>`
        select ${localDay(sql`created_at`)} as day, count(*)::int as count from events
        where workspace_id = ${workspaceId} and type = 'record.updated' and object_key = 'task'
          and payload->'after'->>'status' = 'done' and ${inRange(sql`created_at`)}
        group by 1`,
      sql<{ day: string; count: number }[]>`
        select ${localDay(sql`created_at`)} as day, count(*)::int as count from ai_jobs
        where workspace_id = ${workspaceId} and ${inRange(sql`created_at`)}
        group by 1`,
      // 今日と昨日の、時間ごとの動き（記録の作成・変更・コメント・ファイル）
      sql<{ day: string; hour: number; count: number }[]>`
        select ${localDay(sql`created_at`)} as day, extract(hour from created_at at time zone ${tz})::int as hour, count(*)::int as count from events
        where workspace_id = ${workspaceId} and (created_at at time zone ${tz})::date >= (${today}::date - 1)
        group by 1, 2`,
      sql<{ severity: string | null; count: number }[]>`
        select data->>'severity' as severity, count(*)::int as count from records
        where workspace_id = ${workspaceId} and object_key = 'finding' and deleted_at is null
          and coalesce(data->>'status', '') <> all(${CLOSED_FINDING})
        group by 1`,
      sql<{ id: string; number: number; title: string | null; count: number }[]>`
        select p.id, p.number, p.data->>'name' as title, count(f.id)::int as count from records p
        join records f on f.workspace_id = p.workspace_id and f.object_key = 'finding' and f.deleted_at is null
          and f.data->>'project' = p.id::text and coalesce(f.data->>'status', '') <> all(${CLOSED_FINDING})
        where p.workspace_id = ${workspaceId} and p.object_key = 'project' and p.deleted_at is null
        group by p.id order by count desc limit 6`,
      sql<{ status: string | null; count: number }[]>`
        select data->>'status' as status, count(*)::int as count from records
        where workspace_id = ${workspaceId} and object_key = 'task' and deleted_at is null
        group by 1`,
      sql<{ count: number }[]>`
        select count(*)::int as count from records
        where workspace_id = ${workspaceId} and object_key = 'task' and deleted_at is null
          and coalesce(data->>'status', '') <> 'done' and (data->>'dueDate') ~ '^\\d{4}-\\d{2}-\\d{2}$'
          and (data->>'dueDate')::date < ${today}::date`,
    ]);

    // 報告（開示の調整）
    const isDate = (key: string) => sql`(data->>${key}) ~ '^\\d{4}-\\d{2}-\\d{2}$'`;
    const [reportsSent, [reportCounts], channels] = await Promise.all([
      sql<{ day: string; count: number }[]>`
        select data->>'reportedAt' as day, count(*)::int as count from records
        where workspace_id = ${workspaceId} and object_key = 'report' and deleted_at is null
          and ${isDate('reportedAt')} and (data->>'reportedAt')::date >= ${since}::date
        group by 1`,
      sql<{ open: number; stale: number; deadlineSoon: number; overdue: number; candidates: number; actionSoon: number; published: number; settled: number; total: number }[]>`
        select
          count(*) filter (where data->>'status' = any(${[...OPEN_REPORT_STATUSES]}))::int as open,
          count(*) filter (where data->>'status' = 'reported' and ${isDate('lastReplyAt')} and (data->>'lastReplyAt')::date <= ${today}::date - ${STALE_REPLY_DAYS}::int)::int as stale,
          count(*) filter (where data->>'status' = any(${[...OPEN_REPORT_STATUSES]}) and ${isDate('deadline')}
            and (data->>'deadline')::date between ${today}::date and ${today}::date + ${DEADLINE_SOON_DAYS}::int)::int as deadline_soon,
          count(*) filter (where data->>'status' = any(${[...OPEN_REPORT_STATUSES]}) and ${isDate('deadline')} and (data->>'deadline')::date < ${today}::date)::int as overdue,
          count(*) filter (where data->>'status' = 'candidate')::int as candidates,
          count(*) filter (where data->>'status' = any(${[...OPEN_REPORT_STATUSES]}) and ${isDate('nextActionDue')} and (data->>'nextActionDue')::date <= ${today}::date + 3)::int as action_soon,
          count(*) filter (where data->>'status' = 'published')::int as published,
          count(*) filter (where data->>'status' in ('accepted', 'fixed'))::int as settled,
          count(*) filter (where data->>'status' not in ('candidate', 'closed'))::int as total
        from records where workspace_id = ${workspaceId} and object_key = 'report' and deleted_at is null`,
      sql<{ channel: string | null; count: number }[]>`
        select data->>'channel' as channel, count(*)::int as count from records
        where workspace_id = ${workspaceId} and object_key = 'report' and deleted_at is null and data->>'status' = any(${[...OPEN_REPORT_STATUSES]})
        group by 1 order by count desc`,
    ]);

    const yesterday = dates[dates.length - 2]!;
    const hours = (day: string) => {
      const counts = Array.from({ length: 24 }, () => 0);
      for (const row of todayHours) if (row.day === day) counts[row.hour] = Number(row.count);
      return counts;
    };
    const split = (series: number[]) => ({ current: series.slice(days), previous: series.slice(0, days) });

    return {
      days,
      today,
      dates: dates.slice(days),
      previousDates: dates.slice(0, days),
      series: {
        findingsFound: split(toSeries(found, dates)),
        findingsClosed: split(toSeries(closed, dates)),
        tasksDone: split(toSeries(tasksDone, dates)),
        aiJobs: split(toSeries(aiJobs, dates)),
        reportsSent: split(toSeries(reportsSent, dates)),
      },
      reports: { ...reportCounts!, channels: channels.map((row) => ({ channel: row.channel, count: Number(row.count) })) },
      activity: { today: hours(today), yesterday: hours(yesterday) },
      openFindingsBySeverity: severity.map((row) => ({ severity: row.severity, count: Number(row.count) })),
      openFindingsByProject: byProject.map((row) => ({ id: row.id, number: row.number, title: row.title ?? '', count: Number(row.count) })),
      tasksByStatus: taskStatus.map((row) => ({ status: row.status, count: Number(row.count) })),
      overdueTasks: Number(overdue[0]?.count ?? 0),
    };
  });
};
