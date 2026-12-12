import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Bot, House, LogOut, Moon, Plus, Search, Settings, Sun, Workflow } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { api, type RecordList } from '../api';
import { useWorkspace } from '../context';
import { identifierOf, objectIcon, titleOf } from '../ui';
import { CreateRecordModal } from './RecordList';

export const useTheme = () => {
  const [theme, setTheme] = useState(() => localStorage.getItem('bench-theme') ?? 'light');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('bench-theme', theme);
  }, [theme]);
  return { theme, toggle: () => setTheme((current) => (current === 'dark' ? 'light' : 'dark')) };
};

const CommandPalette = ({ onClose, onCreate, onToggleTheme }: { onClose: () => void; onCreate: (objectKey: string) => void; onToggleTheme: () => void }) => {
  const { workspaceId, objects, path } = useWorkspace();
  const navigate = useNavigate();
  const lists = useQueries({
    queries: objects.map((object) => ({
      queryKey: [workspaceId, 'records', object.key, ''],
      queryFn: () => api<RecordList>(`/w/${workspaceId}/records/${object.key}`),
    })),
  });
  const go = (to: string) => {
    navigate(to);
    onClose();
  };
  return (
    <div className="palette-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <Command label="コマンド" onKeyDown={(event) => event.key === 'Escape' && onClose()} loop>
        <Command.Input autoFocus placeholder="移動・作成・記録を探す…" />
        <Command.List>
          <Command.Empty>見つかりません</Command.Empty>
          <Command.Group heading="作成">
            {objects.map((object) => {
              const Icon = objectIcon(object);
              return (
                <Command.Item key={`new-${object.key}`} onSelect={() => { onClose(); onCreate(object.key); }}>
                  <Plus /> {object.labelSingular}を作る
                  <Icon style={{ marginLeft: 'auto' }} />
                </Command.Item>
              );
            })}
          </Command.Group>
          <Command.Group heading="移動">
            <Command.Item onSelect={() => go(path(''))}><House /> ホーム</Command.Item>
            {objects.map((object) => {
              const Icon = objectIcon(object);
              return (
                <Command.Item key={`go-${object.key}`} onSelect={() => go(path(`/o/${object.key}`))}>
                  <Icon /> {object.labelPlural}
                </Command.Item>
              );
            })}
            <Command.Item onSelect={() => go(path('/automations'))}><Workflow /> 自動化</Command.Item>
            <Command.Item onSelect={() => go(path('/ai'))}><Bot /> AI ランナー</Command.Item>
            <Command.Item onSelect={() => go(path('/settings'))}><Settings /> 設定</Command.Item>
            <Command.Item onSelect={() => { onToggleTheme(); onClose(); }}><Moon /> 明るさを切り替える</Command.Item>
          </Command.Group>
          {objects.map((object, index) => {
            const Icon = objectIcon(object);
            const records = lists[index]?.data?.records ?? [];
            if (records.length === 0) return null;
            return (
              <Command.Group key={`records-${object.key}`} heading={object.labelPlural}>
                {records.map((record) => (
                  <Command.Item
                    key={record.id}
                    value={`${identifierOf(object, record)} ${titleOf(object, record)}`}
                    onSelect={() => go(path(`/o/${object.key}/${record.id}`))}
                  >
                    <Icon />
                    <span className="mono faint">{identifierOf(object, record)}</span>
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
  const { theme, toggle } = useTheme();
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
        <div className="workspace-switch">
          <img src={theme === 'dark' ? '/probe/simple-dark.svg' : '/probe/simple-light.svg'} alt="" />
          <select value={workspaceId} onChange={(event) => navigate(`/w/${event.target.value}`)} aria-label="ワークスペース">
            {me.workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
        </div>
        <button className="search-button" onClick={() => setPaletteOpen(true)}>
          <Search size={14} /> 探す・作る <kbd>⌘K</kbd>
        </button>
        <NavLink end to={path('')} className="nav-link">
          <House /> ホーム
        </NavLink>
        <div className="nav-section">診断</div>
        {objects.map((object) => {
          const Icon = objectIcon(object);
          return (
            <NavLink key={object.key} to={path(`/o/${object.key}`)} className="nav-link">
              <Icon /> {object.labelPlural}
            </NavLink>
          );
        })}
        <div className="nav-section">自動化</div>
        <NavLink to={path('/automations')} className="nav-link">
          <Workflow /> 自動化
        </NavLink>
        <NavLink to={path('/ai')} className="nav-link">
          <Bot /> AI ランナー
        </NavLink>
        <div className="sidebar-footer">
          <NavLink to={path('/settings')} className="nav-link">
            <Settings /> 設定
          </NavLink>
          <button className="nav-link btn-ghost" style={{ border: 'none', cursor: 'pointer' }} onClick={toggle}>
            {theme === 'dark' ? <Sun /> : <Moon />} {theme === 'dark' ? '明るい表示' : '暗い表示'}
          </button>
          <button className="nav-link btn-ghost" style={{ border: 'none', cursor: 'pointer' }} onClick={logout}>
            <LogOut /> ログアウト（{me.user.name}）
          </button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} onCreate={setCreating} onToggleTheme={toggle} />}
      {creating && <CreateRecordModal objectKey={creating} onClose={() => setCreating(null)} />}
    </div>
  );
};
