import { localizeObjects, type ObjectDefinition } from '@bench/shared';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, type ReactNode } from 'react';
import { api, type Me, type Member, type Role } from './api';
import { getLang, t } from './i18n';

type WorkspaceState = {
  workspaceId: string;
  me: Me;
  role: Role;
  objects: ObjectDefinition[];
  members: Member[];
  canEdit: boolean;
  isAdmin: boolean;
  path: (suffix: string) => string;
};

const WorkspaceContext = createContext<WorkspaceState | null>(null);

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), retry: false });

export const WorkspaceProvider = ({ workspaceId, me, children }: { workspaceId: string; me: Me; children: ReactNode }) => {
  const metadata = useQuery({ queryKey: [workspaceId, 'metadata'], queryFn: () => api<ObjectDefinition[]>(`/w/${workspaceId}/metadata`) });
  const members = useQuery({ queryKey: [workspaceId, 'members'], queryFn: () => api<Member[]>(`/w/${workspaceId}/members`) });
  const role = me.workspaces.find((workspace) => workspace.id === workspaceId)?.role ?? 'viewer';
  if (!metadata.data || !members.data) return null;
  const value: WorkspaceState = {
    workspaceId,
    me,
    role,
    objects: localizeObjects(metadata.data, getLang()),
    members: members.data,
    canEdit: role !== 'viewer',
    isAdmin: role === 'admin' || role === 'owner',
    path: (suffix) => `/w/${workspaceId}${suffix}`,
  };
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export const useWorkspace = (): WorkspaceState => {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error(t('WorkspaceProvider の外です'));
  return value;
};

export const useObject = (objectKey: string): ObjectDefinition | undefined => useWorkspace().objects.find((object) => object.key === objectKey);
