import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider, useLocation, useParams } from 'react-router';
import { WorkspaceProvider, useMe } from './context';
import { ApplyPage, InvitePage, LoginPage, SignupPage } from './pages/Auth';
import { OpsPage } from './pages/Ops';
import { AutomationsPage } from './pages/Automations';
import { TrashPage } from './pages/Trash';
import { HomePage } from './pages/Home';
import { RecordDetailPage } from './pages/RecordDetail';
import { RecordListPage } from './pages/RecordList';
import { AccountPage } from './pages/Account';
import { SettingsPage } from './pages/Settings';
import { Shell } from './pages/Shell';
import { getLang, onLangChange, setLang } from './i18n';
import './styles.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: true } } });

const RequireLogin = ({ children }: { children: (me: NonNullable<ReturnType<typeof useMe>['data']>) => React.ReactNode }) => {
  const me = useMe();
  const location = useLocation();
  // 本人が言語を選んでいれば、それに合わせる
  const saved = me.data?.user.locale;
  useEffect(() => {
    if (saved && saved !== getLang()) setLang(saved);
  }, [saved]);
  if (me.isLoading) return null;
  if (!me.data) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <>{children(me.data)}</>;
};

const WorkspaceRoute = () => {
  const { workspaceId = '' } = useParams();
  return (
    <RequireLogin>
      {(me) =>
        me.workspaces.some((workspace) => workspace.id === workspaceId) ? (
          <WorkspaceProvider key={workspaceId} workspaceId={workspaceId} me={me}>
            <Shell />
          </WorkspaceProvider>
        ) : (
          <Navigate to="/" replace />
        )
      }
    </RequireLogin>
  );
};

const Root = () => <RequireLogin>{(me) => <Navigate to={me.workspaces[0] ? `/w/${me.workspaces[0].id}` : '/apply'} replace />}</RequireLogin>;

const router = createBrowserRouter([
  { path: '/', element: <Root /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/signup', element: <SignupPage /> },
  { path: '/invite/:token', element: <InvitePage /> },
  { path: '/apply', element: <ApplyPage /> },
  { path: '/ops', element: <RequireLogin>{() => <OpsPage />}</RequireLogin> },
  {
    path: '/w/:workspaceId',
    element: <WorkspaceRoute />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'o/:objectKey', element: <RecordListPage /> },
      { path: 'o/:objectKey/:recordId', element: <RecordDetailPage /> },
      { path: 'automations', element: <AutomationsPage /> },
      { path: 'trash', element: <TrashPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'account', element: <AccountPage /> },
    ],
  },
]);

// 言語が変わったら、画面をまるごと描き直す（文は描くときに t() で引くため）
const App = () => {
  const [lang, setCurrent] = useState(getLang());
  useEffect(() => onLangChange((next) => {
    setCurrent(next);
    // 標準の項目名などはサーバーから来た後に訳すので、取り直す
    void queryClient.invalidateQueries();
  }), []);
  return <RouterProvider key={lang} router={router} />;
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
