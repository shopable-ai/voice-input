'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const engine = require('../../apps/voice-input-mobile/src/refinement/engine');
const { collisions, fixtureTerms, reproduceRow, trialInput } = require('./acronym-repro.cjs');
const { createAcronymReview, OFFER_LIFETIME_MS } = require('./acronym-policy.cjs');

const apiTerm = fixtureTerms.find(term => term.standard === 'API');
const projectId = 'project-1';

function harness({ rawText = '请核对诶皮艾。', identity, term = apiTerm } = {}) {
  const state = {
    accountId: 'account-1', workspaceId: 'workspace-1', operationBinding: 'operation-1',
    phase: 'pending-manual-review', reviewId: 'review-1', reviewEpoch: 1, configVersion: 'config-1',
    policy: { enabled: true, projectId, revision: 'policy-1' },
    rawText,
    identity: {
      ...trialInput({ index: 1, locale: 'mixed' }).identity, ...identity, projectId, sceneId: 'scene-1',
    },
    profile: {
      id: 'profile-1', version: '1', preset: 'dictionary',
      terms: [{ ...term, scope: 'project', scopeId: projectId }],
    },
  };
  let time = 0;
  const review = createAcronymReview(() => state, () => time);
  return { state, review, advance(ms) { time += ms; } };
}

function offerApi(review, text) { return review.offer(apiTerm.id, text.indexOf('诶皮艾')); }

for (const row of collisions) {
  test('formal engine rejects exact restoration for s' + row.index + ' ' + row.standard, async () => {
    await reproduceRow(row);
  });
  test('local approval can preview exact restoration for s' + row.index + ' ' + row.standard, () => {
    const term = fixtureTerms.find(entry => entry.standard === row.standard);
    const { state, review } = harness({ rawText: row.raw, identity: trialInput(row).identity, term });
    const offered = review.offer(term.id, row.start);
    assert.equal(offered.rawText, row.raw);
    assert.equal(offered.previewText, row.reference);
    const preview = review.confirm(offered.handle);
    assert.equal(preview.previewText, row.reference);
    assert.equal(preview.rawText, row.raw);
    assert.equal(state.rawText, row.raw);
    assert.equal(preview.productionEnabled, false);
    assert.equal(Object.hasOwn(preview, 'finalText'), false);
    assert.throws(() => engine.choose(preview, 'suggestion', (_base, _format, text) => text), /choice-invalid/);
  });
}

for (const [name, change, error] of [
  ['disabled policy', s => { s.policy.enabled = false; }, /scope-unapproved/],
  ['unapproved project', s => { s.policy.projectId = 'other'; }, /scope-unapproved/],
  ['empty project', s => { s.identity.projectId = ''; }, /scope-unapproved/],
  ['wrong project term', s => { s.profile.terms[0].scopeId = 'other'; }, /term-unapproved/],
  ['scene term', s => { Object.assign(s.profile.terms[0], { scope: 'scene', scopeId: 'scene-1' }); }, /term-unapproved/],
  ['personal term', s => { s.profile.terms[0].scope = 'personal'; }, /term-unapproved/],
  ['disabled term', s => { s.profile.terms[0].enabled = false; }, /term-unapproved/],
  ['unconfirmed term', s => { s.profile.terms[0].confirmed = false; }, /invalid-term/],
  ['language mismatch', s => { s.identity.locale = 'en'; s.profile.terms[0].language = 'zh'; }, /term-unapproved/],
  ['locale outside pilot', s => { s.identity.locale = 'any'; }, /locale-unapproved/],
  ['inactive profile', s => { s.profile.preset = 'raw'; }, /profile-inactive/],
  ['unlisted identifier', s => { s.profile.terms[0].standard = 'JWT'; }, /pair-unapproved/],
  ['unlisted alias', s => { s.profile.terms[0].aliases = ['艾皮艾']; }, /pair-unapproved/],
  ['no pending review', s => { s.phase = 'recording'; }, /review-inactive/],
  ['missing operation binding', s => { delete s.operationBinding; }, /review-binding-missing/],
]) {
  test('offer denies ' + name, () => {
    const { state, review } = harness();
    change(state);
    assert.throws(() => offerApi(review, state.rawText), error);
  });
}

test('offer checks exact UTF-16 source and replaces only the selected occurrence', () => {
  const rawText = '🎙️ 第一处诶皮艾，第二处诶皮艾，已有 API。';
  const { review } = harness({ rawText });
  const start = rawText.lastIndexOf('诶皮艾');
  for (const offset of [0, 1, start - 1, start + 1, start + 0.5]) {
    assert.throws(() => review.offer(apiTerm.id, offset), /source-mismatch/);
  }
  const offer = review.offer(apiTerm.id, start);
  assert.equal(offer.edit.from, '诶皮艾');
  assert.equal(review.confirm(offer.handle).previewText, '🎙️ 第一处诶皮艾，第二处API，已有 API。');
});

