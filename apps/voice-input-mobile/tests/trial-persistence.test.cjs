'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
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

const { DEFAULT_SETTINGS, Store, hash, renderAppend } = loadStore();
const { makeContext, prepareReview } = require('../src/refinement/segmentStore');
const protectedRaw = '不要修改 API v2；Kubernetis。';
const corrected = '不要修改 API v2；Kubernetes。';
const userTerm = { id:'kube', version:'1', source:'user-confirmed', enabled:true, confirmed:true,
  scope:'personal', scopeId:'', language:'en', match:'word', priority:50, standard:'Kubernetes', aliases:['Kubernetis'], hints:[] };
const settings = { ...DEFAULT_SETTINGS, lang:'zh' };

if (process.argv[2] === '--choose-and-kill') {
  sqliteFile = process.argv[3];
  const id = process.argv[4], store = new Store();
  const { rawHash, reviewHash } = store.refinement.read(id);
  store.chooseTrial(id, 'raw', rawHash, reviewHash);
  process.kill(process.pid, 'SIGKILL');
}

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'vi-trial-'));
  sqliteFile = join(folder, 'voice.sqlite');
  const inspection = new DatabaseSync(sqliteFile);
  let store = new Store();
  store.saveRefinementDraft(JSON.stringify({ profile:{ id:'user', version:'1', preset:'raw', terms:[userTerm] },
    sceneId:'', projectId:'', textLocale:'zh' }));
  t.after(() => {
    store.close();
    inspection.close();
    rmSync(folder, { recursive:true, force:true });
  });
  function reserve(id, formatIntent='plain', text=protectedRaw, trial=true) {
    const d = store.document(), plan = store.captureRefinement(settings, trial);
    const identity = { sessionId:'session', segmentId:id, attemptId:'attempt-'+id, generation:1,
      connectionGeneration:1, captureLeaseId:d.next_seq, documentId:d.id, documentGeneration:d.generation,
      sequence:d.next_seq, configVersion:'http-wav-refinement-v1:'+plan.binding };
    identity.identityHash = hash(JSON.stringify(identity));
    store.journal.reserve(d.id, id, identity.identityHash);
    const candidate = { operationId:id, documentId:d.id, documentGeneration:d.generation,
      identityHash:identity.identityHash, text, finalRevision:1, formatIntent };
    return { id, plan, candidate, context:makeContext(identity,d.revision,formatIntent,plan) };
  }
  return {
    get store() { return store; }, inspection, reserve,
    reopen() { store.close(); store = new Store(); return store; },
    save(part) { return store.saveTrialFinal(part.candidate, part.context); },
    choose(part, choice, snapshot=store.refinement.read(part.id)) {
      return store.chooseTrial(part.id, choice, snapshot.rawHash, snapshot.reviewHash);
    },
  };
}

test('failed voice write saves the frozen format for one explicit original-text retry after restart', t => {
  const f = fixture(t);
  const part = f.reserve('write-fault', 'h2', '语音复测', false);
  f.inspection.exec("CREATE TRIGGER fail_body BEFORE UPDATE OF body ON vi_document BEGIN SELECT RAISE(ABORT, 'write fault'); END;");
  assert.throws(() => f.store.commitOriginal(part.candidate, part.context), /write fault/);
  assert.equal(f.store.document().body, '');
  f.store.saveOriginalForRetry(part.candidate, part.context);
  f.store.saveOriginalForRetry(part.candidate, part.context);
  const reopened = f.reopen();
  const pending = reopened.pendingFinal();
  assert.equal(pending.text, '语音复测');
  assert.equal(pending.format_intent, 'h2');
  assert.equal(pending.refinement.state, 'RAW_SAVED');
  reopened.acknowledgeHead(part.id, pending.refinement.rawHash, pending.refinement.reviewHash);
  assert.throws(() => reopened.confirmHead(part.id, 'raw', pending.refinement.rawHash), /write fault/);
  assert.equal(reopened.document().body, '');
  f.inspection.exec('DROP TRIGGER fail_body');
  assert.equal(reopened.confirmHead(part.id, 'raw', pending.refinement.rawHash).body, '## 语音复测\n');
  assert.throws(() => reopened.confirmHead(part.id, 'raw', pending.refinement.rawHash), /confirmation-missing/);
  assert.equal(f.reopen().document().body, '## 语音复测\n');
});

