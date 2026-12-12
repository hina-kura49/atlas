-- 作業を対象機器にもつなげるようにする（既にあるワークスペースにも足す）
insert into field_definitions (workspace_id, object_key, key, label, type, config, required, is_standard, position)
select o.workspace_id, 'task', 'target', '対象機器', 'relation', '{"relationObject": "target"}', false, true, 6
from object_definitions o
where o.key = 'task'
  and not exists (select 1 from field_definitions f where f.workspace_id = o.workspace_id and f.object_key = 'task' and f.key = 'target');
