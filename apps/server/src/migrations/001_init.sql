create extension if not exists pgcrypto;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user_idx on sessions(user_id);

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table members (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index members_user_idx on members(user_id);

create table invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  token_hash text not null unique,
  role text not null check (role in ('admin', 'member', 'viewer')),
  created_by uuid not null references users(id),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table object_definitions (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  key text not null,
  label_singular text not null,
  label_plural text not null,
  prefix text not null,
  icon text not null,
  title_field text not null,
  group_field text,
  is_standard boolean not null,
  position int not null,
  primary key (workspace_id, key),
  unique (workspace_id, prefix)
);

create table field_definitions (
  workspace_id uuid not null,
  object_key text not null,
  key text not null,
  label text not null,
  type text not null,
  config jsonb not null default '{}',
  required boolean not null default false,
  is_standard boolean not null,
  position int not null,
  primary key (workspace_id, object_key, key),
  foreign key (workspace_id, object_key) references object_definitions(workspace_id, key) on delete cascade
);

create table record_counters (
  workspace_id uuid not null,
  object_key text not null,
  value int not null default 0,
  primary key (workspace_id, object_key),
  foreign key (workspace_id, object_key) references object_definitions(workspace_id, key) on delete cascade
);

create table records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  object_key text not null,
  number int not null,
  data jsonb not null default '{}',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (workspace_id, object_key, number),
  foreign key (workspace_id, object_key) references object_definitions(workspace_id, key) on delete cascade
);
create index records_list_idx on records(workspace_id, object_key, updated_at desc) where deleted_at is null;
create index records_data_idx on records using gin (data jsonb_path_ops);

create table events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  type text not null,
  object_key text,
  record_id uuid references records(id) on delete cascade,
  actor_kind text not null,
  actor_user_id uuid references users(id) on delete set null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index events_record_idx on events(record_id, created_at);
create index events_workspace_idx on events(workspace_id, created_at desc);

create table comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  record_id uuid not null references records(id) on delete cascade,
  author_kind text not null check (author_kind in ('user', 'ai', 'automation')),
  author_user_id uuid references users(id) on delete set null,
  ai_job_id uuid,
  body text not null,
  created_at timestamptz not null default now()
);
create index comments_record_idx on comments(record_id, created_at);

create table files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  record_id uuid not null references records(id) on delete cascade,
  name text not null,
  mime text not null,
  size bigint not null,
  sha256 text not null,
  storage_key text not null,
  uploaded_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index files_record_idx on files(record_id);

create table automations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  enabled boolean not null default true,
  trigger jsonb not null,
  conditions jsonb not null default '[]',
  actions jsonb not null,
  webhook_secret text not null,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index automations_workspace_idx on automations(workspace_id);

create table automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references automations(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  status text not null check (status in ('succeeded', 'failed', 'skipped')),
  detail text,
  created_at timestamptz not null default now()
);
create index automation_runs_idx on automation_runs(automation_id, created_at desc);

create table runners (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  owner_user_id uuid not null references users(id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  providers text[] not null default '{}',
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table ai_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  record_id uuid references records(id) on delete cascade,
  -- 依頼した人。その人のランナー（その人のサブスク）だけが処理する
  requested_by uuid not null references users(id) on delete cascade,
  origin text not null check (origin in ('user', 'automation', 'api')),
  provider text not null,
  prompt text not null,
  write_back jsonb not null,
  status text not null check (status in ('queued', 'running', 'succeeded', 'failed', 'canceled')),
  runner_id uuid references runners(id) on delete set null,
  used_provider text,
  result text,
  error text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
create index ai_jobs_queue_idx on ai_jobs(requested_by, created_at) where status = 'queued';
create index ai_jobs_workspace_idx on ai_jobs(workspace_id, created_at desc);

create table api_tokens (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);
