import type { FieldDefinition, ObjectDefinition } from '@bench/shared';
import { SEVERITY_OPTIONS } from '@bench/shared';
import type { FastifyInstance } from 'fastify';
import { HttpError, requireRole } from '../auth.js';
import { sql } from '../db.js';
import { loadObjects } from '../metadata.js';
import { getRecord, type RecordRow } from '../records.js';
import { assertUuid } from '../validation.js';

const optionLabel = (field: FieldDefinition | undefined, value: unknown): string =>
  field?.config.options?.find((option) => option.value === value)?.label ?? String(value ?? '');

const section = (title: string, body: unknown): string => (typeof body === 'string' && body.trim() ? `#### ${title}\n\n${body.trim()}\n` : '');

// 案件の所見から報告書の骨組みを作る。AI を使わずに出せる下書き。
export const reportRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: { workspaceId: string; projectId: string } }>('/reports/:projectId', async (request, reply) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const project = await getRecord(workspaceId, assertUuid(request.params.projectId, '案件'));
    if (project.objectKey !== 'project') throw new HttpError(404, '案件が見つかりません');
    const objects = await loadObjects(workspaceId);
    const findingObject = objects.find((object) => object.key === 'finding') as ObjectDefinition;
    const targetObject = objects.find((object) => object.key === 'target') as ObjectDefinition;
    const fieldOf = (object: ObjectDefinition, key: string) => object.fields.find((field) => field.key === key);

    const findings = await sql<RecordRow[]>`
      select id, number, data from records
      where workspace_id = ${workspaceId} and object_key = 'finding' and deleted_at is null and data->>'project' = ${project.id}`;
    const targets = await sql<RecordRow[]>`
      select id, number, data from records
      where workspace_id = ${workspaceId} and object_key = 'target' and deleted_at is null and data->>'project' = ${project.id}`;
    const severityRank = new Map(SEVERITY_OPTIONS.map((option, index) => [option.value, index]));
    findings.sort((left, right) => (severityRank.get(String(left.data.severity)) ?? 9) - (severityRank.get(String(right.data.severity)) ?? 9));

    const counts = SEVERITY_OPTIONS.map((option) => `| ${option.label} | ${findings.filter((finding) => finding.data.severity === option.value).length} |`);
    const lines = [
      `# ${String(project.data.name ?? '')} 診断報告書（下書き）`,
      '',
      `- 依頼元: ${String(project.data.client ?? '')}`,
      `- 期間: ${String(project.data.startDate ?? '')} 〜 ${String(project.data.endDate ?? '')}`,
      '',
      '## 範囲',
      '',
      String(project.data.scope ?? '（未記入）'),
      '',
      '## 対象機器',
      '',
      ...targets.map(
        (target) =>
          `- ${targetObject.prefix}-${target.number} ${String(target.data.name ?? '')}（${[target.data.vendor, target.data.model, target.data.firmwareVersion].filter(Boolean).join(' / ')}）`,
      ),
      '',
      '## 所見の集計',
      '',
      '| 深刻度 | 件数 |',
      '| --- | --- |',
      ...counts,
      '',
      '## 所見',
      '',
      ...findings.flatMap((finding) => [
        `### ${findingObject.prefix}-${finding.number} ${String(finding.data.title ?? '')}`,
        '',
        `- 深刻度: ${optionLabel(fieldOf(findingObject, 'severity'), finding.data.severity)}`,
        `- 状態: ${optionLabel(fieldOf(findingObject, 'status'), finding.data.status)}`,
        ...(finding.data.cvss ? [`- CVSS: \`${String(finding.data.cvss)}\``] : []),
        ...(finding.data.cwe ? [`- CWE: ${String(finding.data.cwe)}`] : []),
        ...(finding.data.cve ? [`- CVE: ${String(finding.data.cve)}`] : []),
        '',
        section('内容', finding.data.description),
        section('再現手順', finding.data.reproduction),
        section('対策', finding.data.remediation),
      ]),
    ];
    return reply
      .header('content-type', 'text/markdown; charset=utf-8')
      .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`report-${project.number}.md`)}`)
      .send(lines.join('\n'));
  });
};
