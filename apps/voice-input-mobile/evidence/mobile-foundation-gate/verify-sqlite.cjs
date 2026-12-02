'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { renderAppend } = require('../../../../packages/voice-input-core/gesture.js');

// Use copies of the isolated application's database and accompanying WAL/SHM.
// Start with an empty draft. This verifier emits no transcript or device identity.
function inspect(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(Object.values(db.prepare('PRAGMA integrity_check').get())[0], 'ok');
    const { body } = db.prepare('SELECT body FROM vi_document WHERE id = ?').get('local-draft');
    const rows = db.prepare(
      'SELECT o.id, o.seq, o.status, s.raw_text, s.inserted_text, s.format_intent, r.state, r.final_json ' +
      'FROM vi_operation o LEFT JOIN vi_voice_snapshot s ON s.operation_id = o.id ' +
      'LEFT JOIN vi_segment_refinement r ON r.operation_id = o.id ORDER BY o.seq',
    ).all();
    const pending = db.prepare('SELECT count(*) AS count FROM vi_confirmation').get().count;
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
    let rebuilt = '';
    for (const row of rows) {
      if (row.status !== 'COMMITTED') {
        assert.ok(row.inserted_text === null, 'An unresolved segment contains a text insertion');
        continue;
      }
      const final = JSON.parse(row.final_json);
      assert.equal(row.state, 'FROZEN');
      assert.equal(final.sequence, row.seq);
      assert.equal(final.choice, 'raw');
      assert.ok(final.rawText === row.raw_text, 'Preserved raw text does not match the frozen segment');
      assert.ok(final.finalText === row.raw_text, 'Adopted text differs from the original');
      assert.equal(final.formatIntent, row.format_intent);
      assert.ok(final.renderedText === row.inserted_text, 'Frozen Markdown differs from the journal');
      const inserted = renderAppend(rebuilt, row.format_intent, row.raw_text);
      if (inserted !== row.inserted_text) throw Error('Rendered Markdown differs from SQLite at sequence ' + row.seq);
      rebuilt += inserted;
    }
    if (rebuilt !== body) throw Error('Ordered SQLite insertions differ from the saved Markdown document');
    return { body, rows, pending };
  } finally {
    db.close();
  }
}

const [beforeFile, afterFile] = process.argv.slice(2);
assert.ok(beforeFile && afterFile, 'Usage: node verify-sqlite.cjs BEFORE_DB AFTER_DB');
const before = inspect(beforeFile);
const after = inspect(afterFile);
if (before.body !== after.body) throw Error('Saved Markdown changed after reopening');
if (JSON.stringify(before.rows) !== JSON.stringify(after.rows)) throw Error('Segment journal changed after reopening');
assert.equal(before.pending, after.pending);
console.log(JSON.stringify({
  sqliteIntegrity: 'ok',
  originalAndFinalTextPreserved: true,
  markdownAndJournalStable: true,
  pendingConfirmations: after.pending,
  formatOrder: after.rows.filter(row => row.status === 'COMMITTED').map(row => row.format_intent),
  documentSHA256: createHash('sha256').update(after.body).digest('hex'),
}, null, 2));
