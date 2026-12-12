import { useQueries, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { api, type RecordList } from '../api';
import { useWorkspace } from '../context';
import { Empty, fullDate, identifierOf, objectIcon, titleOf, useToast } from '../ui';

export const TrashPage = () => {
  const { workspaceId, objects, canEdit } = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const lists = useQueries({
    queries: objects.map((object) => ({
      queryKey: [workspaceId, 'records', object.key, 'trash'],
      queryFn: () => api<RecordList>(`/w/${workspaceId}/records/${object.key}?deleted=1`),
    })),
  });
  const rows = objects.flatMap((object, index) => (lists[index]?.data?.records ?? []).map((record) => ({ object, record })));
  const restore = async (objectKey: string, recordId: string) => {
    await api(`/w/${workspaceId}/records/${objectKey}/${recordId}/restore`, { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: [workspaceId] });
    toast.show('戻しました');
  };
  return (
    <div className="page page-narrow">
      <div className="page-head"><h1 className="page-title">ごみ箱</h1></div>
      <p className="muted" style={{ marginBottom: 16 }}>ごみ箱の記録は一覧や検索に出ません。戻すと、つながり・コメント・ファイルもそのまま戻ります。</p>
      {lists.every((list) => list.data) && rows.length === 0 ? (
        <Empty image="/reflex/security/shield-lock.svg" title="ごみ箱は空です" />
      ) : (
        <table className="table">
          <thead><tr><th>種類</th><th>ID</th><th>題名</th><th>消した日</th><th /></tr></thead>
          <tbody>
            {rows.map(({ object, record }) => {
              const Icon = objectIcon(object);
              return (
                <tr key={record.id}>
                  <td><span className="row"><Icon size={14} /> {object.labelSingular}</span></td>
                  <td className="id">{identifierOf(object, record)}</td>
                  <td className="primary">{titleOf(object, record)}</td>
                  <td className="subdued">{fullDate(record.updatedAt)}</td>
                  <td style={{ textAlign: 'right' }}>{canEdit && <button className="btn" onClick={() => void restore(object.key, record.id)}><RotateCcw /> 戻す</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {toast.node}
    </div>
  );
};
