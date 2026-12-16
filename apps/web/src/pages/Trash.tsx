import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api';
import { useWorkspace } from '../context';
import { t } from '../i18n';
import { Empty, fullDate, useToast } from '../ui';

type TrashItem = { id: string; objectKey: string; identifier: string; title: string; deletedAt: string; purgeAt: string; deletedBy: string | null };

const daysLeft = (purgeAt: string): number => Math.max(0, Math.ceil((new Date(purgeAt).getTime() - Date.now()) / 86_400_000));

// ゴミ箱: 消した記録は 30 日ここに残り、そのあと完全に消える。それまでは戻せる
export const TrashPage = () => {
  const { workspaceId, objects, members, canEdit, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: [workspaceId, 'trash'], queryFn: () => api<{ items: TrashItem[] }>(`/w/${workspaceId}/trash`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [workspaceId] });
  const fail = (error: unknown) => toast.show(error instanceof ApiError ? error.message : t('うまくいきませんでした'));
  const restore = useMutation({
    mutationFn: (item: TrashItem) => api(`/w/${workspaceId}/trash/${item.id}/restore`, { method: 'POST' }),
    onSuccess: (_, item) => { toast.show(t('{id} を戻しました', { id: item.identifier })); void refresh(); },
    onError: fail,
  });
  const purge = useMutation({
    mutationFn: (item: TrashItem) => api(`/w/${workspaceId}/trash/${item.id}`, { method: 'DELETE' }),
    onSuccess: () => void refresh(),
    onError: fail,
  });
  const labelOf = (key: string) => objects.find((object) => object.key === key)?.labelSingular ?? key;
  const nameOf = (id: string | null) => members.find((member) => member.id === id)?.name ?? '—';
  const items = list.data?.items ?? [];

  return (
    <div className="page">
      <div className="page-head">
        <div className="grow">
          <div className="page-title">{t('ゴミ箱')}</div>
          <p className="muted" style={{ marginTop: 4 }}>{t('消した記録は 30 日ここに残り、そのあと完全に消えます。それまでは「戻す」で元に戻せます。')}</p>
        </div>
      </div>
      {list.isSuccess && items.length === 0 && <Empty image="/reflex/tools/logic-analyzer.svg" title={t('ゴミ箱は空です')} />}
      {items.length > 0 && (
        <div className="table-wrap">
          <table className="table" data-trash>
            <thead><tr><th>{t('種類')}</th><th>ID</th><th>{t('名前')}</th><th>{t('消した人')}</th><th>{t('消した日時')}</th><th>{t('完全に消えるまで')}</th><th /></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} data-trash-id={item.id}>
                  <td>{labelOf(item.objectKey)}</td>
                  <td className="id">{item.identifier}</td>
                  <td className="primary">{item.title || '—'}</td>
                  <td>{nameOf(item.deletedBy)}</td>
                  <td>{fullDate(item.deletedAt)}</td>
                  <td>{t('あと {days} 日', { days: daysLeft(item.purgeAt) })}</td>
                  <td style={{ textAlign: 'right' }}>
                    {canEdit && <button className="btn" disabled={restore.isPending} onClick={() => restore.mutate(item)}><RotateCcw size={14} /> {t('戻す')}</button>}
                    {isAdmin && (
                      <button className="btn btn-ghost btn-danger" style={{ marginLeft: 6 }} disabled={purge.isPending}
                        onClick={() => window.confirm(t('{id} を今すぐ完全に消しますか？（元に戻せません）', { id: item.identifier })) && purge.mutate(item)}>
                        <Trash2 size={14} /> {t('完全に消す')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
