import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {backup} from 'node:sqlite';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {eraseLegacyAccount} from '../src/legacy-accounts.mjs';

test('la restauration d’une copie historique rejoue les effacements sans affecter un autre compte', async t => {
  const email = 'historical@example.invalid';
  const other = 'other@example.invalid';
  const session = 'session:' + 'a'.repeat(43);
  const otherSession = 'session:' + 'b'.repeat(43);
  const push = 'sub_123_a';
  const otherPush = 'sub_124_b';
  const snapshot = {
    users: [['user:' + email, '{}'], ['user:' + other, '{}'], [session, email], [otherSession, other]],
    subscriptions: [[push, '{}'], [otherPush, '{}']],
    usage: [[email], [other], [null]],
  };
  const dir = await mkdtemp(join(tmpdir(), 'cr-legacy-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const source = new DatabaseSync(':memory:');
  source.exec('CREATE TABLE usage_days (email TEXT)');
  for (const [value] of snapshot.usage) source.prepare('INSERT INTO usage_days VALUES (?)').run(value);
  const backupPath = join(dir, 'usage.sqlite');
  await backup(source, backupPath);
  source.close();
  const restore = async index => {
    const makeKV = entries => {
      const state = new Map(entries);
      return {
        async get(key) { return state.get(key) ?? null; },
        async delete(key) { state.delete(key); },
        async list({cursor}) {
          return cursor ? {keys: [{name: otherSession}], list_complete: true}
            : {keys: [{name: session}], cursor: 'next', list_complete: false};
        },
      };
    };
    const saved = new DatabaseSync(backupPath, {readOnly: true});
    const restoredPath = join(dir, 'restored-' + index + '.sqlite');
    await backup(saved, restoredPath);
    saved.close();
    const db = new DatabaseSync(restoredPath);
    const stats = {prepare(query) { return {bind(value) { return {run: async () => db.prepare(query).run({'1': value})}; }}; }};
    return {users: makeKV(snapshot.users), subscriptions: makeKV(snapshot.subscriptions), stats, db};
  };
  const entry = {email, sessionKeys: [], pushKeys: [push]};
  for (let index = 0; index < 2; index++) {
    const restored = await restore(index);
    await assert.rejects(eraseLegacyAccount(restored, {...entry, sessionKeys: [otherSession]}), /ownership mismatch/);
    assert.equal(await restored.users.get(session), email);
    await eraseLegacyAccount(restored, entry);
    await eraseLegacyAccount(restored, entry);
    assert.equal(await restored.users.get('user:' + email), null);
    assert.equal(await restored.users.get(session), null);
    assert.equal(await restored.users.get(otherSession), other);
    assert.equal(await restored.subscriptions.get(push), null);
    assert.equal(await restored.subscriptions.get(otherPush), '{}');
    assert.deepEqual(restored.db.prepare('SELECT email FROM usage_days ORDER BY rowid').all().map(row => row.email), [other, null]);
    restored.db.close();
  }
});
