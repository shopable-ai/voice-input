'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('../../apps/voice-input-mobile/src/refinement/engine');
const { CONTRACT, createTextModelRuntime } = require('../../apps/voice-input-mobile/src/refinement/textModel');
const { cases, terms } = require('./matrix.cjs');

const acronyms = ['ASR', 'LLM', 'API', 'PRD'];
const hints = ['文档', '测试', '配置', '报告', '文稿', '日志', 'example', 'README', '例', '変更'];
const termRows = cases.filter(row => row.standard);
const collisions = cases.flatMap((row, index) => {
  if (!acronyms.includes(row.standard) || row.raw === row.reference) return [];
  const [, alias] = terms.find(([standard]) => standard === row.standard);
  const start = row.raw.indexOf(alias);
  assert.ok(start >= 0);
  assert.equal(row.raw.indexOf(alias, start + 1), -1);
  const end = start + alias.length;
  assert.equal(row.raw.slice(0, start) + row.standard + row.raw.slice(end), row.reference);
  return [{ ...row, index, alias, start, end }];
});

const fixtureTerms = terms.map(([standard, alias], index) => ({
  id: 'term' + index, version: '1', source: 'authored fixture', enabled: true,
  confirmed: true, scope: 'personal', language: 'any', match: 'context', priority: 1,
  standard, aliases: [alias], hints,
}));

function trialInput(row) {
  return {
    rawText: row.raw,
    identity: {
      segmentId: 's' + row.index, attemptId: 'a' + row.index, documentId: 'acronym-repro',
      documentVersion: 0, documentGeneration: 1, sequence: row.index + 1, profileVersion: '1',
      formatIntent: 'h2', locale: row.locale, targetId: null, sceneId: '', projectId: '',
    },
  };
}

function unchangedReview(review, row) {
  assert.equal(review.rawText, row.raw);
  assert.equal(review.localText, row.raw);
  assert.equal(review.suggestionText, null);
  assert.equal(review.finalText, null);
  assert.equal(review.renderedText, null);
  assert.deepEqual(review.localChanges, []);
  assert.deepEqual(review.aiChanges, []);
  assert.equal(review.productionEnabled, false);
}

async function reproduceRow(row) {
  const input = trialInput(row);
  const profile = { id: 'acronym-repro', version: '1', preset: 'dictionary', terms: fixtureTerms, context: row.context };
  const original = await engine.refine(input, profile);
  unchangedReview(original, row);
  assert.equal(original.modelCalls, 0);
  assert.equal(original.error, null);
  assert.ok(['needs-review', 'local-ready'].includes(original.status));

  // Isolate S2 from the hint filter using real neighboring text. This is a
  // diagnostic profile, since the benchmark hints only trigger on 36 rows.
  const neighbor = row.raw.slice(0, row.start).trim() || row.raw.slice(row.end).trim();
  assert.ok(neighbor && neighbor !== row.alias);
  const entry = fixtureTerms.find(term => term.standard === row.standard);
  const forced = await engine.refine(input, { ...profile, terms: [{ ...entry, hints: [neighbor] }] });
  unchangedReview(forced, row);
  assert.equal(forced.status, 'needs-review');
  assert.equal(forced.error, null);
  assert.equal(forced.modelCalls, 0);
  assert.deepEqual(forced.uncertain, [{
    start: row.start, end: row.end, text: row.alias, reason: 'protected-boundary', source: 'S2',
  }]);

  // Test S3 independently. Leaving S2 on would stop at local-uncertainty
  // before the real response validator receives the reference edit.
  const aiProfile = { ...profile, preset: 'custom', s2: false, s3: true, s4: false };
  const service = {
    location: 'local', endpoint: 'https://acronym-repro.invalid/v1/chat/completions',
    modelId: 'acronym-repro-fixture', contractId: CONTRACT, auth: 'none',
  };
  let fixtureReplies = 0;
  const runtime = createTextModelRuntime({
    deployments: [{
      id: 'fixture', revision: '1', credentialRevision: 'none', evidenceRef: 'acronym-repro.cjs',
      dataPolicy: 'In-process synthetic fixture', service,
    }],
    transport: { async request({ body }) {
      fixtureReplies++;
      const request = JSON.parse(JSON.parse(body).messages[1].content);
      const edit = {
        start: row.start, end: row.end, from: row.alias, to: row.standard,
        kind: 'recognition', reason: 'injected exact reference edit',
      };
      const text = request.data.inputText;
      assert.equal(text, row.raw);
      assert.equal(text.slice(edit.start, edit.end), edit.from);
      assert.equal(text.slice(0, edit.start) + edit.to + text.slice(edit.end), row.reference);
      const content = JSON.stringify({ schema: request.schema, identity: request.identity, edits: [edit], uncertain: [] });
      return { status: 200, contentType: 'application/json', body: JSON.stringify({
        model: service.modelId, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
      }) };
    } },
  });
  const ticket = runtime.authorize({
    ...input, service, profile: aiProfile, approved: true, purpose: 'text-refinement-trial',
  });
  const ai = await engine.refine(input, aiProfile, ticket.options);
  unchangedReview(ai, row);
  assert.equal(fixtureReplies, 1);
  assert.equal(ai.modelCalls, 1);
  assert.equal(ticket.diagnostics().phase, 'response-received');
  assert.equal(ai.status, 'needs-review');
  assert.equal(ai.error, 'protected-result');
  assert.throws(() => engine.choose(ai, 'suggestion', textOnly), /suggestion-unavailable/);
  assert.equal(engine.choose(ai, 'raw', textOnly).finalText, row.raw);
  assert.equal(engine.choose(ai, 'local', textOnly).finalText, row.raw);

  // Exercise the real selector route with S2 on and the original hints.
  let selectorCalls = 0;
  const selector = await engine.refine(input, { ...profile, preset: 'clean' }, { async decide(request) {
    selectorCalls++;
    assert.equal(request.text, row.raw);
    assert.deepEqual(request.candidates, []);
    return 0;
  } });
  unchangedReview(selector, row);
  const hintMatched = original.uncertain.length > 0;
  assert.equal(selectorCalls, hintMatched ? 0 : 1);
  assert.equal(selector.modelCalls, selectorCalls);
  assert.equal(selector.status, hintMatched ? 'needs-review' : 'model-kept');
  assert.equal(selector.error, hintMatched ? 'local-uncertainty' : null);

  return {
    segment: input.identity.segmentId, acronym: row.standard, locale: row.locale,
    raw: row.raw, reference: row.reference, span: [row.start, row.end],
    dictionary: original.uncertain[0]?.reason ?? original.status,
    dictionaryWithNeighbor: forced.uncertain[0].reason,
    injectedProvider: ai.error, fixtureReplies,
    selector: hintMatched ? selector.error : 'empty-candidate-list',
  };
}

