-- 本人のアイコンと、ワークスペースのアイコン・色。
-- 画像は画面で 128px に縮めた PNG・JPEG・WebP の data URL を、そのまま置く（小さいので別の置き場は使わない）。
alter table users add column avatar text;
alter table workspaces add column icon text;
alter table workspaces add column color text;
