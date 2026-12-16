import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Check, ChevronDown, House, Inbox, LogOut, Plus, Search, Settings, Trash2, Workflow } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { TourGuide } from '../onboarding';
import { api, ApiError, type RecordList } from '../api';
import { useWorkspace } from '../context';
import { t } from '../i18n';
import { Avatar, Dialog, identifierOf, objectIcon, Popover, titleOf, WorkspaceMark } from '../ui';
import { ProgressRing, useProjectProgress } from '../projects';
import { CreateRecordDialog, useRecords } from './RecordList';
import { NoticeHost } from '../composer';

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
      <Command label={t('探す')} onKeyDown={(event) => event.key === 'Escape' && onClose()} loop>
        <Command.Input autoFocus placeholder={t('記録・画面を探す、作る…')} />
        <Command.List>
          <Command.Empty>{t('見つかりません@@search')}</Command.Empty>
          <Command.Group heading={t('作る')}>
            {objects.map((object) => (
              <Command.Item key={`new-${object.key}`} onSelect={() => { onClose(); onCreate(object.key); }}>
                <Plus /> {t('{label}を作る', { label: object.labelSingular })}
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading={t('移動')}>
            <Command.Item onSelect={() => go(path(''))}><House /> {t('ホーム')}</Command.Item>
            {objects.map((object) => {
              const Icon = objectIcon(object);
              return <Command.Item key={`go-${object.key}`} onSelect={() => go(path(`/o/${object.key}`))}><Icon /> {object.labelPlural}</Command.Item>;
            })}
            <Command.Item onSelect={() => go(path('/automations'))}><Workflow /> {t('自動化')}</Command.Item>
            <Command.Item onSelect={() => go(path('/settings'))}><Settings /> {t('設定')}</Command.Item>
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

// 役割の名前は描くときに t() で訳す
const roleLabel = (role: string): string => (ROLE_LABEL[role] ? t(ROLE_LABEL[role]) : '');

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
      setError(caught instanceof ApiError ? caught.message : t('作れませんでした'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Popover
        trigger={(toggle, open) => (
          <button className={`account ${open ? 'open' : ''}`} onClick={toggle} aria-label={t('ワークスペースを切り替える')}>
            <WorkspaceMark workspace={workspace} />
            <span className="account-text">
              <span className="account-name">{workspace?.name}</span>
              <span className="account-role">{roleLabel(role)}</span>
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
                <WorkspaceMark workspace={candidate} size={20} />
                <span className="ws-menu-name">{candidate.name}</span>
                <span className="ws-menu-role">{roleLabel(candidate.role)}</span>
                {candidate.id === workspaceId && <Check size={14} className="ws-menu-check" />}
              </button>
            ))}
            <div className="ws-menu-sep" />
            <button className="ws-menu-item" onClick={() => { close(); navigate(`/w/${workspaceId}/settings?tab=workspace`); }}><Settings size={16} /> {t('ワークスペースの設定')}</button>
            <button className="ws-menu-item" onClick={() => { close(); setCreating(true); }}><Plus size={16} /> {t('ワークスペースを作る')}</button>
          </div>
        )}
      </Popover>
      {creating && (
        <Dialog
          title={t('ワークスペースを作る')}
          onClose={() => setCreating(false)}
          footer={<><button className="btn" onClick={() => setCreating(false)}>{t('やめる')}</button><button className="btn btn-primary" form="new-workspace" disabled={busy || !name.trim()}>{t('作る')}</button></>}
        >
          <form id="new-workspace" onSubmit={create}>
            <p className="muted" style={{ marginBottom: 12 }}>{t('チームや会社、お客さんごとに分けて使えます。案件・所見・メンバー・自動化は、ワークスペースごとに別々です。')}</p>
            <label className="label" htmlFor="workspace-name">{t('名前')}</label>
            <input id="workspace-name" className="input" autoFocus maxLength={80} placeholder={t('例: Reflex 診断チーム')} value={name} onChange={(event) => setName(event.target.value)} />
            {error && <div className="error" style={{ marginTop: 10 }}>{error}</div>}
          </form>
        </Dialog>
      )}
    </>
  );
};

