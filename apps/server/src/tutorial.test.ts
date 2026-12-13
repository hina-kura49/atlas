import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STANDARD_OBJECTS, TOUR_STEPS, tourProgress, withoutSample, type SampleIds } from '@bench/shared';

process.env.DATABASE_URL ??= 'postgres://unused@localhost:1/unused';
process.env.APP_URL ??= 'http://localhost:4173';
const { sampleContent } = await import('./sample.js');

const optionsOf = (objectKey: string, fieldKey: string) =>
  (STANDARD_OBJECTS.find((object) => object.key === objectKey)?.fields.find((field) => field.key === fieldKey)?.config.options ?? []).map((option) => option.value);

test('tutorial: steps advance only when the action was really done', () => {
  const none = { openedProject: false, severitySet: false, ownFindings: 0, taskMoved: false };
  assert.deepEqual(TOUR_STEPS, ['openProject', 'setSeverity', 'addFinding', 'moveTask']);
  assert.equal(tourProgress(none).current, 'openProject');
  assert.equal(tourProgress(none).doneCount, 0);
  assert.equal(tourProgress({ ...none, openedProject: true }).current, 'setSeverity');
  assert.equal(tourProgress({ ...none, openedProject: true, severitySet: true }).current, 'addFinding');
  assert.equal(tourProgress({ ...none, openedProject: true, severitySet: true, ownFindings: 1 }).current, 'moveTask');
  const all = tourProgress({ openedProject: true, severitySet: true, ownFindings: 2, taskMoved: true });
  assert.equal(all.current, 'finished');
  assert.equal(all.doneCount, 4);
  // 順番を飛ばして済ませたものも数え、残った最初の手を案内する
  const skipped = tourProgress({ ...none, taskMoved: true });
  assert.equal(skipped.current, 'openProject');
  assert.equal(skipped.doneCount, 1);
});

test('tutorial: sample records are left out of the getting-started counts', () => {
  const sample: SampleIds = { project: 'p', target: 'd', finding: 'f', tasks: ['t1', 't2'] };
  const records = [{ id: 'p' }, { id: 'mine' }, { id: 't1' }, { id: 'f' }];
  assert.deepEqual(withoutSample(records, sample).map((record) => record.id), ['mine']);
  assert.deepEqual(withoutSample(records, null).map((record) => record.id), ['p', 'mine', 't1', 'f']);
});

test('sample content: both languages, marked as a sample, valid options', () => {
  for (const lang of ['ja', 'en'] as const) {
    const content = sampleContent(lang);
    for (const text of [content.project.name, content.target.name, content.finding.title, ...content.tasks.map((task) => task.title)]) {
      assert.match(text, lang === 'ja' ? /見本/ : /sample/i, text);
    }
    assert.ok(optionsOf('project', 'status').includes(content.project.status));
    assert.ok(optionsOf('target', 'kind').includes(content.target.kind));
    assert.ok(optionsOf('finding', 'status').includes(content.finding.status));
    for (const task of content.tasks) assert.ok(optionsOf('task', 'status').includes(task.status));
    // 深刻度は、チュートリアルで本人が付けるので空にしておく
    assert.equal('severity' in content.finding, false);
    // 動かしてもらう作業は「未着手」から始める
    assert.equal(content.tasks[0]!.status, 'todo');
    assert.doesNotMatch(JSON.stringify(content), /エレコム|ELECOM|IPA/i);
  }
  assert.notEqual(sampleContent('ja').project.name, sampleContent('en').project.name);
});
