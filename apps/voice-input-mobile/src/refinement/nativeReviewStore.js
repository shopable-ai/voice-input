'use strict';

const engine = require('./engine');

const MAX_BODY = 1000000;
const MAX_REVIEW = 500000;
const SEGMENTS =
  `SELECT o.id, o.seq, o.identity_hash, o.applied_revision, o.range_start, o.range_end, o.inserted_hash,
    s.raw_text, s.inserted_text, s.format_intent, s.final_revision,
    r.review_json, r.review_hash, r.choice, r.patch_revision, r.patch_delta
   FROM vi_operation o JOIN vi_voice_snapshot s ON s.operation_id = o.id
   LEFT JOIN vi_native_review r ON r.operation_id = o.id
   WHERE o.doc_id = ? AND o.generation = ? AND o.status = 'COMMITTED' AND o.kind = 'APPEND'`;

function fail(reason) {
  throw Error(reason);
}

function matchesIdentity(review, document, row) {
  const identity = review?.identity;
  return identity && identity.segmentId === row.id && identity.documentId === document.id &&
    identity.documentGeneration === document.generation && identity.sequence === row.seq &&
    identity.documentVersion === row.applied_revision - 1 && identity.formatIntent === row.format_intent &&
    identity.targetId === null && review.rawText === row.raw_text;
}

// The provider's free-form reasons are unnecessary for reconstructing the diff.
// Keep a stable field order so a review returned by list works after cold start.
function reviewJSON(review) {
  const {segmentId, attemptId, documentId, documentVersion, documentGeneration, sequence,
    profileVersion, formatIntent, locale, targetId, sceneId, projectId} = review.identity;
  return JSON.stringify({
    schema: review.schema,
    identity: {segmentId, attemptId, documentId, documentVersion, documentGeneration, sequence,
      profileVersion, formatIntent, locale, targetId, sceneId, projectId},
    profileId: review.profileId,
    profileVersion: review.profileVersion,
    rawText: review.rawText,
    localText: review.localText,
    suggestionText: review.suggestionText,
    finalText: review.finalText,
    renderedText: review.renderedText,
    localChanges: review.localChanges.map(({start, end, from, to, reason, source}) => ({
      start, end, from, to, reason, source,
    })),
    aiChanges: review.aiChanges.map(({start, end, from, to, kind}) => ({
      start, end, from, to, reason: kind, source: 'AI', kind,
    })),
    uncertain: review.uncertain.map(({start, end, text, reason, source}) => ({
      start, end, text, reason: source === 'AI' ? 'uncertain' : reason, source,
    })),
    status: review.status,
    error: review.error,
    modelCalls: review.modelCalls,
    elapsedMs: review.elapsedMs,
    failurePolicy: review.failurePolicy,
    productionEnabled: review.productionEnabled,
  });
}

function validAppend(row, document) {
  return Number.isSafeInteger(row.applied_revision) && row.applied_revision > 0 &&
    row.applied_revision <= document.revision && Number.isSafeInteger(row.range_start) &&
    row.range_start >= 0 && row.range_end === row.range_start + row.inserted_text.length &&
    row.inserted_text.length > 0;
}

function appendQueueIdle(document) {
  return document.next_seq === document.resolved_seq + 1;
}

function replacement(render, document, row, review, range) {
  if (!range || row.choice !== null || review?.status !== 'suggestion-ready' ||
    review.uncertain.length || !review.suggestionText) return null;
  const text = render(document.body.slice(0, range.start), row.format_intent, review.suggestionText);
  if (text === row.inserted_text || document.body.length - row.inserted_text.length + text.length > MAX_BODY) {
    return null;
  }
  return text;
}

