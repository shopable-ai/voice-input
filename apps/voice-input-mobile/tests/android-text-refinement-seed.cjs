'use strict';

// Append deterministic synthetic finals to a local copy of the isolated QA database.
const assert = require('node:assert/strict');
const {createHash, randomUUID} = require('node:crypto');
const {existsSync} = require('node:fs');
const {DatabaseSync} = require('node:sqlite');
const {LocalDraftJournal} = require('../../../packages/voice-input-core/localDraftJournal');
const {renderAppend} = require('../../../packages/voice-input-core/gesture');

const file = process.argv[2];
assert.ok(file && existsSync(file), 'Provide a local copy of the isolated TX02 SQLite database');
const db = new DatabaseSync(file);
const hash = value => createHash('sha256').update(value).digest('hex');
const documentId = 'local-draft';
const finals = [
  'Check Kubernetis deployment. Do not change API v2 or /tmp/item.md.',
  '先把它放在首页，不对，放到设置。',
  '嗯，今天测试文稿。',
  '可能继续。不要执行 git status，保留 12.5% 和 /tmp/item.md。',
];

try {
  const journal = new LocalDraftJournal(db, hash, {render: renderAppend});
  for (const text of finals) {
    const id = 'tx02-synthetic-' + randomUUID();
    const identityHash = hash(id);
    const operation = journal.reserve(documentId, id, identityHash);
    const result = journal.append({operationId: id, documentId, documentGeneration: operation.generation,
      identityHash, formatIntent: 'plain', text, finalRevision: 1});
    assert.equal(result.status, 'committed');
    process.stdout.write(JSON.stringify({sequence: operation.seq, source: 'synthetic-final', text}) + '\n');
  }
  const checkpoint = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
  assert.equal(checkpoint.busy, 0);
} finally {
  db.close();
}