function textOnly(_base, _format, text) { return text; }

function savedRun(file) {
  const rows = fs.readFileSync(path.join(__dirname, file), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, cases.length);
  const accepted = ({ review }) => review.status === 'suggestion-ready' ? review.suggestionText : review.localText;
  rows.forEach(({ rawText, reference, review }, index) => {
    assert.equal(review.identity.segmentId, 's' + index);
    assert.equal(rawText, cases[index].raw);
    assert.equal(reference, cases[index].reference);
  });
  const collisionRows = collisions.map(({ index }) => rows[index]);
  // Keep the original measure.py substring metric alongside exact row matches.
  const references = rows.flatMap(row => terms.filter(([standard]) => row.reference.includes(standard))
    .map(([standard]) => ({ standard, text: accepted(row) })));
  assert.equal(references.length, termRows.length);
  assert.equal(rows.filter(row => row.envelope).length, rows.reduce((total, row) => total + row.review.modelCalls, 0));
  return {
    file,
    termHits: references.filter(({ standard, text }) => text.includes(standard)).length,
    termRows: references.length,
    exactTermRows: rows.filter((row, index) => cases[index].standard && accepted(row) === row.reference).length,
    modelCalls: rows.reduce((total, row) => total + row.review.modelCalls, 0),
    collisionExact: collisionRows.filter(row => accepted(row) === row.reference).length,
    collisionTermHits: collisions.filter(({ index, standard }) => accepted(rows[index]).includes(standard)).length,
    collisionModelCalls: collisionRows.reduce((total, row) => total + row.review.modelCalls, 0),
    collisionAcceptedSuggestions: collisionRows.filter(row => row.review.status === 'suggestion-ready').length,
    collisionProtectedResult: collisionRows.filter(row => row.review.error === 'protected-result').length,
  };
}

async function main() {
  assert.equal(cases.length, 216);
  assert.equal(termRows.length, 176);
  assert.equal(collisions.length, 48);
  const results = [];
  for (const row of collisions) results.push(await reproduceRow(row));
  const counts = Object.fromEntries(acronyms.map(acronym => [
    acronym, results.filter(row => row.acronym === acronym).length,
  ]));
  assert.deepEqual(counts, { ASR: 12, LLM: 12, API: 12, PRD: 12 });
  const originalHintHits = results.filter(row => row.dictionary === 'protected-boundary').length;
  assert.equal(originalHintHits, 36);
  assert.equal(results.filter(row => row.dictionary === 'local-ready').length, 12);

  const savedRuns = ['minicpm-choice-matrix.jsonl', 'qwen2b-choice-matrix.jsonl', '4k-canonical.jsonl'].map(savedRun);
  for (const run of savedRuns) {
    assert.equal(run.collisionExact, 0);
    assert.equal(run.collisionTermHits, 0);
  }
  for (const run of savedRuns.slice(0, 2)) {
    assert.equal(run.termHits, 128);
    assert.equal(run.exactTermRows, 128);
    assert.equal(run.collisionModelCalls, 0);
  }

  if (process.argv.includes('--rows')) {
    for (const result of results) console.log(JSON.stringify(result));
    return;
  }
  const ceiling = termRows.length - results.length;
  const targetRows = Math.ceil(termRows.length * 0.95);
  console.log(JSON.stringify({
    matrixRows: cases.length, termRows: termRows.length, collisionRows: results.length, counts,
    dictionaryOriginalHints: { protectedBoundary: originalHintHits, noCandidate: results.length - originalHintHits },
    dictionaryForcedMatchProtectedBoundary: results.length,
    providerFixtureProtectedResult: results.length,
    selectorLocalUncertainty: results.filter(row => row.selector === 'local-uncertainty').length,
    selectorEmptyCandidateLists: results.filter(row => row.selector === 'empty-candidate-list').length,
    actualModelLoads: 0, actualModelCalls: 0,
    exactReferenceCeiling: ceiling, exactReferenceCeilingPercent: Number((100 * ceiling / termRows.length).toFixed(2)),
    targetPercent: 95, targetRows, shortfallAtCeiling: targetRows - ceiling,
    savedRuns,
  }, null, 2));
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { collisions, fixtureTerms, reproduceRow, trialInput };