class NativeReviewStore {
  constructor(journal, renderAppend) {
    this.journal = journal;
    this.render = renderAppend;
    journal.tx(() => journal.db.exec(
      `CREATE TABLE IF NOT EXISTS vi_native_review (
        operation_id TEXT PRIMARY KEY,
        review_json TEXT,
        review_hash TEXT,
        choice TEXT CHECK(choice IN ('raw', 'suggestion')),
        patch_revision INTEGER,
        patch_delta INTEGER,
        CHECK ((review_json IS NULL) = (review_hash IS NULL)),
        CHECK ((choice IS 'suggestion') = (patch_revision IS NOT NULL)),
        CHECK ((patch_revision IS NULL) = (patch_delta IS NULL)),
        CHECK (choice IS NOT 'suggestion' OR review_json IS NOT NULL)
      );
      CREATE TRIGGER IF NOT EXISTS vi_native_review_clear AFTER DELETE ON vi_voice_snapshot
        BEGIN DELETE FROM vi_native_review WHERE operation_id = OLD.operation_id; END;
      CREATE TRIGGER IF NOT EXISTS vi_native_review_undo AFTER UPDATE OF status ON vi_operation
        WHEN NEW.status = 'UNDONE'
        BEGIN DELETE FROM vi_native_review WHERE operation_id = NEW.id; END;`));
  }

  segments(document) {
    // The Expo journal adapter exposes synchronous get/run. Advance on the
    // journal's unique document/generation/sequence index.
    const rows = [];
    let sequence = 0;
    while (sequence < document.resolved_seq) {
      const row = this.journal.get(SEGMENTS + ' AND o.seq > ? ORDER BY o.seq LIMIT 1',
        document.id, document.generation, sequence);
      if (!row) break;
      rows.push(row);
      sequence = row.seq;
    }
    return rows;
  }

  reviewHash(document, row, json) {
    return this.journal.hash(JSON.stringify([document.id, document.generation, row.id, row.seq,
      row.identity_hash, row.applied_revision, row.range_start, row.range_end, row.inserted_hash,
      row.final_revision, row.format_intent, row.raw_text, json]));
  }

  review(document, row) {
    if (row.review_json === null || this.reviewHash(document, row, row.review_json) !== row.review_hash) return null;
    const review = JSON.parse(row.review_json);
    return matchesIdentity(review, document, row) ? review : null;
  }

  isRawAppend(document, row) {
    if (!validAppend(row, document) || this.journal.hash(row.inserted_text) !== row.inserted_hash) return false;
    // The native Markdown renderer's possible separators are determined by
    // these prefix states. Historical or trial inserts may differ from raw.
    return ['', 'x', 'x\n'].some(prefix =>
      this.render(prefix, row.format_intent, row.raw_text) === row.inserted_text);
  }

  ranges(document, rows) {
    const ranges = new Map();
    const events = new Map();
    const add = (revision, event) => {
      events.set(revision, events.has(revision) ? null : event);
    };
    for (const row of rows) {
      if (validAppend(row, document)) add(row.applied_revision, {row, patch: false});
      if (row.choice === 'suggestion') add(row.patch_revision, {row, patch: true});
    }

    // Ordinary edits (including edits that leave identical bytes), undo, and
    // legacy mutations without an APPEND snapshot break revision continuity.
    // Only replay the uninterrupted suffix of known document mutations.
    let base = document.revision;
    while (base > 0 && events.get(base)) base--;

    let length = null;
    const appended = new Set();
    for (let revision = base + 1; revision <= document.revision; revision++) {
      const {row, patch} = events.get(revision);
      if (patch) {
        if (!appended.has(row.id) || !Number.isSafeInteger(row.patch_delta)) return ranges;
        length += row.patch_delta;
      } else {
        if (length !== null && row.range_start !== length) return ranges;
        if (this.journal.hash(row.inserted_text) !== row.inserted_hash) return ranges;
        appended.add(row.id);
        length = row.range_end;
      }
      if (length < 0 || length > MAX_BODY) return ranges;
    }
    if (length !== document.body.length) return ranges;

    const live = rows.filter(row => appended.has(row.id));
    let cursor = live[0].range_start;
    const verified = new Map();
    for (const row of live) {
      let text = row.inserted_text;
      const prefix = document.body.slice(0, cursor);
      if (row.choice === 'suggestion') {
        const review = this.review(document, row);
        if (review?.status !== 'suggestion-ready' || review.uncertain.length || !review.suggestionText) return ranges;
        text = this.render(prefix, row.format_intent, review.suggestionText);
        if (text.length - row.inserted_text.length !== row.patch_delta) return ranges;
      }
      if (!document.body.startsWith(text, cursor)) return ranges;
      if (row.choice === 'suggestion' || this.render(prefix, row.format_intent, row.raw_text) === text) {
        verified.set(row.id, {start: cursor, end: cursor + text.length});
      }
      cursor += text.length;
    }
    return cursor === document.body.length ? verified : ranges;
  }

