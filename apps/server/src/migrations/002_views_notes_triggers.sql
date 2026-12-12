-- 保存したビュー（表・ボード）。絞り込み・並び・見せる項目・まとめる項目を持つ。
create table views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  object_key text not null,
  name text not null,
  type text not null check (type in ('table', 'board')),
  config jsonb not null default '{}',
  position int not null default 0,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, object_key) references object_definitions(workspace_id, key) on delete cascade
);
create index views_object_idx on views(workspace_id, object_key, position);

-- お気に入り（人ごと）。記録かビューのどちらか。
create table favorites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  record_id uuid references records(id) on delete cascade,
  view_id uuid references views(id) on delete cascade,
  position int not null default 0,
  created_at timestamptz not null default now(),
  check ((record_id is null) <> (view_id is null)),
  unique (user_id, record_id),
  unique (user_id, view_id)
);

-- どの記録にも付けられるノート
create table notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  record_id uuid not null references records(id) on delete cascade,
  title text not null default '',
  body text not null default '',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notes_record_idx on notes(record_id, updated_at desc);

-- 自動化のきっかけを広げる: 出来事・手動・定期・外からの Webhook
alter table automations add column last_scheduled_at timestamptz;
alter table automations add column inbound_token_hash text;
alter table automation_runs alter column event_id drop not null;
alter table automation_runs add column trigger_kind text not null default 'event';
alter table automation_runs add column record_id uuid references records(id) on delete set null;
update automations set trigger = trigger || '{"type": "event"}'::jsonb where trigger->>'type' is null;
