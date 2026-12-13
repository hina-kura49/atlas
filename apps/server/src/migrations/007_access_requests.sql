-- 先行利用の申し込み。運営が承認すると、1 回だけ使える登録のリンク（code）を出す。平文の code は置かずハッシュだけ。
create table access_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  company text not null,
  role text not null default '',
  use_case text not null default '',
  lang text not null check (lang in ('ja', 'en')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  code_hash text unique,
  code_expires_at timestamptz,
  used_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index access_requests_list_idx on access_requests(created_at desc);
-- 同じメールアドレスの待ちは 1 件にまとめる
create unique index access_requests_pending_email_idx on access_requests(lower(email)) where status = 'pending';
