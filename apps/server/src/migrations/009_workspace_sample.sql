-- 最初のチュートリアルで作る見本の案件。作った記録の id を置き、あとでまとめて消せるようにする。
-- { "project": uuid, "target": uuid, "finding": uuid, "tasks": [uuid, ...] }。無いときは null。
alter table workspaces add column sample jsonb;
