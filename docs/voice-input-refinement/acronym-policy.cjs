'use strict';
// Executable design reference for a single, in-memory review. No application imports this file.
const { performance } = require('node:perf_hooks');
const { normalizeProfile, protectedSpans } = require('../../apps/voice-input-mobile/src/refinement/engine');

const OFFER_LIFETIME_MS = 5 * 60 * 1000;
const ALIASES = new Map([
  ['ASR', '诶丝阿尔'], ['LLM', '艾勒艾勒艾姆'], ['API', '诶皮艾'], ['PRD', '皮阿尔迪'],
]);
const LOCALES = ['zh', 'en', 'ja', 'mixed'];
const IDENTITY_FIELDS = [
  'segmentId', 'attemptId', 'documentId', 'documentGeneration', 'documentVersion', 'sequence',
  'profileVersion', 'formatIntent', 'locale', 'targetId', 'sceneId', 'projectId',
];
const REVIEW_FIELDS = ['accountId', 'workspaceId', 'operationBinding', 'reviewId', 'reviewEpoch', 'configVersion'];
const fail = code => { throw new Error(code); };
const overlaps = (span, start, end) => span.start < end && start < span.end;
const sameSpan = (a, b) => a.kind === b.kind && a.start === b.start && a.end === b.end && a.text === b.text;

function capture(state) {
  const { identity, rawText, policy } = state;
  if (state.phase !== 'pending-manual-review') fail('review-inactive');
  if (policy?.enabled !== true || !policy.revision || !identity?.projectId || policy.projectId !== identity.projectId) {
    fail('scope-unapproved');
  }
  if (!LOCALES.includes(identity.locale)) fail('locale-unapproved');
  if (typeof rawText !== 'string' || !rawText.trim() || rawText.length > 12000) fail('raw-invalid');
  if (REVIEW_FIELDS.some(field => state[field] === undefined || state[field] === null || state[field] === '') ||
      IDENTITY_FIELDS.some(field => !Object.hasOwn(identity, field) || identity[field] === undefined)) {
    fail('review-binding-missing');
  }
  const profile = normalizeProfile(state.profile);
  if (!profile.s2 || profile.version !== identity.profileVersion) fail('profile-inactive');
  return {
    rawText, profile, identity,
    binding: JSON.stringify([
      ...REVIEW_FIELDS.map(field => state[field]), ...IDENTITY_FIELDS.map(field => identity[field]),
      policy.revision, policy.projectId, profile, rawText,
    ]),
  };
}

function selectEdit({ rawText, profile, identity }, termId, start) {
  const term = profile.terms.find(entry => entry.id === termId);
  if (term?.enabled !== true || term.confirmed !== true || term.scope !== 'project' || term.scopeId !== identity.projectId ||
      (term.language !== 'any' && identity.locale !== 'mixed' && term.language !== identity.locale)) fail('term-unapproved');
  const to = term.standard;
  const from = ALIASES.get(to);
  if (!from || !term.aliases.includes(from)) fail('pair-unapproved');
  if (!Number.isSafeInteger(start) || start < 0 || rawText.slice(start, start + from.length) !== from) fail('source-mismatch');
  return Object.freeze({ termId, termVersion: term.version, start, end: start + from.length, from, to });
}

function replaceOne(rawText, { start, end, from, to }) {
  if (rawText.slice(start, end) !== from) fail('source-mismatch');
  // The generic tokenizer can classify NAME(value) as the bare identifier.
  if (/^[ \t]*[（(]/u.test(rawText.slice(end))) fail('protected-result');
  const before = protectedSpans(rawText);
  if (before.some(span => overlaps(span, start, end))) fail('protected-source');
  const output = rawText.slice(0, start) + to + rawText.slice(end);
  if (output.length > 12000) fail('result-limit');
  const delta = to.length - (end - start);
  const outputEnd = start + to.length;
  const after = protectedSpans(output);
  const inserted = after.filter(span => overlaps(span, start, outputEnd));
  const allowed = { kind: 'identifier', start, end: outputEnd, text: to };
  if (inserted.length !== 1 || !sameSpan(inserted[0], allowed)) fail('protected-result');

  const remaining = after.filter(span => !overlaps(span, start, outputEnd));
  const projected = before.map(span => span.start >= end
    ? { ...span, start: span.start + delta, end: span.end + delta }
    : span);
  if (remaining.length !== projected.length || remaining.some((span, index) => !sameSpan(span, projected[index]))) {
    fail('protected-result');
  }
  return output;
}

// The caller supplies authoritative current state and only invokes confirm from
// the local confirmation UI. Each instance dies with its review UI session.
function createAcronymReview(readCurrent, now = () => performance.now()) {
  let pending = null;
  let closed = false;

  function offer(termId, start) {
    if (closed) fail('review-closed');
    pending = null;
    const snapshot = capture(readCurrent());
    const edit = selectEdit(snapshot, termId, start);
    const previewText = replaceOne(snapshot.rawText, edit);
    const handle = Object.freeze({});
    pending = { handle, binding: snapshot.binding, edit, expires: now() + OFFER_LIFETIME_MS };
    return Object.freeze({ handle, rawText: snapshot.rawText, previewText, edit });
  }

  function confirm(handle) {
    if (!pending || pending.handle !== handle) fail('offer-invalid');
    const { binding, edit, expires } = pending;
    pending = null;
    closed = true;
    if (now() >= expires) fail('offer-expired');
    const current = capture(readCurrent());
    if (current.binding !== binding) fail('review-stale');
    const currentEdit = selectEdit(current, edit.termId, edit.start);
    const previewText = replaceOne(current.rawText, currentEdit);
    return Object.freeze({ rawText: current.rawText, previewText, edit: currentEdit, productionEnabled: false });
  }

  function invalidate() {
    pending = null;
    closed = true;
  }

  return Object.freeze({ offer, confirm, invalidate });
}

module.exports = { createAcronymReview, OFFER_LIFETIME_MS };
