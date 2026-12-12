import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Bot, ChevronDown, House, LogOut, Plus, Search, Settings, Workflow } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { api, type RecordList } from '../api';
import { useWorkspace } from '../context';
import { identifierOf, objectIcon, titleOf } from '../ui';
import { ProgressRing, useProjectProgress } from '../projects';
import { CreateRecordDialog, useRecords } from './RecordList';

const CommandPalette = ({ onClose, onCreate }: { onClose: () => void; onCreate: (objectKey: string) => void }) => {
  const { workspaceId, objects, path } = useWorkspace();
  const navigate = useNavigate();
  const lists = useQueries({
    queries: objects.map((object) => ({
      queryKey: [workspaceId, 'records', object.key, 'palette'],
      queryFn: () => api<RecordList>(`/w/${workspaceId}/records/${object.key}?limit=300`),
    })),
  });
  const go = (to: string) => {
    navigate(to);
    onClose();
  };
  return (
    <div className="palette-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <Command label="探す" onKeyDown={(event) => event.key === 'Escape' && onClose()} loop>
        <Command.Input autoFocus placeholder="記録・画面を探す、作る…" />
        <Command.List>
          <Command.Empty>見つかりません</Command.Empty>
          <Command.Group heading="作る">
            {objects.map((object) => (
              <Command.Item key={`new-${object.key}`} onSelect={() => { onClose(); onCreate(object.key); }}>
                <Plus /> {object.labelSingular}を作る
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading="移動">
            <Command.Item onSelect={() => go(path(''))}><House /> ホーム</Command.Item>
            {objects.map((object) => {
              const Icon = objectIcon(object);
              return <Command.Item key={`go-${object.key}`} onSelect={() => go(path(`/o/${object.key}`))}><Icon /> {object.labelPlural}</Command.Item>;
            })}
            <Command.Item onSelect={() => go(path('/automations'))}><Workflow /> 自動化</Command.Item>
            <Command.Item onSelect={() => go(path('/ai'))}><Bot /> AI ランナー</Command.Item>
            <Command.Item onSelect={() => go(path('/settings'))}><Settings /> 設定</Command.Item>
          </Command.Group>
          {objects.map((object, index) => {
            const Icon = objectIcon(object);
            const records = lists[index]?.data?.records ?? [];
            if (records.length === 0) return null;
            return (
              <Command.Group key={`records-${object.key}`} heading={object.labelPlural}>
                {records.map((record) => (
                  <Command.Item key={record.id} value={`${identifierOf(object, record)} ${titleOf(object, record)}`} onSelect={() => go(path(`/o/${object.key}/${record.id}`))}>
                    <Icon />
                    <span className="mono subdued">{identifierOf(object, record)}</span>
                    {titleOf(object, record)}
                  </Command.Item>
                ))}
              </Command.Group>
            );
          })}
        </Command.List>
      </Command>
    </div>
  );
};

const ROLE_LABEL: Record<string, string> = { owner: '所有者', admin: '管理者', member: 'メンバー', viewer: '閲覧のみ' };

export const Shell = () => {
  const { me, workspaceId, objects, path, role } = useWorkspace();
  const { objectKey } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const workspace = me.workspaces.find((candidate) => candidate.id === workspaceId);
  const projectList = useRecords('project', { filters: [{ field: 'status', op: 'in', value: ['proposal', 'active', 'reporting'] }], sorts: [{ field: 'startDate', direction: 'desc' }] });
  const projects = objects.some((object) => object.key === 'project') ? (projectList.data?.records ?? []).slice(0, 8) : [];
  const progressOf = useProjectProgress();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (!typing && !event.metaKey && !event.ctrlKey && event.key === 'c' && !paletteOpen && !creating) {
        event.preventDefault();
        setCreating(objectKey ?? 'task');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [objectKey, paletteOpen, creating]);

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' });
    queryClient.clear();
    navigate('/login');
  };

  return (
    <div className="app">
      <div className="shell">
        <aside className="sidebar">
          <div className="brand-row">
            <img src="/logo.svg" alt="" width={26} height={26} />
            <span>Reflex Bench</span>
          </div>
          <label className="account">
            <span className="account-text">
              <span className="account-name">{workspace?.name}</span>
              <span className="account-role">{ROLE_LABEL[role]}</span>
            </span>
            <ChevronDown size={14} className="account-chevron" />
            <select value={workspaceId} onChange={(event) => navigate(`/w/${event.target.value}`)} aria-label="ワークスペース">
              {me.workspaces.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
            </select>
          </label>
          <NavLink end to={path('')} className="nav-item"><House /> ホーム</NavLink>
          {objects.map((object) => {
            const Icon = objectIcon(object);
            return <NavLink key={object.key} to={path(`/o/${object.key}`)} className="nav-item"><Icon /> {object.labelPlural}</NavLink>;
          })}

          {projects.length > 0 && (
            <>
              <div className="nav-section">進行中の案件</div>
              {projects.map((project) => (
                <NavLink key={project.id} to={path(`/o/project/${project.id}`)} className="nav-item nav-project">
                  <ProgressRing progress={progressOf(project.id)} />
                  <span className="nav-project-name">{String(project.data.name ?? '')}</span>
                </NavLink>
              ))}
            </>
          )}

          <div className="nav-section">自動化</div>
          <NavLink to={path('/automations')} className="nav-item"><Workflow /> 自動化</NavLink>
          <NavLink to={path('/ai')} className="nav-item"><Bot /> AI ランナー</NavLink>

          <div className="sidebar-foot">
            <NavLink to={path('/settings')} className="nav-item"><Settings /> 設定</NavLink>
            <button className="nav-item" onClick={logout}><LogOut /> ログアウト <span className="nav-sub">{me.user.name}</span></button>
          </div>
        </aside>
        <main className="main">
          <div className="topbar">
            <button className="search" onClick={() => setPaletteOpen(true)}>
              <Search size={16} /> <span>探す</span> <kbd>⌘K</kbd>
            </button>
            <span className="spacer" />
            <button className="top-icon" title="設定" onClick={() => navigate(path('/settings'))}><Settings size={18} /></button>
            <button className="top-plus" title="作る（C）" onClick={() => setCreating(objectKey ?? 'task')}><Plus size={16} /></button>
          </div>
          <div className="content">
            <Outlet />
          </div>
        </main>
      </div>
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} onCreate={setCreating} />}
      {creating && <CreateRecordDialog objectKey={creating} onClose={() => setCreating(null)} />}
    </div>
  );
};