test('trial keeps persisted terms, stays distinct from legacy, and writes reviewed segments once in capture order', async t => {
  const f = fixture(t);
  const legacy = f.store.captureRefinement(settings);
  assert.equal(legacy.trial, undefined);
  assert.equal(legacy.aiEnabled, false);
  const first = f.reserve('first', 'h2'), s1 = f.save(first);
  assert.equal(first.context.trial, true);
  assert.equal(first.plan.locale, 'mixed');
  assert.equal(first.plan.profile.timeoutMs, 5000);
  assert.deepEqual([first.plan.profile.s2,first.plan.profile.s3,first.plan.profile.s4],[true,true,true]);
  assert.deepEqual(first.plan.profile.terms,[userTerm]);
  assert.notEqual(first.plan.binding, legacy.binding);
  assert.equal(f.store.pendingFinal(), null);
  assert.deepEqual(f.store.blockingPending(), []);

  const second = f.reserve('second', 'todo'), s2 = f.save(second);
  assert.equal(f.store.document().body, '');
  const p2 = await prepareReview(second.context, protectedRaw, second.plan, renderAppend, {
    decide: async ({ candidates }) => candidates.find(c => c.to === 'Kubernetes')?.id ?? 0,
  });
  const r2 = f.store.refinement.attachReview(second.id, s2.rawHash, p2);
  assert.equal(r2.review.review.status, 'suggestion-ready');
  assert.throws(() => f.store.chooseTrial(second.id, 'suggestion', s1.rawHash, r2.reviewHash), /selection-conflict/);
  assert.throws(() => f.choose(second, 'suggestion', s2), /selection-conflict/);
  assert.equal(f.choose(second, 'suggestion').revision, 0);
  assert.throws(() => f.choose(second, 'raw'), /trial-choice-frozen/);

  const afterReopen = f.reopen();
  assert.deepEqual(afterReopen.trialSegments().map(v => [v.sequence,v.choice,v.status]), [[1,null,'PENDING'],[2,'suggestion','PENDING']]);
  const later = f.reserve('reserved-before-commit', 'quote', '保留 42 条。');
  const expectedFirst = renderAppend('', 'h2', protectedRaw);
  const expected = expectedFirst + renderAppend(expectedFirst, 'todo', corrected);
  assert.equal(f.choose(first, 'raw').body, expected);
  assert.equal(f.choose(second, 'suggestion').revision, 2);
  const rows = afterReopen.trialSegments();
  assert.deepEqual(rows.map(v => [v.status,v.snapshot.final.documentVersion,v.snapshot.rawText,v.snapshot.final.finalText]), [
    ['COMMITTED',0,protectedRaw,protectedRaw],['COMMITTED',1,protectedRaw,corrected],
  ]);
  assert.equal(f.inspection.prepare('SELECT count(*) AS n FROM vi_voice_snapshot').get().n, 2);
  assert.equal(f.save(later).context.identity.documentVersion, 0);
  assert.equal(f.choose(later, 'raw').revision, 3);
});

