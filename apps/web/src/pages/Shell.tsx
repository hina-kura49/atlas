import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Check, ChevronDown, House, LogOut, Plus, Search, Settings, Workflow } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { api, ApiError, type RecordList } from '../api';
import { useWorkspace } from '../context';
import { Dialog, identifierOf, objectIcon, Popover, titleOf } from '../ui';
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

// ワークスペースの頭文字の四角。名前から色を決めるので、同じワークスペースはいつも同じ色
const WS_COLORS = ['#533afd', '#0e7490', '#b45309', '#15803d', '#be185d', '#4338ca', '#0f766e', '#a21caf'];
const WorkspaceMark = ({ name, size = 22 }: { name: string; size?: number }) => {
  const hash = [...name].reduce((total, char) => total + char.codePointAt(0)!, 0);
  return (
    <span className="ws-mark" style={{ width: size, height: size, background: WS_COLORS[hash % WS_COLORS.length], fontSize: size * 0.5 }}>
      {[...name.trim()][0]?.toUpperCase() ?? '?'}
    </span>
  );
};

// Linear のようなワークスペースの切り替え。ここから新しく作れる
const WorkspaceSwitcher = () => {
  const { workspaceId, me, role } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const workspace = me.workspaces.find((candidate) => candidate.id === workspaceId);
  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ workspaceId: string }>('/workspaces', { body: { name } });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      setCreating(false);
      setName('');
      navigate(`/w/${result.workspaceId}?welcome=1`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : '作れませんでした');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Popover
        trigger={(toggle, open) => (
          <button className={`account ${open ? 'open' : ''}`} onClick={toggle} aria-label="ワークスペースを切り替える">
            <WorkspaceMark name={workspace?.name ?? ''} />
            <span className="account-text">
              <span className="account-name">{workspace?.name}</span>
              <span className="account-role">{ROLE_LABEL[role]}</span>
            </span>
            <ChevronDown size={14} className="account-chevron" />
          </button>
        )}
      >
        {(close) => (
          <div className="ws-menu">
            <div className="ws-menu-email">{me.user.email}</div>
            {me.workspaces.map((candidate) => (
              <button key={candidate.id} className="ws-menu-item" onClick={() => { close(); navigate(`/w/${candidate.id}`); }}>
                <WorkspaceMark name={candidate.name} size={20} />
                <span className="ws-menu-name">{candidate.name}</span>
                <span className="ws-menu-role">{ROLE_LABEL[candidate.role]}</span>
                {candidate.id === workspaceId && <Check size={14} className="ws-menu-check" />}
              </button>
            ))}
            <div className="ws-menu-sep" />
            <button className="ws-menu-item" onClick={() => { close(); setCreating(true); }}><Plus size={16} /> ワークスペースを作る</button>
          </div>
        )}
      </Popover>
      {creating && (
        <Dialog
          title="ワークスペースを作る"
          onClose={() => setCreating(false)}
          footer={<><button className="btn" onClick={() => setCreating(false)}>やめる</button><button className="btn btn-primary" form="new-workspace" disabled={busy || !name.trim()}>作る</button></>}
        >
          <form id="new-workspace" onSubmit={create}>
            <p className="muted" style={{ marginBottom: 12 }}>チームや会社、お客さんごとに分けて使えます。案件・所見・メンバー・自動化は、ワークスペースごとに別々です。</p>
            <label className="label" htmlFor="workspace-name">名前</label>
            <input id="workspace-name" className="input" autoFocus maxLength={80} placeholder="例: Reflex 診断チーム" value={name} onChange={(event) => setName(event.target.value)} />
            {error && <div className="error" style={{ marginTop: 10 }}>{error}</div>}
          </form>
        </Dialog>
      )}
    </>
  );
};

export const Shell = () => {
  const { me, objects, path } = useWorkspace();
  const { objectKey } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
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
            <span>Reflex Atlas</span>
          </div>
          <WorkspaceSwitcher />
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
