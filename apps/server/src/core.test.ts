import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderTemplate } from '@bench/shared';

process.env.DATABASE_URL ??= 'postgres://unused@localhost:1/unused';
process.env.APP_URL ??= 'http://localhost:4173';
const { matchesConditions } = await import('./automation/engine.js');
const { isBlockedAddress, assertSendableUrl } = await import('./safeFetch.js');

test('conditions: eq / changedTo / isEmpty', () => {
  const data = { severity: 'critical', surface: ['debug', 'boot'], owner: null };
  assert.equal(matchesConditions([{ field: 'severity', op: 'eq', value: 'critical' }], data, {}), true);
  assert.equal(matchesConditions([{ field: 'surface', op: 'eq', value: 'boot' }], data, {}), true);
  assert.equal(matchesConditions([{ field: 'owner', op: 'isEmpty' }], data, {}), true);
  assert.equal(matchesConditions([{ field: 'severity', op: 'changedTo', value: 'critical' }], data, { changed: ['status'], after: {} }), false);
  assert.equal(matchesConditions([{ field: 'severity', op: 'changedTo', value: 'critical' }], data, { changed: ['severity'], after: { severity: 'critical' } }), true);
});

test('webhook destinations: internal addresses are blocked', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '100.64.0.1']) {
    assert.equal(isBlockedAddress(address), true, address);
  }
  assert.equal(isBlockedAddress('93.184.215.14'), false);
  assert.throws(() => assertSendableUrl('http://[::1]/x'));
  assert.throws(() => assertSendableUrl('https://user:pass@example.com/'));
  assert.throws(() => assertSendableUrl('file:///etc/passwd'));
});

test('templates do not evaluate expressions', () => {
  const record = { id: 'r1', identifier: 'FND-1', objectLabel: '所見', data: { title: 'UART' } };
  assert.equal(renderTemplate('{{record.identifier}} {{record.title}}', { record }), 'FND-1 UART');
  assert.equal(renderTemplate('{{constructor.constructor}}', { record }), '');
});
