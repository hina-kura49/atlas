// 記録を作る小さな画面（C キー・右上の＋・各画面の「作る」）。
// Linear のように「題名を書いて Enter」で作れる。作ったあとは今の画面のまま、通知から開ける。
// 項目は下の丸い札から選ぶ。「続けて作る」をオンにすると、題名だけ空にして次を書ける。
import type { FieldDefinition, ObjectDefinition } from '@bench/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, ChevronRight, Link2, User, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError, type RecordList, type RecordRow } from './api';
import { useObject, useWorkspace } from './context';
import { isArtField, KindPicker } from './fields';
import { t } from './i18n';
import { Avatar, Badge, identifierOf, objectIcon, optionOf, Popover, PriorityIcon, StatusIcon, titleOf, WorkspaceMark } from './ui';

// ---------- 作ったあとの通知（画面の下に出す。どの画面からでも出せる） ----------

type Notice = { id: number; text: string; href?: string };
const noticeListeners = new Set<(notice: Notice | null) => void>();
let noticeSeq = 0;
export const showNotice = (text: string, href?: string): void => {
  const notice = { id: ++noticeSeq, text, href };
  noticeListeners.forEach((listener) => listener(notice));
};

export const NoticeHost = () => {
  const [notice, setNotice] = useState<Notice | null>(null);
  const navigate = useNavigate();
  useEffect(() => {
    const listener = (next: Notice | null) => setNotice(next);
    noticeListeners.add(listener);
    return () => { noticeListeners.delete(listener); };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <div className="toast notice" role="status">
      <span>{notice.text}</span>
      {notice.href && <button className="notice-open" onClick={() => { navigate(notice.href!); setNotice(null); }}>{t('開く')}</button>}
    </div>
  );
};

// ---------- 項目の札 ----------

const PILL_TYPES = ['select', 'user', 'relation', 'date'];

/** 作る画面の下に並べる項目。題名と絵の項目を除く、選ぶ種類の項目（最大 6 個） */
export const pillFieldsOf = (object: ObjectDefinition): FieldDefinition[] =>
  object.fields.filter((field) => field.key !== object.titleField && !isArtField(field) && PILL_TYPES.includes(field.type)).slice(0, 6);

/** 状態の最初の値。「未着手」があればそれ、無ければ選択肢の先頭（Linear の Todo と同じ考え） */
export const withDefaults = (object: ObjectDefinition, data: Record<string, unknown>): Record<string, unknown> => {
  const status = object.fields.find((field) => field.key === 'status' && field.type === 'select');
  if (!status || data.status !== undefined) return data;
  const options = status.config.options ?? [];
  const first = options.find((option) => option.value === 'todo') ?? options[0];
  return first ? { ...data, status: first.value } : data;
};

/** 作る画面の本文の欄。最初の長い文の項目 */
export const bodyFieldOf = (object: ObjectDefinition): FieldDefinition | undefined => object.fields.find((field) => field.type === 'longText');

const OptionIcon = ({ field, value }: { field: FieldDefinition; value: unknown }) => {
  if (field.key === 'status') return <StatusIcon options={field.config.options} value={value} />;
  if (field.key === 'priority') return <PriorityIcon value={value} />;
  return null;
};

const RelationChoices = ({ field, onPick, close }: { field: FieldDefinition; onPick: (id: string | null) => void; close: () => void }) => {
  const { workspaceId } = useWorkspace();
  const objectKey = field.config.relationObject ?? '';
  const object = useObject(objectKey);
  const [query, setQuery] = useState('');
  const list = useQuery({ queryKey: [workspaceId, 'records', objectKey, 'picker'], queryFn: () => api<RecordList>(`/w/${workspaceId}/records/${objectKey}`) });
  const records = (list.data?.records ?? []).filter((record) => `${identifierOf(object, record)} ${titleOf(object, record)}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="pill-menu">
      <input className="pill-search" autoFocus placeholder={t('探す')} value={query} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && records[0]) { event.preventDefault(); onPick(records[0].id); close(); } }} />
      <button type="button" className="pill-choice muted" onClick={() => { onPick(null); close(); }}>{t('（なし）')}</button>
      {records.slice(0, 30).map((record) => (
        <button type="button" key={record.id} className="pill-choice" onClick={() => { onPick(record.id); close(); }}>
          <span className="pill-id">{identifierOf(object, record)}</span> {titleOf(object, record)}
        </button>
      ))}
    </div>
  );
};

const FieldPill = ({ field, value, onChange }: { field: FieldDefinition; value: unknown; onChange: (value: unknown) => void }) => {
  const { members, workspaceId } = useWorkspace();
  const relationObject = useObject(field.config.relationObject ?? '');
  const relation = useQuery({
    queryKey: [workspaceId, 'records', field.config.relationObject ?? '', 'picker'],
    queryFn: () => api<RecordList>(`/w/${workspaceId}/records/${field.config.relationObject}`),
    enabled: field.type === 'relation' && Boolean(value),
  });
  const set = value !== null && value !== undefined && value !== '';
  let face: ReactNode = <span className="pill-label">{field.label}</span>;
  if (set && field.type === 'select') {
    const option = optionOf(field.config.options, value);
    face = field.key === 'status' || field.key === 'priority' ? <><OptionIcon field={field} value={value} /> {option?.label}</> : <Badge option={option} />;
  } else if (set && field.type === 'user') {
    const member = members.find((candidate) => candidate.id === value);
    face = <><Avatar member={member} size={16} /> {member?.name}</>;
  } else if (set && field.type === 'relation') {
    const record = relation.data?.records.find((candidate) => candidate.id === value);
    face = <><Link2 size={13} /> {record ? `${identifierOf(relationObject, record)} ${titleOf(relationObject, record)}` : '…'}</>;
  } else if (set && field.type === 'date') {
    face = <><Calendar size={13} /> {String(value)}</>;
  } else if (!set) {
    const Icon = field.type === 'user' ? User : field.type === 'relation' ? Link2 : field.type === 'date' ? Calendar : null;
    face = <>{field.key === 'status' || field.key === 'priority' ? <OptionIcon field={field} value={null} /> : Icon && <Icon size={13} />}<span className="pill-label">{field.label}</span></>;
  }
  return (
    <Popover
      trigger={(toggle, open) => (
        <button type="button" className={`prop-pill ${set ? 'set' : ''} ${open ? 'open' : ''}`} title={field.label} data-pill={field.key} onClick={toggle}>{face}</button>
      )}
    >
      {(close) => {
        if (field.type === 'relation') return <RelationChoices field={field} onPick={onChange} close={close} />;
        if (field.type === 'date') {
          return (
            <div className="pill-menu">
              <input className="input" type="date" autoFocus defaultValue={(value as string) ?? ''} onChange={(event) => onChange(event.target.value || null)} />
              {set && <button type="button" className="pill-choice muted" onClick={() => { onChange(null); close(); }}>{t('日付を消す')}</button>}
            </div>
          );
        }
        const choices = field.type === 'user'
          ? members.map((member) => ({ value: member.id, node: <><Avatar member={member} size={16} /> {member.name}</> }))
          : (field.config.options ?? []).map((option) => ({ value: option.value, node: field.key === 'status' || field.key === 'priority' ? <><OptionIcon field={field} value={option.value} /> {option.label}</> : <Badge option={option} /> }));
        return (
          <div className="pill-menu">
            {!choices.some((choice) => choice.value === 'none') && <button type="button" className="pill-choice muted" onClick={() => { onChange(null); close(); }}>{t('（なし）')}</button>}
            {choices.map((choice) => (
              <button type="button" key={choice.value} className={`pill-choice ${choice.value === value ? 'on' : ''}`} onClick={() => { onChange(choice.value); close(); }}>{choice.node}</button>
            ))}
          </div>
        );
      }}
    </Popover>
  );
};

// ---------- 作る画面 ----------

/** 種類を変えたとき、新しい種類にもある項目だけ値を引き継ぐ */
export const carryOver = (data: Record<string, unknown>, from: ObjectDefinition, to: ObjectDefinition): Record<string, unknown> => {
  const next: Record<string, unknown> = {};
  const title = data[from.titleField];
  if (title !== undefined) next[to.titleField] = title;
  for (const field of to.fields) {
    if (field.key === to.titleField) continue;
    const before = from.fields.find((candidate) => candidate.key === field.key && candidate.type === field.type);
    if (before && data[field.key] !== undefined) next[field.key] = data[field.key];
  }
  return next;
};

/** 「続けて作る」のとき次に残す値（題名と本文だけ空にする） */
export const keepForNext = (data: Record<string, unknown>, object: ObjectDefinition): Record<string, unknown> => {
  const body = bodyFieldOf(object);
  const next = { ...data };
  delete next[object.titleField];
  if (body) delete next[body.key];
  return next;
};

export const CreateRecordDialog = ({ objectKey, initial = {}, onClose }: { objectKey: string; initial?: Record<string, unknown>; onClose: () => void }) => {
  const { workspaceId, path, objects, me, canEdit } = useWorkspace();
  const workspace = me.workspaces.find((candidate) => candidate.id === workspaceId);
  const queryClient = useQueryClient();
  const [key, setKey] = useState(objectKey);
  const object = useObject(key);
  const navigate = useNavigate();
  const [data, setData] = useState<Record<string, unknown>>(() => {
    const start = objects.find((candidate) => candidate.key === objectKey);
    return start ? withDefaults(start, initial) : initial;
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(() => localStorage.getItem('bench.createMore') === '1');
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<() => void>(() => undefined);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const pills = useMemo(() => (object ? pillFieldsOf(object) : []), [object]);
  const body = object ? bodyFieldOf(object) : undefined;
  const artField = object?.fields.find(isArtField);

  useEffect(() => { localStorage.setItem('bench.createMore', more ? '1' : '0'); }, [more]);
  useEffect(() => {
    const element = bodyRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 320)}px`;
  }, [data, body?.key]);
  // 題名は折り返して全部見えるように、高さを中身に合わせる
  useEffect(() => {
    const element = titleRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [data, key]);
  // 札のメニューを閉じたあとなど、入力の位置が画面の外に外れても、キーがこの画面に効くようにする。
  // 外れたまま打つと、ほかの画面の早打ちのキー（C で作る など）が動いてしまうため
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || dialog.contains(document.activeElement)) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); return; }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.stopImmediatePropagation(); submitRef.current(); return; }
      if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key.length === 1) {
        event.stopImmediatePropagation();
        const title = titleRef.current;
        if (title) { title.focus(); title.setSelectionRange(title.value.length, title.value.length); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  if (!object) return null;
  const Icon = objectIcon(object);
  const title = String(data[object.titleField] ?? '');
  const set = (field: string, value: unknown) => setData((current) => ({ ...current, [field]: value }));

  const switchTo = (next: ObjectDefinition) => {
    setData((current) => withDefaults(next, carryOver(current, object, next)));
    setKey(next.key);
    setError(null);
    titleRef.current?.focus();
  };

  const submit = async () => {
    if (busy) return;
    if (!title.trim()) {
      setError(t('題名を書いてください'));
      titleRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const created = await api<RecordRow>(`/w/${workspaceId}/records/${object.key}`, { body: { ...data, [object.titleField]: title.trim() } });
      await queryClient.invalidateQueries({ queryKey: [workspaceId] });
      const href = path(`/o/${object.key}/${created.id}`);
      // 案件は作ったらそのまま中に入る（対象機器や所見はその画面から足すので）
      if (object.key === 'project' && !more) {
        onClose();
        navigate(href);
        return;
      }
      showNotice(t('{id} を作りました', { id: identifierOf(object, created) }), href);
      if (more) {
        setData(keepForNext(data, object));
        setError(null);
        titleRef.current?.focus();
      } else {
        onClose();
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('作れませんでした'));
    } finally {
      setBusy(false);
    }
  };

  submitRef.current = () => void submit();
  // 札を選んでメニューが閉じたら、題名に戻す（続けて打てるように）
  const refocus = () => requestAnimationFrame(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) titleRef.current?.focus();
  });

  return (
    <div
      className="overlay composer-overlay"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); }
      }}
    >
      <div ref={dialogRef} onClick={refocus} className="dialog composer" role="dialog" aria-label={t('{object}を作る', { object: object.labelSingular })}>
        <div className="composer-head">
          <span className="composer-ws"><WorkspaceMark workspace={workspace} size={18} /> {workspace?.name}</span>
          <ChevronRight size={14} className="composer-sep" />
          <Popover
            trigger={(toggle) => (
              <button type="button" className="composer-kind" onClick={toggle} title={t('種類を変える')}><Icon size={14} /> {t('新しい{object}', { object: object.labelSingular })}</button>
            )}
          >
            {(close) => (
              <div className="pill-menu">
                {objects.map((candidate) => {
                  const CandidateIcon = objectIcon(candidate);
                  return (
                    <button type="button" key={candidate.key} className={`pill-choice ${candidate.key === object.key ? 'on' : ''}`} onClick={() => { switchTo(candidate); close(); }}>
                      <CandidateIcon size={14} /> {candidate.labelSingular}
                    </button>
                  );
                })}
              </div>
            )}
          </Popover>
          <span className="spacer" />
          <button type="button" className="composer-close" onClick={onClose} aria-label={t('閉じる')}><X size={16} /></button>
        </div>

        <textarea
          ref={titleRef}
          className="composer-title"
          rows={1}
          autoFocus
          placeholder={t('{object}の題名', { object: object.labelSingular })}
          value={title}
          onChange={(event) => { set(object.titleField, event.target.value.replace(/\s*\n\s*/g, ' ')); setError(null); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
            if (event.key === 'ArrowDown' && body) { event.preventDefault(); bodyRef.current?.focus(); }
          }}
        />
        {body && (
          <textarea
            ref={bodyRef}
            className="composer-body"
            rows={2}
            placeholder={t('{field}を書く（任意）', { field: body.label })}
            value={String(data[body.key] ?? '')}
            onChange={(event) => set(body.key, event.target.value || undefined)}
          />
        )}
        {artField && (
          <div className="composer-art">
            <KindPicker field={artField} value={data[artField.key]} onChange={(value) => set(artField.key, value)} />
          </div>
        )}

        <div className="composer-pills">
          {pills.map((field) => <FieldPill key={field.key} field={field} value={data[field.key]} onChange={(value) => set(field.key, value)} />)}
        </div>
        {error && <div className="error composer-error">{error}</div>}

        <div className="composer-foot">
          <label className="composer-more">
            <input type="checkbox" checked={more} onChange={(event) => { setMore(event.target.checked); titleRef.current?.focus(); }} />
            <span className="switch" aria-hidden="true" />
            {t('続けて作る')}
          </label>
          <span className="spacer" />
          <button type="button" className="btn btn-primary" disabled={busy || !canEdit} onClick={() => void submit()}>
            {t('{object}を作る', { object: object.labelSingular })} <kbd>⌘↵</kbd>
          </button>
        </div>
      </div>
    </div>
  );
};
