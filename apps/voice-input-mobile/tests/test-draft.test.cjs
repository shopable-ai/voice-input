'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const Module = require('node:module');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const ts = require('typescript');

// Run the production Store against a real SQLite file via the Expo adapter contract.
let sqliteFile;
function loadStore() {
  const load = Module._load;
  const compileTs = Module._extensions['.ts'];
  Module._load = function (request, ...args) {
    if (request === 'expo-crypto') return { randomUUID };
    if (request === 'expo-sqlite') return { openDatabaseSync() {
      const db = new DatabaseSync(sqliteFile);
      return {
        execSync: sql => db.exec(sql),
        getFirstSync: (sql, ...params) => db.prepare(sql).get(...params) ?? null,
        getAllSync: (sql, ...params) => db.prepare(sql).all(...params),
        runSync: (sql, ...params) => db.prepare(sql).run(...params),
        withTransactionSync(work) {
          db.exec('BEGIN');
          try { work(); db.exec('COMMIT'); }
          catch (error) { db.exec('ROLLBACK'); throw error; }
        },
        closeSync: () => db.close(),
      };
    } };
    return load.call(this, request, ...args);
  };
  Module._extensions['.ts'] = (mod, filename) => {
    const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    mod._compile(outputText, filename);
  };
  try {
    return { ...require('../src/storage.ts'), ...require('../src/core.ts') };
  } finally {
    Module._load = load;
    if (compileTs) Module._extensions['.ts'] = compileTs;
    else delete Module._extensions['.ts'];
  }
}

const { Store, LocalDraftJournal, hash } = loadStore();
const daily = 'local-draft';
const scratch = 'local-test-draft';
const conflict = /draft-switch-conflict/;

function fixture(t, seed) {
  const folder = mkdtempSync(join(tmpdir(), 'vi-test-draft-'));
  sqliteFile = join(folder, 'voice.sqlite');
  let store;
  t.after(() => {
    store?.close();
    rmSync(folder, { recursive: true, force: true });
  });
  if (seed) {
    const db = new DatabaseSync(sqliteFile);
    try { seed(db); } finally { db.close(); }
  }
  return function reopen() {
    store?.close();
    store = undefined;
    store = new Store();
    return store;
  };
}

test('existing daily draft and paired computer settings survive independent edits and restarts in both drafts', t => {
  const pairing = {
    receiverProfiles: { [hash('fixture-computer')]: { alias: '测试电脑', mode: 'focused' } },
    receiverAutoSendEpoch: 'fixture-epoch',
    localInputPairingEpoch: 'fixture-epoch',
    voiceSound: false,
  };
  let original;
  const reopen = fixture(t, db => {
    // A single-draft installation has no saved selection yet.
    const journal = new LocalDraftJournal(db, hash);
    const row = journal.createDocument(daily);
    original = journal.edit(daily, row.generation, row.revision, '原稿 📌\n\n保留尾空格  \n');
    db.exec('CREATE TABLE vi_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    db.prepare('INSERT INTO vi_settings VALUES (?, ?)').run('ui', JSON.stringify(pairing));
  });
  let store = reopen();
  assert.deepEqual(store.document(), original);
  const settings = store.settings();
  for (const [name, value] of Object.entries(pairing)) assert.deepEqual(settings[name], value);

  const empty = store.switchDraft(original);
  assert.equal(empty.id, scratch);
  assert.equal(empty.body, '');
  assert.deepEqual(store.document(), empty);
  assert.deepEqual(store.settings(), settings);
  assert.throws(() => store.edit(original, '迟到的编辑'), conflict);
  assert.throws(() => store.clear(original), conflict);
  const sample = '独立测试稿 🌤️\n\n第二行  \n';
  const edited = store.edit(empty, sample);
  assert.equal(edited.body, sample);
  assert.deepEqual(store.journal.document(daily), original);

  store = reopen();
  assert.equal(store.docId, scratch);
  assert.deepEqual(store.document(), edited);
  assert.deepEqual(store.settings(), settings);
  assert.deepEqual(store.switchDraft(edited), original);
  assert.deepEqual(store.document(), original);
  const revised = store.edit(original, original.body + '继续编辑');
  assert.equal(revised.body, original.body + '继续编辑');
  store = reopen();
  assert.equal(store.docId, daily);
  assert.deepEqual(store.document(), revised);
  assert.deepEqual(store.settings(), settings);
  assert.deepEqual(store.switchDraft(revised), edited);
  assert.deepEqual(store.switchDraft(edited), revised);
});

test('stale revision, generation, text or document ID cannot change the persisted selection', t => {
  const reopen = fixture(t);
  const store = reopen();
  const beforeClear = store.document();
  const initial = store.clear(beforeClear);
  const current = store.edit(initial, '当前版本');
  // Change one field at a time so a body comparison alone cannot satisfy the version checks.
  for (const stale of [
    { ...current, revision: initial.revision },
    { ...current, generation: beforeClear.generation },
    { ...current, body: initial.body },
    { ...current, id: scratch },
  ]) {
    assert.throws(() => store.switchDraft(stale), conflict);
    assert.deepEqual(store.document(), current);
  }
  assert.deepEqual(reopen().document(), current);
});

test('a stale Store cannot overwrite another connection’s saved draft selection', t => {
  const reopen = fixture(t);
  const store = reopen();
  const original = store.document();
  const stale = new Store();
  try {
    const other = store.switchDraft(original);
    assert.throws(() => stale.switchDraft(original), conflict);
    assert.deepEqual(reopen().document(), other);
  } finally { stale.close(); }
});

test('pending operation survives rejected switching and restart, then resolution permits switching', t => {
  const reopen = fixture(t);
  const store = reopen();
  const original = store.edit(store.document(), '不能丢失');
  const op = store.journal.reserve(daily, 'pending', hash('pending'));
  const pending = store.document();
  assert.throws(() => store.switchDraft(pending), conflict);
  assert.deepEqual(store.document(), pending);
  const restarted = reopen();
  assert.deepEqual(restarted.document(), pending);
  assert.deepEqual(restarted.pending().map(row => ({ ...row })), [op]);
  restarted.discardHead(op.id);
  const resolved = restarted.document();
  assert.equal(resolved.body, original.body);
  assert.equal(restarted.switchDraft(resolved).id, scratch);
});

test('a pending Android recording on the test draft blocks switching back even outside blockingPending', t => {
  const reopen = fixture(t);
  const store = reopen();
  const original = store.edit(store.document(), '日用稿');
  const other = store.switchDraft(original);
  const op = store.androidRecordings.reserve(other, 'capture', 'fixture-route', 'attempt');
  const pending = store.document();
  assert.deepEqual(store.blockingPending(), []);
  assert.throws(() => store.switchDraft(pending), conflict);
  assert.deepEqual(store.document(), pending);
  const restarted = reopen();
  assert.deepEqual(restarted.document(), pending);
  assert.deepEqual(restarted.pending().map(row => ({ ...row })), [op]);
  assert.deepEqual(restarted.journal.document(daily), original);
});