export const Shell = () => {
  const { me, objects, path } = useWorkspace();
  const { objectKey, recordId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [creating, setCreating] = useState<{ objectKey: string; initial: Record<string, unknown> } | null>(null);
  // 今いる画面に合わせて、作る種類と最初の値を決める（案件の画面なら、その案件の作業）
  const startCreate = (key?: string) => {
    if (key) return setCreating({ objectKey: key, initial: {} });
    if (objectKey === 'project' && recordId) return setCreating({ objectKey: 'task', initial: { project: recordId } });
    setCreating({ objectKey: objectKey ?? 'task', initial: {} });
  };
  const projectList = useRecords('project', { filters: [{ field: 'status', op: 'in', value: ['proposal', 'active', 'reporting'] }], sorts: [{ field: 'startDate', direction: 'desc' }] });
  const projects = objects.some((object) => object.key === 'project') ? (projectList.data?.records ?? []).slice(0, 8) : [];
  const progressOf = useProjectProgress();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      // ほかの画面（作成・確かめ）が開いているときは効かせない
      } else if (!typing && !event.metaKey && !event.ctrlKey && event.key === 'c' && !paletteOpen && !creating && !document.querySelector('.overlay')) {
        event.preventDefault();
        startCreate();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [objectKey, recordId, paletteOpen, creating]);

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
          <NavLink end to={path('')} className="nav-item"><House /> {t('ホーム')}</NavLink>
          {objects.map((object) => {
            const Icon = objectIcon(object);
            return <NavLink key={object.key} to={path(`/o/${object.key}`)} className="nav-item"><Icon /> {object.labelPlural}</NavLink>;
          })}

          {projects.length > 0 && (
            <>
              <div className="nav-section">{t('進行中の案件')}</div>
              {projects.map((project) => (
                <NavLink key={project.id} to={path(`/o/project/${project.id}`)} className="nav-item nav-project">
                  <ProgressRing progress={progressOf(project.id)} />
                  <span className="nav-project-name">{String(project.data.name ?? '')}</span>
                </NavLink>
              ))}
            </>
          )}

          <div className="nav-section">{t('自動化')}</div>
          <NavLink to={path('/automations')} className="nav-item"><Workflow /> {t('自動化')}</NavLink>

          <div className="sidebar-foot">
            {me.operator && <NavLink to="/ops" className="nav-item"><Inbox /> 申し込み</NavLink>}
            <NavLink to={path('/trash')} className="nav-item"><Trash2 /> {t('ゴミ箱')}</NavLink>
            <NavLink to={path('/settings')} className="nav-item"><Settings /> {t('設定')}</NavLink>
            <NavLink to={path('/account')} className="nav-item nav-me"><Avatar member={me.user} size={18} /> <span className="nav-me-name">{me.user.name}</span></NavLink>
            <button className="nav-item" onClick={logout}><LogOut /> {t('ログアウト')}</button>
          </div>
        </aside>
        <main className="main">
          <div className="topbar">
            <button className="search" onClick={() => setPaletteOpen(true)}>
              <Search size={16} /> <span>{t('探す')}</span> <kbd>⌘K</kbd>
            </button>
            <span className="spacer" />
            <button className="top-icon" title={t('設定')} onClick={() => navigate(path('/settings'))}><Settings size={18} /></button>
            <button className="top-plus" title={t('作る（C）')} onClick={() => startCreate()}><Plus size={16} /></button>
          </div>
          <div className="content">
            <Outlet />
            <TourGuide />
          </div>
        </main>
      </div>
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} onCreate={(key) => startCreate(key)} />}
      {creating && <CreateRecordDialog objectKey={creating.objectKey} initial={creating.initial} onClose={() => setCreating(null)} />}
      <NoticeHost />
    </div>
  );
};