  list(documentId) {
    return this.journal.tx(() => {
      const document = this.journal.document(documentId);
      const rows = this.segments(document);
      const ranges = this.ranges(document, rows);
      const idle = appendQueueIdle(document);
      return rows.filter(row => this.isRawAppend(document, row)).map(row => {
        const review = this.review(document, row);
        const range = ranges.get(row.id);
        return {
          id: row.id, sequence: row.seq, rawText: row.raw_text, format: row.format_intent,
          finalRevision: row.final_revision, documentVersion: row.applied_revision - 1,
          documentGeneration: document.generation, currentRevision: document.revision,
          review, choice: row.choice, range: range ?? null,
          canAdopt: idle && replacement(this.render, document, row, review, range) !== null,
        };
      });
    });
  }

  unchosen(document, id) {
    const row = this.journal.get(SEGMENTS + ' AND o.id = ?', document.id, document.generation, id);
    if (!row || !this.isRawAppend(document, row)) fail('native-review-segment-conflict');
    if (row.choice !== null) fail('native-review-already-chosen');
    return row;
  }

  attach(documentId, id, review) {
    this.journal.tx(() => {
      const document = this.journal.document(documentId);
      const row = this.unchosen(document, id);
      if (!matchesIdentity(review, document, row) || review.error !== null) fail('native-review-identity-conflict');
      // Only the engine can issue a review. Validate any adoptable suggestion
      // while the live review still carries the engine's provenance.
      engine.choose(review, 'raw', this.render);
      if (review.status === 'suggestion-ready') engine.choose(review, 'suggestion', this.render);
      const json = reviewJSON(review);
      if (json.length > MAX_REVIEW) fail('native-review-size');
      this.journal.run(
        `INSERT INTO vi_native_review(operation_id, review_json, review_hash) VALUES (?, ?, ?)
         ON CONFLICT(operation_id) DO UPDATE SET review_json = excluded.review_json, review_hash = excluded.review_hash
         WHERE vi_native_review.choice IS NULL`, id, json, this.reviewHash(document, row, json));
    });
  }

  choose(documentId, id, choice, review, currentRevision) {
    if (choice !== 'raw' && choice !== 'suggestion') fail('native-review-choice-invalid');
    this.journal.tx(() => {
      const document = this.journal.document(documentId);
      const row = this.unchosen(document, id);
      const latest = this.review(document, row);
      if (row.review_json === null ? review !== null : !latest ||
        !matchesIdentity(review, document, row) || reviewJSON(review) !== row.review_json) {
        fail('native-review-stale');
      }
      let patchRevision = null;
      let patchDelta = null;
      if (choice === 'suggestion') {
        if (document.revision !== currentRevision) fail('native-review-stale');
        if (!appendQueueIdle(document)) fail('native-review-pending-append');
        const range = this.ranges(document, this.segments(document)).get(id);
        const text = replacement(this.render, document, row, latest, range);
        if (text === null) fail('native-review-suggestion-unavailable');
        const body = document.body.slice(0, range.start) + text + document.body.slice(range.end);
        patchRevision = document.revision + 1;
        patchDelta = text.length - (range.end - range.start);
        this.journal.run(
          'UPDATE vi_document SET body = ?, revision = ? WHERE id = ? AND generation = ? AND revision = ? ' +
          'AND next_seq = resolved_seq + 1',
          body, patchRevision, document.id, document.generation, document.revision);
      }
      this.journal.run(
        `INSERT INTO vi_native_review(operation_id, choice, patch_revision, patch_delta, review_json, review_hash)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(operation_id) DO UPDATE SET
         choice = excluded.choice, patch_revision = excluded.patch_revision, patch_delta = excluded.patch_delta
         WHERE vi_native_review.choice IS NULL AND vi_native_review.review_hash IS excluded.review_hash`,
        id, choice, patchRevision, patchDelta, row.review_json, row.review_hash);
    });
  }
}

module.exports = {NativeReviewStore};
