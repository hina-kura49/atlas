import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Bot, ChartNoAxesColumn, ChevronDown, Clock, Globe, House, LayoutList, LogOut, Plus, Search, Settings, Star, Trash2, Workflow, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { api, type RecordList } from '../api';
import { useWorkspace } from '../context';
import { useDashboard, usePublicSettings } from '../dashboard';
import { PRESETS } from '../presets';
import { identifierOf, objectIcon, titleOf } from '../ui';
import { CreateRecordDialog } from './RecordList';

export type Favorite = {
  id: string;
  recordId: string | null;
  viewId: string | null;
  recordObjectKey: string | null;
  recordNumber: number | null;
  recordData: Record<string, unknown> | null;
  viewName: string | null;
  viewObjectKey: string | null;
};

export const useFavorites = () => {
  const { workspaceId } = useWorkspace();
  return useQuery({ queryKey: [workspaceId, 'favorites'], queryFn: () => api<Favorite[]>(`/w/${workspaceId}/favorites`) });
};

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
            <Command.Item onSelect={() => go(path('/trash'))}><Trash2 /> ごみ箱</Command.Item>
            <Command.Item onSelect={() => go(path('/settings'))}><Settings /> 設定</Command.Item>
          </Command.Group>
          {objects.map((object, index) => {
            const Icon = objectIcon(object);
            const records = lists[index]?.data?.records ?? [];
            if (records.length === 0) return null;
            return (
              <Command.Group key={`records-${object.key}`} heading={object.labelPlural}>
                {records.map((record) => (
                  <Command.Item key={record.id} value={`${identifierOf(object, record)} ${titleOf(object, record)} ${String(record.data.product ?? '')} ${String(record.data.cve ?? '')}`} onSelect={() => go(path(`/o/${object.key}/${record.id}`))}>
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

// 左下の「公開までの進み具合」。閉じたらこのブラウザでは出さない
const Progress = () => {
  const { workspaceId, path } = useWorkspace();
  const navigate = useNavigate();
  const dashboard = useDashboard();
  const key = `bench-progress-hidden:${workspaceId}`;
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === '1');
  const reports = dashboard.data?.reports;
  if (hidden || !reports || reports.total === 0) return null;
  const percent = Math.max(3, Math.round(((reports.published + reports.settled * 0.5) / reports.total) * 100));
  return (
    <div className="guide" onClick={() => navigate(path('/o/report'))}>
      <div className="guide-head">
        <span>公開までの進み具合</span>
        <button className="guide-close" title="閉じる" onClick={(event) => { event.stopPropagation(); localStorage.setItem(key, '1'); setHidden(true); }}><X size={14} /></button>
      </div>
      <div className="guide-bar"><span style={{ width: `${percent}%` }} /></div>
      <div className="guide-text">公開済み <b>{reports.published}</b> / {reports.total} 件・認定や修正 <b>{reports.settled}</b> 件</div>
    </div>
  );
};

export const Shell = () => {
  const { me, workspaceId, objects, path, role } = useWorkspace();
  const { objectKey } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const favorites = useFavorites();
  const publicSettings = usePublicSettings();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const workspace = me.workspaces.find((candidate) => candidate.id === workspaceId);
  const presetHere = new URLSearchParams(location.search).get('preset');
  const settingsTab = new URLSearchParams(location.search).get('tab');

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
  const publicUrl = publicSettings.data?.enabled && publicSettings.data.slug ? `/p/${publicSettings.data.slug}` : null;
  // ショートカットの行は、絞り込み（?preset=）が一致したときだけ選ばれた形にする
  const navClass = ({ isActive }: { isActive: boolean }) => `nav-item ${isActive && !presetHere ? 'active' : ''}`;

  return (
    <div className="app">
      <div className="top-banner">
        <div className="top-banner-left">{workspace?.name}</div>
        <div className="top-banner-center">
          {publicUrl ? '公開ページには「公開ページに出す」にした報告だけが、出してよい項目だけで載ります。' : 'AI は、あなたの Mac で、あなたのサブスクの CLI で動きます。サーバーは AI を呼びません。'}
        </div>
        {publicUrl ? (
          <a className="top-banner-btn" href={publicUrl} target="_blank" rel="noreferrer">公開ページを見る</a>
        ) : (
          <button className="top-banner-btn" onClick={() => navigate(path('/ai'))}>AI ランナー</button>
        )}
      </div>
      <div className="shell">
        <aside className="sidebar">
          <label className="account">
            <span className="ws-mark">{(workspace?.name ?? 'R').slice(0, 1).toUpperCase()}</span>
            <span className="account-text">
              <span className="account-role">{ROLE_LABEL[role]}</span>
              <span className="account-name">{workspace?.name}</span>
            </span>
            <ChevronDown size={14} className="account-chevron" />
            <select value={workspaceId} onChange={(event) => navigate(`/w/${event.target.value}`)} aria-label="ワークスペース">
              {me.workspaces.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
            </select>
          </label>
          <NavLink end to={path('')} className="nav-item"><House /> ホーム</NavLink>
          {objects.map((object) => {
            const Icon = objectIcon(object);
            return <NavLink key={object.key} to={path(`/o/${object.key}`)} className={navClass}><Icon /> {object.labelPlural}</NavLink>;
          })}

          <div className="nav-section">ショートカット</div>
          {PRESETS.filter((preset) => objects.some((object) => object.key === preset.objectKey)).map((preset) => (
            <NavLink
              key={preset.key}
              to={path(`/o/${preset.objectKey}?preset=${preset.key}`)}
              className={() => `nav-item ${presetHere === preset.key ? 'active' : ''}`}
            >
              <Clock /> <span className="nav-sub-strong">{preset.label}</span>
            </NavLink>
          ))}

          {(favorites.data?.length ?? 0) > 0 && <div className="nav-section">お気に入り</div>}
          {favorites.data?.map((favorite) => {
            const object = objects.find((candidate) => candidate.key === (favorite.recordObjectKey ?? favorite.viewObjectKey));
            if (favorite.viewId) {
              return (
                <NavLink key={favorite.id} to={path(`/o/${favorite.viewObjectKey}?view=${favorite.viewId}`)} className="nav-item">
                  <LayoutList /> <span className="nav-sub-strong">{favorite.viewName}</span>
                </NavLink>
              );
            }
            const title = String(favorite.recordData?.[object?.titleField ?? 'name'] ?? '');
            return (
              <NavLink key={favorite.id} to={path(`/o/${favorite.recordObjectKey}/${favorite.recordId}`)} className="nav-item">
                <Star /> <span className="nav-sub-strong">{title || `${object?.prefix}-${favorite.recordNumber}`}</span>
              </NavLink>
            );
          })}

          <div className="nav-section">自動化</div>
          <NavLink to={path('/automations')} className="nav-item"><Workflow /> 自動化</NavLink>
          <NavLink to={path('/ai')} className="nav-item"><Bot /> AI ランナー</NavLink>

          <div className="nav-section">そのほか</div>
          <NavLink to={path('/settings?tab=public')} className={({ isActive }) => `nav-item ${isActive && settingsTab === 'public' ? 'active' : ''}`}><Globe /> 公開ページと開示の方針</NavLink>
          <NavLink to={path('/trash')} className="nav-item"><Trash2 /> ごみ箱</NavLink>
          <NavLink to={path('/settings')} className={({ isActive }) => `nav-item ${isActive && settingsTab !== 'public' ? 'active' : ''}`}><Settings /> 設定</NavLink>
          <button className="nav-item" onClick={logout}><LogOut /> ログアウト <span className="nav-sub">{me.user.name}</span></button>

          <div className="sidebar-foot">
            <Progress />
          </div>
        </aside>
        <main className="main">
          <div className="topbar">
            <button className="search" onClick={() => setPaletteOpen(true)}>
              <Search size={16} /> <span>記録・製品・CVE を探す</span> <kbd>⌘K</kbd>
            </button>
            <span className="spacer" />
            <button className="top-icon" title="ホーム" onClick={() => navigate(path(''))}><ChartNoAxesColumn size={18} /></button>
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
