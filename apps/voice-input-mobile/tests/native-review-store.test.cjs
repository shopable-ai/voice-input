'use strict';

const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { LocalDraftJournal } = require('../../../packages/voice-input-core/localDraftJournal');
const { renderAppend } = require('../../../packages/voice-input-core/gesture');
const { normalizeProfile, profileBinding, refine } = require('../src/refinement/engine');
const { NativeReviewStore } = require('../src/refinement/nativeReviewStore');

const docId = 'doc';
const otherId = 'other-doc';
const sha = text => createHash('sha256').update(text).digest('hex');
const typo = 'Kubernets';
const corrected = 'Kubernetes';
const profile = normalizeProfile({
  id: 'native-review-test', version: 'v1', preset: 'custom', s2: false, s3: true, s4: true,
});
const service = {
  location: 'local', endpoint: 'https://fixture.invalid/refine',
  modelId: 'inline', contractId: 'inline-v1', auth: 'native',
};
const grant = {
  ...service, purpose: 'text-refinement-trial', approved: true,
  profileId: profile.id, profileVersion: profile.version, profileBinding: profileBinding(profile),
};

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'vi-native-review-'));
  const file = join(directory, 'draft.sqlite');
  let db;
  let journal;
  let store;
  t.after(() => {
    db?.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function open() {
    db = new DatabaseSync(file);
    journal = new LocalDraftJournal(db, sha, { render: renderAppend });
  }

  function append(id, format, rawText, { documentId = docId, finalRevision = 1 } = {}) {
    const identityHash = sha(id);
    const op = journal.reserve(documentId, id, identityHash);
    const result = journal.append({
      operationId: id, documentId, documentGeneration: op.generation, identityHash,
      formatIntent: format, text: rawText, finalRevision,
    });
    assert.equal(result.status, 'committed');
    return result.operation;
  }

  function row(id, documentId = docId) {
    const result = store.list(documentId).find(item => item.id === id);
    assert.ok(result, 'missing review row for ' + id);
    return result;
  }

  function originals() {
    return {
      operations: db.prepare('SELECT * FROM vi_operation ORDER BY id').all(),
      snapshots: db.prepare('SELECT * FROM vi_voice_snapshot ORDER BY operation_id').all(),
    };
  }

  open();
  journal.createDocument(docId);
  journal.createDocument(otherId);
  return {
    get db() { return db; },
    get journal() { return journal; },
    get store() { return store; },
    choose(documentId, id, choice, review) {
      return store.choose(documentId, id, choice, review, journal.document(documentId).revision);
    },
    start() { store = new NativeReviewStore(journal, renderAppend); },
    reopen() {
      db.close();
      db = null;
      open();
      store = new NativeReviewStore(journal, renderAppend);
    },
    append, row, originals,
  };
}

function reviewInput(row, { documentId = docId, identity = {}, rawText = row.rawText } = {}) {
  return {
    rawText,
    identity: {
      segmentId: row.id, attemptId: randomUUID(), documentId, targetId: null,
      documentVersion: row.documentVersion, documentGeneration: row.documentGeneration,
      sequence: row.sequence, profileVersion: profile.version, formatIntent: row.format,
      locale: 'mixed', sceneId: '', projectId: '', ...identity,
    },
  };
}

async function inlineReview(row, options = {}) {
  const { from = typo, to = corrected, sameText = false } = options;
  const input = reviewInput(row, options);
  const start = input.rawText.indexOf(from);
  if (!sameText) assert.ok(start >= 0, 'missing fixture edit in ' + row.id);
  const review = await refine(input, profile, {
    service, grant,
    provider: async request => ({
      schema: request.schema,
      identity: request.identity,
      edits: sameText ? [] : [{
        start, end: start + from.length, from, to, kind: 'recognition',
        reason: 'synthetic model explanation',
      }],
      uncertain: [],
    }),
  });
  assert.equal(review.status, 'suggestion-ready', review.error);
  assert.equal(review.modelCalls, 1);
  assert.equal(review.suggestionText, sameText ? input.rawText :
    input.rawText.slice(0, start) + to + input.rawText.slice(start + from.length));
  return review;
}

test('lists committed raw snapshots and adopts out of order across duplicate UTF-16 text, formats, and later appends', async t => {
  const f = fixture(t);
  const raw = '😀 不要修改 API v2 或 `git status`；' + typo + '。';
  const markdownRaw = raw.replaceAll('`', '\\`');
  const heading = '😀 项目纪要';
  const tail = '🧪 Postgres';
  f.append('heading', 'h2', heading);
  const first = f.append('first', 'list', raw, { finalRevision: 7 });
  const second = f.append('second', 'list', raw, { finalRevision: 3 });
  f.append('tail', 'bold', tail);
  const originals = f.originals();
  f.start();

  assert.deepEqual(f.store.list(otherId), []);
  assert.deepEqual(f.store.list(docId).map(row => row.id), ['heading', 'first', 'second', 'tail']);
  assert.deepEqual(f.row('first'), {
    id: 'first', sequence: first.seq, rawText: raw, format: 'list', finalRevision: 7,
    documentVersion: first.applied_revision - 1, documentGeneration: first.generation,
    currentRevision: f.journal.document(docId).revision,
    review: null, choice: null, canAdopt: false,
    range: {start:first.range_start,end:first.range_end},
  });
  assert.equal(f.row('second').documentVersion, second.applied_revision - 1);

  const before = f.journal.document(docId);
  const later = await inlineReview(f.row('second'));
  const earlier = await inlineReview(f.row('first'), { to: 'Kube' });
  assert.equal(f.store.attach(docId, 'second', later), undefined);
  assert.equal(f.store.attach(docId, 'first', earlier), undefined);
  assert.deepEqual(f.journal.document(docId), before);
  assert.deepEqual(f.originals(), originals);
  const saved = f.row('second');
  assert.equal(saved.canAdopt, true);
  assert.deepEqual(saved.review.identity, later.identity);
  assert.deepEqual(saved.review.aiChanges.map(({ start, end, from, to }) => ({ start, end, from, to })), [
    { start: raw.indexOf(typo), end: raw.indexOf(typo) + typo.length, from: typo, to: corrected },
  ]);
  assert.equal(saved.review.suggestionText, raw.replace(typo, corrected));
  assert.equal(later.aiChanges[0].reason, 'synthetic model explanation');
  const { review_json: persisted } = f.db.prepare(
    'SELECT review_json FROM vi_native_review WHERE operation_id = ?',
  ).get('second');
  assert.equal(persisted.includes(later.aiChanges[0].reason), false);
  assert.equal(persisted.includes(service.endpoint), false);
  assert.equal(f.choose(docId, 'second', 'suggestion', saved.review), undefined);
  const prefix = '## ' + heading + '\n- ';
  const adoptedSecond = '\n- ' + markdownRaw.replace(typo, corrected) + '\n';
  assert.equal(f.journal.document(docId).body, prefix + markdownRaw + adoptedSecond + '**' + tail + '**');
  assert.equal(f.journal.document(docId).revision, before.revision + 1);
  assert.equal(f.row('second').choice, 'suggestion');
  assert.equal(f.row('second').canAdopt, false);
  assert.equal(f.row('first').canAdopt, true);
  assert.throws(() => f.store.choose(docId, 'first', 'suggestion', f.row('first').review, before.revision),
    /native-review-stale/);
  assert.equal(f.journal.document(docId).body, prefix + markdownRaw + adoptedSecond + '**' + tail + '**');

  assert.equal(f.choose(docId, 'first', 'suggestion', f.row('first').review), undefined);
  const adoptedLists = prefix + markdownRaw.replace(typo, 'Kube') + adoptedSecond;
  assert.equal(f.journal.document(docId).body, adoptedLists + '**' + tail + '**');
  assert.equal(f.journal.document(docId).revision, before.revision + 2);
  assert.deepEqual(f.originals(), originals);

  f.append('new', 'quote', '📝 ' + typo);
  const afterAppend = f.originals();
  const tailReview = await inlineReview(f.row('tail'), { from: 'Postgres', to: 'PostgreSQL' });
  f.store.attach(docId, 'tail', tailReview);
  f.store.attach(docId, 'new', await inlineReview(f.row('new')));
  f.choose(docId, 'new', 'suggestion', f.row('new').review);
  f.choose(docId, 'tail', 'suggestion', f.row('tail').review);
  const expected = adoptedLists + '**🧪 PostgreSQL**\n> 📝 ' + corrected + '\n';
  const rows = f.store.list(docId);
  for (const [id, text] of [['first','Kube'],['second',corrected],['tail','PostgreSQL'],['new',corrected]]) {
    const {range} = f.row(id);
    assert.ok(expected.slice(range.start, range.end).includes(text));
  }
  f.reopen();
  assert.equal(f.journal.document(docId).body, expected);
  assert.deepEqual(f.store.list(docId), rows);
  assert.deepEqual(f.originals(), afterAppend);
});

test('retries an unselected review and chooses only the latest full persisted review, including across reopen', async t => {
  const f = fixture(t);
  f.start();
  f.append('retry', 'todo', typo);
  const before = f.journal.document(docId);
  const originals = f.originals();
  const first = await inlineReview(f.row('retry'));
  assert.throws(() => f.store.attach(docId, 'retry', structuredClone(first)));
  assert.equal(f.row('retry').review, null);
  f.store.attach(docId, 'retry', first);
  const stale = structuredClone(f.row('retry').review);
  const latest = await inlineReview(f.row('retry'));
  assert.notEqual(latest.identity.attemptId, stale.identity.attemptId);
  assert.equal(latest.suggestionText, stale.suggestionText);
  assert.equal(f.store.attach(docId, 'retry', latest), undefined);
  const saved = structuredClone(f.row('retry').review);
  assert.equal(saved.identity.attemptId, latest.identity.attemptId);
  f.reopen();
  assert.deepEqual(f.row('retry').review, saved);

  const changed = structuredClone(saved);
  changed.aiChanges[0].to = 'different';
  assert.throws(() => f.choose(docId, 'retry', 'suggestion', stale));
  assert.throws(() => f.choose(docId, 'retry', 'suggestion', changed));
  assert.throws(() => f.choose(docId, 'retry', 'raw', null));
  assert.throws(() => f.choose(docId, 'retry', 'raw', stale));
  assert.deepEqual(f.journal.document(docId), before);
  assert.deepEqual(f.row('retry').review, saved);
  assert.equal(f.row('retry').choice, null);

  assert.equal(f.choose(docId, 'retry', 'suggestion', saved), undefined);
  const adopted = f.journal.document(docId);
  assert.equal(adopted.body, '- [ ] ' + corrected + '\n');
  const chosen = f.row('retry');
  assert.throws(() => f.choose(docId, 'retry', 'suggestion', chosen.review));
  assert.throws(() => f.choose(docId, 'retry', 'raw', chosen.review));
  const fresh = await inlineReview(chosen);
  assert.throws(() => f.store.attach(docId, 'retry', fresh));
  assert.deepEqual(f.row('retry'), chosen);
  assert.deepEqual(f.journal.document(docId), adopted);
  assert.deepEqual(f.originals(), originals);
});

test('rolls back the document CAS when SQLite aborts the review choice update and allows a retry', async t => {
  const f = fixture(t);
  f.start();
  const id = 'rollback';
  f.append(id, 'list', typo);
  f.store.attach(docId, id, await inlineReview(f.row(id)));
  const row = f.row(id);
  const before = f.journal.document(docId);
  const originals = f.originals();
  assert.equal(row.canAdopt, true);

  // Only inject the failure after the new revision and body are visible inside SQLite.
  f.db.exec([
    'CREATE TEMP TRIGGER fail_review_choice BEFORE UPDATE ON vi_native_review',
    "WHEN NEW.choice = 'suggestion' AND EXISTS (",
    "  SELECT 1 FROM vi_document WHERE id = 'doc' AND revision = " + (before.revision + 1),
    "    AND body = '- Kubernetes' || char(10)",
    ')',
    "BEGIN SELECT RAISE(ABORT, 'injected choice update failure'); END;",
  ].join(' '));

  assert.throws(() => f.choose(docId, id, 'suggestion', row.review));
  assert.deepEqual(f.journal.document(docId), before);
  assert.deepEqual(f.row(id), row);
  assert.deepEqual(f.originals(), originals);

  f.db.exec('DROP TRIGGER fail_review_choice');
  f.reopen();
  assert.deepEqual(f.row(id), row);
  assert.deepEqual(f.journal.document(docId), before);
  assert.equal(f.choose(docId, id, 'suggestion', row.review), undefined);
  assert.equal(f.journal.document(docId).body, '- ' + corrected + '\n');
  assert.equal(f.journal.document(docId).revision, before.revision + 1);
  assert.equal(f.row(id).choice, 'suggestion');
  assert.deepEqual(f.originals(), originals);
});

test('keeps raw with or without a review and displays no-op results without enabling adoption', async t => {
  const f = fixture(t);
  f.start();
  f.append('raw-only', 'plain', typo);
  f.append('same-text', 'quote', typo);
  f.append('model-kept', 'list', typo);
  f.append('declined', 'list', typo);
  const before = f.journal.document(docId);
  const originals = f.originals();

  assert.equal(f.choose(docId, 'raw-only', 'raw', null), undefined);
  assert.equal(f.row('raw-only').choice, 'raw');
  assert.equal(f.row('raw-only').review, null);
  assert.throws(() => f.choose(docId, 'raw-only', 'raw', null));
  const late = await inlineReview(f.row('raw-only'));
  assert.throws(() => f.store.attach(docId, 'raw-only', late));

  const sameText = await inlineReview(f.row('same-text'), { sameText: true });
  assert.equal(f.store.attach(docId, 'same-text', sameText), undefined);
  const modelKept = await refine(reviewInput(f.row('model-kept')), profile, { decide: async () => 0 });
  assert.equal(modelKept.status, 'model-kept');
  assert.equal(modelKept.modelCalls, 1);
  assert.equal(f.store.attach(docId, 'model-kept', modelKept), undefined);
  f.store.attach(docId, 'declined', await inlineReview(f.row('declined')));

  f.reopen();
  const sameRow = f.row('same-text');
  assert.equal(sameRow.review.suggestionText, sameRow.rawText);
  const keptRow = f.row('model-kept');
  assert.equal(keptRow.review.status, 'model-kept');
  for (const row of [sameRow, keptRow]) {
    assert.equal(row.choice, null);
    assert.equal(row.canAdopt, false);
    assert.throws(() => f.choose(docId, row.id, 'suggestion', row.review));
    assert.equal(f.choose(docId, row.id, 'raw', structuredClone(row.review)), undefined);
  }
  assert.equal(f.row('declined').canAdopt, true);
  assert.equal(f.choose(docId, 'declined', 'raw', f.row('declined').review), undefined);
  f.reopen();
  assert.deepEqual(f.store.list(docId).map(row => row.choice), ['raw', 'raw', 'raw', 'raw']);
  assert.deepEqual(f.journal.document(docId), before);
  assert.deepEqual(f.originals(), originals);
});

test('rejects engine-issued reviews with stale document, raw text, or version bindings', async t => {
  const f = fixture(t);
  f.start();
  f.append('bound', 'list', typo);
  f.append('other', 'list', typo, { documentId: otherId });
  const row = f.row('bound');
  const valid = await inlineReview(row);
  f.store.attach(docId, row.id, valid);
  const saved = f.row(row.id);
  const before = f.journal.document(docId);
  const otherBefore = f.journal.document(otherId);
  const originals = f.originals();

  for (const options of [
    { documentId: otherId },
    { rawText: '不同原文 ' + typo },
    { identity: { documentVersion: row.documentVersion + 1 } },
  ]) {
    const mismatched = await inlineReview(row, options);
    assert.throws(() => f.store.attach(docId, row.id, mismatched));
    assert.throws(() => f.choose(docId, row.id, 'suggestion', mismatched));
  }
  assert.throws(() => f.store.attach(otherId, row.id, valid));
  assert.throws(() => f.choose(otherId, row.id, 'suggestion', saved.review));
  assert.throws(() => f.store.attach(docId, 'other', valid));
  assert.deepEqual(f.row(row.id), saved);
  assert.equal(f.row('other', otherId).review, null);
  assert.deepEqual(f.journal.document(docId), before);
  assert.deepEqual(f.journal.document(otherId), otherBefore);
  assert.deepEqual(f.originals(), originals);
});

test('blocks adoption during a pending APPEND but allows attaching and keeping raw', async t => {
  const f = fixture(t);
  f.start();
  f.append('adopt', 'list', typo);
  f.append('keep', 'list', typo);
  f.store.attach(docId, 'adopt', await inlineReview(f.row('adopt')));
  const stale = f.row('adopt');
  assert.equal(stale.canAdopt, true);

  f.journal.reserve(docId, 'in-flight', sha('in-flight'));
  const pending = f.journal.document(docId);
  const originals = f.originals();
  assert.notEqual(pending.next_seq, pending.resolved_seq + 1);
  assert.equal(f.row('adopt').canAdopt, false);
  assert.throws(() => f.choose(docId, 'adopt', 'suggestion', stale.review));
  assert.deepEqual(f.row('adopt'), { ...stale, canAdopt: false });
  assert.deepEqual(f.journal.document(docId), pending);
  assert.deepEqual(f.originals(), originals);

  assert.equal(f.store.attach(docId, 'keep', await inlineReview(f.row('keep'))), undefined);
  const keep = f.row('keep');
  assert.equal(keep.review.suggestionText, corrected);
  assert.equal(keep.canAdopt, false);
  assert.equal(f.choose(docId, 'keep', 'raw', keep.review), undefined);
  assert.equal(f.row('keep').choice, 'raw');
  assert.deepEqual(f.journal.document(docId), pending);
  assert.deepEqual(f.originals(), originals);

  f.append('in-flight', 'quote', '正在录音');
  const resolved = f.journal.document(docId);
  const committed = f.originals();
  assert.equal(resolved.next_seq, resolved.resolved_seq + 1);
  assert.equal(f.row('adopt').canAdopt, true);
  assert.equal(f.choose(docId, 'adopt', 'suggestion', stale.review), undefined);
  assert.equal(f.row('adopt').choice, 'suggestion');
  assert.equal(f.journal.document(docId).body, '- ' + corrected + '\n- ' + typo + '\n> 正在录音\n');
  assert.equal(f.journal.document(docId).revision, resolved.revision + 1);
  assert.deepEqual(f.originals(), committed);
});

for (const editType of ['no-op', 'manual']) {
  test(editType + ' draft edit invalidates older adoption while a new APPEND remains reviewable', async t => {
    const f = fixture(t);
    f.start();
    f.append('older', 'list', typo);
    const before = f.journal.document(docId);
    const issued = await inlineReview(f.row('older'));
    f.store.attach(docId, 'older', issued);
    const saved = f.row('older').review;
    const editedBody = editType === 'manual' ? '😀 手工前缀\n' + before.body : before.body;
    const edited = f.journal.edit(docId, before.generation, before.revision, editedBody);
    assert.equal(edited.revision, before.revision + 1);

    f.reopen();
    assert.equal(f.row('older').canAdopt, false);
    assert.equal(f.row('older').range, null);
    assert.equal(f.row('older').rawText, typo);
    assert.throws(() => f.choose(docId, 'older', 'suggestion', saved));
    assert.deepEqual(f.journal.document(docId), edited);
    f.append('newer', 'quote', typo);
    const originals = f.originals();
    assert.equal(f.row('newer').documentVersion, edited.revision);
    assert.equal(f.row('newer').range.start, editedBody.length);
    f.store.attach(docId, 'newer', await inlineReview(f.row('newer')));
    assert.equal(f.row('newer').canAdopt, true);
    assert.equal(f.row('older').canAdopt, false);
    f.choose(docId, 'newer', 'suggestion', f.row('newer').review);
    assert.equal(f.journal.document(docId).body, editedBody + '> ' + corrected + '\n');
    assert.equal(f.journal.document(docId).revision, edited.revision + 2);
    assert.throws(() => f.choose(docId, 'older', 'suggestion', saved));
    assert.equal(f.row('older').choice, null);
    assert.deepEqual(f.originals(), originals);
  });
}

test('a legacy APPEND without a voice snapshot breaks adoption continuity and leaves a safe new anchor', async t => {
  const f = fixture(t);
  f.start();
  f.append('patched', 'list', typo);
  f.append('older', 'list', typo);
  f.store.attach(docId, 'patched', await inlineReview(f.row('patched')));
  f.choose(docId, 'patched', 'suggestion', f.row('patched').review);
  f.store.attach(docId, 'older', await inlineReview(f.row('older')));
  const older = f.row('older');
  assert.equal(older.canAdopt, true);
  const beforeLegacy = f.journal.document(docId);

  const legacy = new LocalDraftJournal(f.db, sha);
  const legacyText = '😀 旧日志纯文本';
  const op = legacy.reserve(docId, 'legacy', sha('legacy'));
  const result = legacy.append({
    operationId: op.id, documentId: docId, documentGeneration: op.generation,
    identityHash: op.identity_hash, formatIntent: 'plain', text: legacyText, finalRevision: 1,
  });
  assert.equal(result.status, 'committed');
  assert.equal(result.operation.applied_revision, beforeLegacy.revision + 1);
  assert.equal(f.db.prepare('SELECT operation_id FROM vi_voice_snapshot WHERE operation_id = ?').get(op.id), undefined);
  const legacyBody = '- ' + corrected + '\n- ' + typo + '\n\n\n' + legacyText;
  assert.equal(f.journal.document(docId).body, legacyBody);

  f.append('after-gap', 'quote', typo);
  const beforeChoice = f.journal.document(docId);
  const originals = f.originals();
  f.reopen();
  assert.deepEqual(f.store.list(docId).map(row => row.id), ['patched', 'older', 'after-gap']);
  assert.equal(f.row('patched').choice, 'suggestion');
  assert.equal(f.row('older').canAdopt, false);
  assert.throws(() => f.choose(docId, 'older', 'suggestion', older.review));
  assert.deepEqual(f.journal.document(docId), beforeChoice);

  const fresh = f.row('after-gap');
  assert.equal(fresh.documentVersion, result.operation.applied_revision);
  f.store.attach(docId, fresh.id, await inlineReview(fresh));
  assert.equal(f.row(fresh.id).canAdopt, true);
  assert.equal(f.choose(docId, fresh.id, 'suggestion', f.row(fresh.id).review), undefined);
  assert.equal(f.journal.document(docId).body, legacyBody + '\n> ' + corrected + '\n');
  assert.equal(f.journal.document(docId).revision, beforeChoice.revision + 1);
  assert.deepEqual(f.originals(), originals);
});

test('clear physically purges reviews and choices for the prior generation and allows fresh reviews', async t => {
  const f = fixture(t);
  const tables = () => f.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(row => row.name);
  const journalTables = tables();
  f.start();
  const supplemental = tables().filter(name => !journalTables.includes(name) && !name.startsWith('sqlite_'));
  const count = name => f.db.prepare('SELECT count(*) AS n FROM "' + name.replaceAll('"', '""') + '"').get().n;

  f.append('unrelated', 'list', typo, { documentId: otherId });
  f.store.attach(otherId, 'unrelated', await inlineReview(f.row('unrelated', otherId), { documentId: otherId }));
  const otherRows = f.store.list(otherId);
  f.append('old-chosen', 'list', typo);
  f.append('old-pending-review', 'list', typo);
  const countsBeforeReview = new Map(supplemental.map(name => [name, count(name)]));
  const old = f.row('old-pending-review');
  const late = await inlineReview(old);
  f.store.attach(docId, old.id, late);
  f.store.attach(docId, 'old-chosen', await inlineReview(f.row('old-chosen')));
  const reviewTables = supplemental.filter(name => count(name) > countsBeforeReview.get(name));
  assert.ok(reviewTables.length > 0, 'reviews should be stored separately from the journal tables');
  f.choose(docId, 'old-chosen', 'suggestion', f.row('old-chosen').review);
  const saved = f.row(old.id).review;
  const beforeClear = f.journal.document(docId);
  const operations = f.originals().operations;
  const cleared = f.journal.clear(docId, beforeClear.generation, beforeClear.revision);
  assert.equal(cleared.generation, beforeClear.generation + 1);
  f.reopen();

  assert.equal(f.journal.document(docId).body, '');
  assert.deepEqual(f.store.list(docId), []);
  assert.deepEqual(f.store.list(otherId), otherRows);
  assert.deepEqual(f.originals().operations, operations);
  assert.deepEqual(f.originals().snapshots.map(snapshot => snapshot.operation_id), ['unrelated']);
  for (const name of reviewTables) assert.equal(count(name), countsBeforeReview.get(name), name);
  assert.throws(() => f.store.attach(docId, old.id, late));
  assert.throws(() => f.choose(docId, old.id, 'suggestion', saved));
  assert.deepEqual(f.journal.document(docId), cleared);

  f.append('fresh', 'list', typo);
  const fresh = f.row('fresh');
  assert.equal(fresh.sequence, 1);
  assert.equal(fresh.documentGeneration, cleared.generation);
  assert.equal(fresh.documentVersion, cleared.revision);
  const staleGeneration = await inlineReview(fresh, { identity: { documentGeneration: old.documentGeneration } });
  assert.throws(() => f.store.attach(docId, fresh.id, staleGeneration));
  f.store.attach(docId, fresh.id, await inlineReview(fresh));
  assert.equal(f.row(fresh.id).canAdopt, true);
  f.choose(docId, fresh.id, 'suggestion', f.row(fresh.id).review);
  assert.equal(f.journal.document(docId).body, '- ' + corrected + '\n');
});