for (const [label, rawText, error] of [
  ['inline code', '请核对 `echo 诶皮艾`。', /protected-source/],
  ['fenced code', '```\necho 诶皮艾\n```', /protected-source/],
  ['path', '请核对 /tmp/诶皮艾。', /protected-source/],
  ['quoted path', '请核对 "/tmp/诶皮艾"。', /protected-source/],
  ['URL', '请核对 https://example.invalid/诶皮艾。', /protected-source/],
  ['command', 'git echo 诶皮艾。', /protected-source/],
  ['flag', '导出 --name=诶皮艾。', /protected-source/],
  ['merged identifier', '请核对诶皮艾.example。', /protected-result/],
  ['merged uppercase and number', '请核对诶皮艾2。', /protected-result/],
  ['adjacent Latin text', '请核对x诶皮艾。', /protected-result/],
  ['introduced file', '请核对诶皮艾.md。', /protected-result/],
  ['introduced email', '请核对诶皮艾@example.com。', /protected-result/],
  ['introduced assignment', '请核对诶皮艾 = value。', /protected-result/],
  ['introduced call', '请核对诶皮艾(value)后发送。', /protected-result/],
]) {
  test('offer denies ' + label, () => {
    const { review } = harness({ rawText });
    assert.throws(() => offerApi(review, rawText), error);
  });
}

test('literal substitution preserves original identifiers, operators, numbers, paths, code and Markdown', () => {
  const rawText = '### API 和 LLM\n先核对诶皮艾，请勿删除 v2.3、０.５、/tmp/config.json 或 `echo a`。';
  const { review } = harness({ rawText });
  const preview = review.confirm(offerApi(review, rawText).handle).previewText;
  assert.equal(preview, '### API 和 LLM\n先核对API，请勿删除 v2.3、０.５、/tmp/config.json 或 `echo a`。');
});

const identityChanges = {
  segmentId: 's2', attemptId: 'a2', documentId: 'doc-2', documentGeneration: 2, documentVersion: 1,
  sequence: 3, targetId: 'target-2', formatIntent: 'quote', sceneId: 'scene-2', locale: 'zh',
};
const staleChanges = [
  ...Object.entries(identityChanges).map(([key, value]) => [key, s => { s.identity[key] = value; }]),
  ['account', s => { s.accountId = 'account-2'; }],
  ['workspace', s => { s.workspaceId = 'workspace-2'; }],
  ['operation', s => { s.operationBinding = 'operation-2'; }],
  ['review ID', s => { s.reviewId = 'review-2'; }],
  ['review epoch after a change away and back', s => { s.reviewEpoch++; }],
  ['configuration', s => { s.configVersion = 'config-2'; }],
  ['policy revision', s => { s.policy.revision = 'policy-2'; }],
  ['project including newly valid policy and term', s => {
    s.identity.projectId = s.policy.projectId = s.profile.terms[0].scopeId = 'project-2';
  }],
  ['profile ID', s => { s.profile.id = 'profile-2'; }],
  ['profile version', s => { s.profile.version = s.identity.profileVersion = '2'; }],
  ['profile content under the same version', s => { s.profile.context = 'different'; }],
  ['term ID', s => { s.profile.terms[0].id = 'different'; }],
  ['term version', s => { s.profile.terms[0].version = '2'; }],
  ['term content under the same version', s => { s.profile.terms[0].source = 'different'; }],
  ['raw text with the same source offset', s => { s.rawText += '后来改过。'; }],
];

for (const [label, change] of staleChanges) {
  test('confirm rejects changed ' + label, () => {
    const { state, review } = harness();
    const { handle } = offerApi(review, state.rawText);
    change(state);
    assert.throws(() => review.confirm(handle), /review-stale/);
    assert.throws(() => review.confirm(handle), /offer-invalid/);
  });
}

for (const phase of ['cancelled', 'dismissed', 'superseded', 'committed']) {
  test('confirm rejects review after ' + phase, () => {
    const { state, review } = harness();
    const { handle } = offerApi(review, state.rawText);
    state.phase = phase;
    assert.throws(() => review.confirm(handle), /review-inactive/);
  });
}

test('confirm rejects an offer when policy is revoked', () => {
  const { state, review } = harness();
  const { handle } = offerApi(review, state.rawText);
  state.policy.enabled = false;
  assert.throws(() => review.confirm(handle), /scope-unapproved/);
});

test('forged, copied, restarted, replaced and invalidated offers cannot confirm', () => {
  const { state, review } = harness();
  const first = offerApi(review, state.rawText);
  const second = offerApi(review, state.rawText);
  assert.throws(() => review.confirm(first.handle), /offer-invalid/);
  assert.throws(() => review.confirm({ ...second.handle }), /offer-invalid/);
  assert.throws(() => createAcronymReview(() => state).confirm(second.handle), /offer-invalid/);
  review.invalidate();
  assert.throws(() => review.confirm(second.handle), /offer-invalid/);
  assert.throws(() => offerApi(review, state.rawText), /review-closed/);
});

test('offer expires at five minutes', () => {
  const { state, review, advance } = harness();
  const { handle } = offerApi(review, state.rawText);
  advance(OFFER_LIFETIME_MS);
  assert.throws(() => review.confirm(handle), /offer-expired/);
  assert.throws(() => review.confirm(handle), /offer-invalid/);
});

test('two confirm clicks yield only one preview and close the review', async () => {
  const { state, review } = harness();
  const { handle } = offerApi(review, state.rawText);
  const attempts = await Promise.allSettled([handle, handle].map(token => Promise.resolve().then(() => review.confirm(token))));
  assert.equal(attempts[0].status, 'fulfilled');
  assert.equal(attempts[0].value.previewText, '请核对API。');
  assert.equal(attempts[1].status, 'rejected');
  assert.match(attempts[1].reason.message, /offer-invalid/);
  assert.throws(() => offerApi(review, state.rawText), /review-closed/);
});
