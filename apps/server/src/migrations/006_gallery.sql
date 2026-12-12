-- 公開の一覧（世界中の人と自動化を分け合う）。ワークスペースの外に置く。
create table gallery_automations (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  lang text not null check (lang in ('ja', 'en')),
  input jsonb not null,
  needs_setup boolean not null default false,
  author_id uuid not null references users(id) on delete cascade,
  -- 同じ自動化を載せ直したら、新しく作らずに上書きする
  source_automation_id uuid unique references automations(id) on delete set null,
  status text not null default 'published' check (status in ('published', 'hidden')),
  install_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index gallery_automations_list_idx on gallery_automations(status, install_count desc, created_at desc);
create index gallery_automations_author_idx on gallery_automations(author_id, created_at desc);

-- 入れた数は、ワークスペースごとに 1 回だけ数える
create table gallery_installs (
  gallery_id uuid not null references gallery_automations(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (gallery_id, workspace_id)
);

-- 通報は 1 人 1 回。一定の数がたまると一覧から隠す
create table gallery_reports (
  gallery_id uuid not null references gallery_automations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  primary key (gallery_id, user_id)
);