test('deferred capture discard reopens and resolves a gap without removing a saved original', async t => {
  const f = fixture(t);
  const first = f.reserve('first');
  const saved = f.save(first);
  const cancelled = f.reserve('cancelled');
  assert.deepEqual(f.store.blockingPending().map(row => row.id), [cancelled.id]);
  f.store.discardCapture(cancelled.id);
  assert.deepEqual(f.store.blockingPending(), []);
  assert.throws(() => f.save(cancelled), /operation-inactive/);
  const third = f.reserve('third', 'list');
  const original = f.save(third);
  const late = await prepareReview(third.context, protectedRaw, third.plan, renderAppend, { decide:async () => 0 });
  assert.equal(late.review.status, 'model-kept');
  assert.equal(late.allowed.includes('suggestion'), false);
  const child = spawnSync(process.execPath, [__filename,'--choose-and-kill',sqliteFile,third.id], { encoding:'utf8' });
  assert.equal(child.signal, 'SIGKILL', child.stderr);
  assert.equal(f.store.trialSegments().at(-1).choice, 'raw');
  assert.throws(() => f.store.refinement.attachReview(third.id, original.rawHash, late), /stale-review/);
  assert.throws(() => f.store.discardCapture(third.id), /trial-discard-conflict/);
  assert.throws(() => f.store.discardHead(first.id), /trial-original-protected/);
  assert.throws(() => f.store.edit(f.store.document(), 'external edit'), /trial-pending/);
  assert.throws(() => f.store.clear(f.store.document()), /trial-original-protected/);
  assert.throws(() => f.store.journal.saveReview({ ...first.candidate, revision:1, reason:'legacy-fallback' }), /trial-original-protected/);
  f.reopen();
  assert.equal(f.store.refinement.read(first.id).rawHash, saved.rawHash);
  const d = f.choose(first, 'raw');
  assert.equal(d.resolved_seq, 3);
  assert.equal(d.revision, 2);
  assert.equal(f.store.journal.operation(cancelled.id).status, 'SKIPPED');
  assert.deepEqual(f.store.trialSegments().map(v => v.sequence), [1,3]);
});

test('partial append failure leaves the choice durable and reopen resumes without duplicate writes', async t => {
  const f = fixture(t);
  const first = f.reserve('first', 'h1');
  f.save(first);
  const second = f.reserve('second', 'list');
  const saved = f.save(second);
  const prepared = await prepareReview(second.context, protectedRaw, second.plan, renderAppend, { decide:async () => 999 });
  const review = f.store.refinement.attachReview(second.id, saved.rawHash, prepared);
  assert.equal(review.review.review.error, 'response-schema');
  assert.throws(() => f.choose(second, 'suggestion'), /choice-unavailable/);
  f.choose(second, 'local');
  f.inspection.exec("CREATE TRIGGER inject_failure BEFORE INSERT ON vi_voice_snapshot WHEN NEW.operation_id='second' BEGIN SELECT RAISE(ABORT,'injected-write-failure'); END");
  assert.throws(() => f.choose(first, 'raw'), /injected-write-failure/);
  assert.equal(f.store.document().revision, 1);
  assert.equal(f.reopen().trialSegments()[1].choice, 'local');
  assert.equal(f.store.refinement.read(second.id).rawText, protectedRaw);
  f.inspection.exec('DROP TRIGGER inject_failure');
  const d = f.reopen().document();
  assert.equal(d.revision, 2);
  const prefix = renderAppend('', 'h1', protectedRaw);
  assert.equal(d.body, prefix + renderAppend(prefix, 'list', corrected));
  assert.equal(f.reopen().document().body, d.body);
  assert.equal(f.inspection.prepare('SELECT count(*) AS n FROM vi_voice_snapshot').get().n, 2);

  assert.throws(() => f.store.restoreTrial(first.id), /trial-restore-conflict/);
  assert.equal(f.store.restoreTrial(second.id).body, prefix + renderAppend(prefix, 'list', protectedRaw));
  assert.equal(f.store.refinement.read(second.id).final.finalText, corrected);
  assert.throws(() => f.store.restoreTrial(second.id), /trial-restore-conflict/);
});

test('a legacy pending confirmation blocks trial capture and remains manually recoverable', t => {
  const f = fixture(t);
  const old = f.reserve('legacy', 'plain', 'older original', false);
  f.inspection.prepare('INSERT INTO vi_confirmation VALUES (?,?,?,?)').run(old.id, 'older original', 'plain', 1);
  const current = f.reserve('current', 'h2');
  assert.deepEqual(f.store.blockingPending().map(row => row.id), [old.id,current.id]);
  assert.equal(f.store.pendingFinal().text, 'older original');
  assert.throws(() => f.save(current), /sequence-blocked/);
  assert.throws(() => f.store.discardCapture(old.id), /trial-discard-conflict/);
  assert.equal(f.store.confirmHead(old.id).body, 'older original');
  f.save(current);
  const d = f.choose(current, 'raw');
  assert.equal(d.revision, 2);
  assert.equal(f.store.trialSegments().length, 1);
  f.store.edit(d, d.body);
  assert.throws(() => f.store.restoreTrial(current.id), /trial-restore-conflict/);
});
