-- MCP の鍵。Claude Code などから、その人の権限でそのワークスペースだけを操作する。平文は置かずハッシュだけ。
create table mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);
create index mcp_tokens_user_idx on mcp_tokens(workspace_id, user_id);
