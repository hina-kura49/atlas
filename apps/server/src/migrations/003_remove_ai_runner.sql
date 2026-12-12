-- AI ランナーをやめ、AI は MCP（各自の Claude Code など）から Bench を動かす形にした。
-- 自動化の「AI に頼む」と、AI の依頼の出来事をきっかけにした自動化を取り除く。
update automations
set actions = coalesce((select jsonb_agg(action) from jsonb_array_elements(actions) action where action->>'type' <> 'aiJob'), '[]'::jsonb)
where actions @> '[{"type":"aiJob"}]';
delete from automations where actions = '[]'::jsonb or trigger->>'event' = 'ai.completed';

alter table comments drop column ai_job_id;
drop table ai_jobs;
drop table runners;
