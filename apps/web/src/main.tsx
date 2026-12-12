import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider, useLocation, useParams } from 'react-router';
import { WorkspaceProvider, useMe } from './context';
import { AiPage } from './pages/Ai';
import { InvitePage, LoginPage, SignupPage } from './pages/Auth';
import { AutomationsPage } from './pages/Automations';
import { HomePage } from './pages/Home';
import { PublicReportsPage } from './pages/PublicPage';
import { RecordDetailPage } from './pages/RecordDetail';
import { RecordListPage } from './pages/RecordList';
import { SettingsPage } from './pages/Settings';
import { Shell } from './pages/Shell';
import { TrashPage } from './pages/Trash';
import './styles.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: true } } });

const RequireLogin = ({ children }: { children: (me: NonNullable<ReturnType<typeof useMe>['data']>) => React.ReactNode }) => {
  const me = useMe();
  const location = useLocation();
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

const Root = () => <RequireLogin>{(me) => <Navigate to={me.workspaces[0] ? `/w/${me.workspaces[0].id}` : '/signup'} replace />}</RequireLogin>;

const router = createBrowserRouter([
  { path: '/', element: <Root /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/signup', element: <SignupPage /> },
  { path: '/invite/:token', element: <InvitePage /> },
  { path: '/p/:slug', element: <PublicReportsPage /> },
  {
    path: '/w/:workspaceId',
    element: <WorkspaceRoute />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'o/:objectKey', element: <RecordListPage /> },
      { path: 'o/:objectKey/:recordId', element: <RecordDetailPage /> },
      { path: 'automations', element: <AutomationsPage /> },
      { path: 'ai', element: <AiPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'trash', element: <TrashPage /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
