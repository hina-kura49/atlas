-- ゴミ箱: 消した記録は deleted_at を入れて残し、30 日たったら完全に消す。期限切れを探すための索引
create index if not exists records_deleted_idx on records(deleted_at) where deleted_at is not null;
