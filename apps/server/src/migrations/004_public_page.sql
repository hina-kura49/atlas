-- ワークスペースごとの公開ページ（公開してよい報告と、開示の方針）
alter table workspaces add column public_enabled boolean not null default false;
alter table workspaces add column public_slug text unique check (public_slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$');
alter table workspaces add column public_title text not null default '';
alter table workspaces add column public_policy text not null default '';
