-- 画面の言語。null のときはブラウザの言語に合わせる
alter table users add column locale text check (locale in ('ja', 'en'));
