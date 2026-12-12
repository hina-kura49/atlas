import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useWorkspace } from './context';

export type Pair = { current: number[]; previous: number[] };
export type Dashboard = {
  days: number;
  today: string;
  dates: string[];
  previousDates: string[];
  series: { findingsFound: Pair; findingsClosed: Pair; tasksDone: Pair; aiJobs: Pair };
  activity: { today: number[]; yesterday: number[] };
  openFindingsBySeverity: { severity: string | null; count: number }[];
  openFindingsByProject: { id: string; number: number; title: string; count: number }[];
  tasksByStatus: { status: string | null; count: number }[];
  overdueTasks: number;
};

export const useDashboard = (days = 28) => {
  const { workspaceId } = useWorkspace();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return useQuery({
    queryKey: [workspaceId, 'dashboard', days, tz],
    queryFn: () => api<Dashboard>(`/w/${workspaceId}/dashboard?days=${days}&tz=${encodeURIComponent(tz)}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
};
