import { SEVERITY_OPTIONS } from '@bench/shared';
import { useNavigate } from 'react-router';
import { useObject, useWorkspace } from '../context';
import { Empty } from '../ui';
import { RecordRowView, useRecords } from './RecordList';

const OPEN_FINDING = new Set(['triage', 'confirmed', 'reported']);
const OPEN_TASK = new Set(['todo', 'inProgress', 'review']);

export const HomePage = () => {
  const { me, path } = useWorkspace();
  const navigate = useNavigate();
  const projectObject = useObject('project');
  const findingObject = useObject('finding');
  const taskObject = useObject('task');
  const projects = useRecords('project');
  const findings = useRecords('finding');
  const tasks = useRecords('task');

  const openFindings = (findings.data?.records ?? []).filter((record) => OPEN_FINDING.has(String(record.data.status)));
  const myTasks = (tasks.data?.records ?? []).filter((record) => record.data.assignee === me.user.id && OPEN_TASK.has(String(record.data.status)));
  const activeProjects = (projects.data?.records ?? []).filter((record) => record.data.status === 'active' || record.data.status === 'reporting');
  const urgent = openFindings.filter((record) => record.data.severity === 'critical' || record.data.severity === 'high');

  return (
    <>
      <div className="topbar">
        <h1>ホーム</h1>
      </div>
      <div className="content">
        <div className="page">
          <div className="welcome">
            <img src="/probe/happy.svg" alt="" />
            <div>
              <h2>{me.user.name} さん、おかえりなさい</h2>
              <div className="muted">
                <kbd>⌘K</kbd> で移動・作成、<kbd>C</kbd> でその場で作成できます。
              </div>
            </div>
          </div>
          <div className="stat-grid">
            <div className="stat">
              <div className="value">{activeProjects.length}</div>
              <p className="label">進行中の案件</p>
            </div>
            <div className="stat">
              <div className="value">{openFindings.length}</div>
              <p className="label">対応中の所見</p>
            </div>
            <div className="stat">
              <div className="value" style={{ color: urgent.length ? 'var(--tone-red)' : undefined }}>{urgent.length}</div>
              <p className="label">Critical・High</p>
            </div>
            <div className="stat">
              <div className="value">{myTasks.length}</div>
              <p className="label">自分の作業</p>
            </div>
          </div>

          <div className="section-title">自分の作業</div>
          {taskObject && myTasks.length > 0 ? (
            <div className="backlinks">
              {myTasks.map((record) => (
                <RecordRowView key={record.id} object={taskObject} record={record} relations={tasks.data?.relations ?? {}} onOpen={() => navigate(path(`/o/task/${record.id}`))} />
              ))}
            </div>
          ) : (
            <Empty image="/probe/determined.svg" title="手元の作業はありません" />
          )}

          <div className="section-title">深刻度の高い順の所見</div>
          {findingObject && openFindings.length > 0 ? (
            <div className="backlinks">
              {[...openFindings]
                .sort(
                  (left, right) =>
                    SEVERITY_OPTIONS.findIndex((option) => option.value === left.data.severity) -
                    SEVERITY_OPTIONS.findIndex((option) => option.value === right.data.severity),
                )
                .slice(0, 8)
                .map((record) => (
                  <RecordRowView key={record.id} object={findingObject} record={record} relations={findings.data?.relations ?? {}} onOpen={() => navigate(path(`/o/finding/${record.id}`))} />
                ))}
            </div>
          ) : (
            <Empty image="/probe/found-bug.svg" title="対応中の所見はありません" />
          )}

          {projectObject && activeProjects.length > 0 && (
            <>
              <div className="section-title">進行中の案件</div>
              <div className="backlinks">
                {activeProjects.map((record) => (
                  <RecordRowView key={record.id} object={projectObject} record={record} relations={projects.data?.relations ?? {}} onOpen={() => navigate(path(`/o/project/${record.id}`))} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
};
