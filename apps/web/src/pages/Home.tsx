import type { ObjectDefinition } from '@bench/shared';
import { AlertTriangle, Briefcase, Bug, CircleCheck } from 'lucide-react';
import { useNavigate } from 'react-router';
import type { RecordRow, RelationTitle } from '../api';
import { useObject, useWorkspace } from '../context';
import { FieldDisplay } from '../fields';
import { Badge, deviceArt, Empty, identifierOf, optionOf, shortDate, titleOf } from '../ui';
import { useRecords } from './RecordList';

const OPEN_FINDING = ['triage', 'confirmed', 'reported'];
const OPEN_TASK = ['todo', 'inProgress', 'review'];

const MiniTable = ({ object, records, relations, columns }: { object: ObjectDefinition; records: RecordRow[]; relations: Record<string, RelationTitle>; columns: string[] }) => {
  const navigate = useNavigate();
  const { path } = useWorkspace();
  const fields = columns.map((key) => object.fields.find((field) => field.key === key)).filter((field) => field !== undefined);
  return (
    <table className="table">
      <thead>
        <tr>
          <th>ID</th>
          <th>{object.fields.find((field) => field.key === object.titleField)?.label}</th>
          {fields.map((field) => <th key={field.key}>{field.label}</th>)}
          <th style={{ textAlign: 'right' }}>更新</th>
        </tr>
      </thead>
      <tbody>
        {records.map((record) => (
          <tr key={record.id} className="clickable" onClick={() => navigate(path(`/o/${object.key}/${record.id}`))}>
            <td className="id">{identifierOf(object, record)}</td>
            <td className="primary">{titleOf(object, record)}</td>
            {fields.map((field) => (
              <td key={field.key}>
                {field.type === 'select' ? <Badge option={optionOf(field.config.options, record.data[field.key])} /> : <FieldDisplay field={field} value={record.data[field.key]} relations={relations} />}
              </td>
            ))}
            <td className="subdued" style={{ textAlign: 'right' }}>{shortDate(record.updatedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export const HomePage = () => {
  const { me, path } = useWorkspace();
  const navigate = useNavigate();
  const projectObject = useObject('project');
  const findingObject = useObject('finding');
  const taskObject = useObject('task');
  const targetObject = useObject('target');
  const projects = useRecords('project', { filters: [{ field: 'status', op: 'in', value: ['active', 'reporting'] }] });
  const findings = useRecords('finding', { filters: [{ field: 'status', op: 'in', value: OPEN_FINDING }], sorts: [{ field: 'severity', direction: 'asc' }] });
  const tasks = useRecords('task', { filters: [{ field: 'status', op: 'in', value: OPEN_TASK }, { field: 'assignee', op: 'eq', value: me.user.id }], sorts: [{ field: 'priority', direction: 'asc' }] });
  const targets = useRecords('target');

  const urgent = (findings.data?.records ?? []).filter((record) => record.data.severity === 'critical' || record.data.severity === 'high');
  const metrics = [
    { label: '進行中の案件', value: projects.data?.records.length, icon: Briefcase, to: '/o/project' },
    { label: '対応中の所見', value: findings.data?.records.length, icon: Bug, to: '/o/finding' },
    { label: 'Critical・High', value: urgent.length, icon: AlertTriangle, to: '/o/finding', danger: urgent.length > 0 },
    { label: '自分の作業', value: tasks.data?.records.length, icon: CircleCheck, to: '/o/task' },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">ホーム</h1>
      </div>
      <div className="banner">
        <img src="/probe/happy.svg" alt="" style={{ width: 88 }} />
        <div>
          <h2>{me.user.name} さん、おかえりなさい</h2>
          <p className="muted"><kbd>⌘K</kbd> で探す・移動、<kbd>C</kbd> でその場で作れます。</p>
        </div>
      </div>

      <div className="metrics">
        {metrics.map((metric) => (
          <div key={metric.label} className="metric" style={{ cursor: 'pointer' }} onClick={() => navigate(path(metric.to))}>
            <div className="metric-label"><metric.icon size={14} /> {metric.label}</div>
            <div className="metric-value" style={{ color: metric.danger ? 'var(--danger)' : undefined }}>{metric.value ?? '—'}</div>
          </div>
        ))}
      </div>

      {targetObject && (targets.data?.records.length ?? 0) > 0 && (
        <>
          <div className="section-head"><h2>対象機器</h2><div className="actions"><button className="link" onClick={() => navigate(path('/o/target'))}>すべて見る</button></div></div>
          <div className="row" style={{ gap: 12, overflowX: 'auto', paddingBottom: 4 }}>
            {targets.data!.records.slice(0, 8).map((record) => (
              <div key={record.id} className="card" style={{ width: 180, flex: 'none', cursor: 'pointer' }} onClick={() => navigate(path(`/o/target/${record.id}`))}>
                <img src={deviceArt(record.data.kind)} alt="" style={{ width: '100%', height: 100, objectFit: 'contain', background: 'linear-gradient(135deg,#f7f5ff,#ebe6ff)', borderRadius: '8px 8px 0 0' }} />
                <div style={{ padding: '10px 12px' }}>
                  <div className="mono subdued">{identifierOf(targetObject, record)}</div>
                  <div style={{ color: 'var(--text-strong)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{titleOf(targetObject, record)}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="section-head"><h2>自分の作業</h2></div>
      {taskObject && tasks.data?.records.length ? (
        <MiniTable object={taskObject} records={tasks.data.records} relations={tasks.data.relations} columns={['priority', 'status', 'dueDate']} />
      ) : (
        <Empty image="/probe/determined.svg" title="手元の作業はありません" />
      )}

      <div className="section-head"><h2>深刻度の高い順の所見</h2></div>
      {findingObject && findings.data?.records.length ? (
        <MiniTable object={findingObject} records={findings.data.records.slice(0, 8)} relations={findings.data.relations} columns={['severity', 'status', 'target']} />
      ) : (
        <Empty image="/probe/found-bug.svg" title="対応中の所見はありません" />
      )}

      {projectObject && (projects.data?.records.length ?? 0) > 0 && (
        <>
          <div className="section-head"><h2>進行中の案件</h2></div>
          <MiniTable object={projectObject} records={projects.data!.records} relations={projects.data!.relations} columns={['status', 'client', 'dueDate']} />
        </>
      )}
    </div>
  );
};
