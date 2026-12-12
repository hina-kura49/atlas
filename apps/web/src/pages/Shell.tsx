import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Bot, House, LayoutList, LogOut, Plus, Search, Settings, Star, Trash2, Workflow } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { api, type RecordList } from '../api';
import { useWorkspace } from '../context';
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

export const Shell = () => {
  const { me, workspaceId, objects, path } = useWorkspace();
  const { objectKey } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const favorites = useFavorites();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);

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
    <div className="shell">
      <aside className="sidebar">
        <div className="account">
          <span className="ws-mark">{(me.workspaces.find((workspace) => workspace.id === workspaceId)?.name ?? 'R').slice(0, 1).toUpperCase()}</span>
          <select value={workspaceId} onChange={(event) => navigate(`/w/${event.target.value}`)} aria-label="ワークスペース">
            {me.workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
          </select>
        </div>
        <NavLink end to={path('')} className="nav-item"><House /> ホーム</NavLink>
        {objects.map((object) => {
          const Icon = objectIcon(object);
          return <NavLink key={object.key} to={path(`/o/${object.key}`)} className="nav-item"><Icon /> {object.labelPlural}</NavLink>;
        })}

        {(favorites.data?.length ?? 0) > 0 && <div className="nav-section">お気に入り</div>}
        {favorites.data?.map((favorite) => {
          const object = objects.find((candidate) => candidate.key === (favorite.recordObjectKey ?? favorite.viewObjectKey));
          if (favorite.viewId) {
            return (
              <NavLink key={favorite.id} to={path(`/o/${favorite.viewObjectKey}?view=${favorite.viewId}`)} className="nav-item">
                <LayoutList /> <span className="nav-sub">{favorite.viewName}</span>
              </NavLink>
            );
          }
          const title = String(favorite.recordData?.[object?.titleField ?? 'name'] ?? '');
          return (
            <NavLink key={favorite.id} to={path(`/o/${favorite.recordObjectKey}/${favorite.recordId}`)} className="nav-item">
              <Star /> <span className="nav-sub">{title || `${object?.prefix}-${favorite.recordNumber}`}</span>
            </NavLink>
          );
        })}

        <div className="nav-section">自動化</div>
        <NavLink to={path('/automations')} className="nav-item"><Workflow /> 自動化</NavLink>
        <NavLink to={path('/ai')} className="nav-item"><Bot /> AI ランナー</NavLink>

        <div className="sidebar-foot">
          <NavLink to={path('/trash')} className="nav-item"><Trash2 /> ごみ箱</NavLink>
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
          <button className="top-icon brand" title="作る（C）" onClick={() => setCreating(objectKey ?? 'task')}><Plus size={18} /></button>
          <button className="top-icon" title="設定" onClick={() => navigate(path('/settings'))}><Settings size={18} /></button>
        </div>
        <div className="content">
          <Outlet />
        </div>
      </main>
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} onCreate={setCreating} />}
      {creating && <CreateRecordDialog objectKey={creating} onClose={() => setCreating(null)} />}
    </div>
  );
};
