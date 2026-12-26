'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { Socket } = require('node:net');

const root = resolve(__dirname, '../../../../..');
const archived = 'apps/voice-input-mobile/evidence/qwen-final-2026-12-05/quality/';
const wav = 'apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/';
const fixtures = 'docs/voice-input-refinement/';
const gateway = 'services/voice-input-text-gateway/';
const mobile = 'apps/voice-input-mobile/src/refinement/';
const manifestPath = join(__dirname, 'manifest.json');
const rowsPath = join(__dirname, 'rows.jsonl');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => readFileSync(join(root, path));
const json = path => JSON.parse(read(path));
const load = path => require(join(root, path));
const model = 'qwen2.5:1.5b';
const allowed = ['recognition', 'filler', 'repetition', 'self-correction', 'punctuation'];
const alias = { standard: 'Markdown', aliases: ['mark down'], hints: ['文档', '格式'], language: 'any' };
const arms = ['A0', 'A1', 'B', 'C'];
const budgetMs = 2400;
const modelDigest = '65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b';
const systemHash = 'cd05dbdae4a37e0776b61cff6e3670e0d0dc2ce241469317843140009988ea6b';
const fixedSources = {
  [wav + 'digital-release.json']: '957240a0bae7529276feffbdb294396293e12faf31ce11e4ffc39b240ee171b5',
  [fixtures + 'holdout-fixtures.cjs']: '3d0d5c36d4f0477456ecdbffa25a0d0fb298c03e514620dc98c9635e3003f669',
  [fixtures + 'natural-speech-ascend-asr.jsonl']: '1df7d2e4b208ba206a3a82932109d0c112452728c99d46c7c626fc4eaa626a80',
  [fixtures + 'natural-speech-ascend.json']: '9f727edef75750df82b28b87c43673919777d22072a9e5050dbd7ffc52ed237f',
  [gateway + 'gateway.cjs']: 'c672ed6e51df594b742e40fd1bdc2f2a4a4312af7f707f3959681c1c11763522',
  [mobile + 'engine.js']: 'a418fd689071f82b9c762d219769cebbbbb58dea925bce433137173633e92dbb',
  [archived + 'development-repeat.json']: '6446bc785fafb256d65f886bbbdce214d0a66b2444f0081ca58eeb82df465a85',
  [archived + 'holdout-results.json']: '5261102eb281ec64404e573407158fbef8c4e777fea08512324f2459801ae54c',
  [archived + 'holdout.json']: '7dcb2ea36930d8dfda7d19c1db9296369b21e96c0a491b4d195721eef20325df',
  [archived + 'historical.json']: '47100bf4639195132cb12cd5d2b9dcb871ede352cc3320659894c25fa86b009d',
  [archived + 'negative-controls.json']: '5a0cd98969312db62be02941a150520da6d97e16c342c6dfa27edb9a326482ef',
};

// Load the gateway only after installing unconditional network guards. A guard
// violation is rethrown even if refine catches it as an upstream failure.
let pending = null;
let guardFailure = null;
let intercepted = 0;
function rejectNetwork(error) {
  guardFailure ??= error;
  throw error;
}
Socket.prototype.connect = () => rejectNetwork(Error('unexpected socket connection'));
globalThis.fetch = async (endpoint, init) => {
  try {
    assert(pending, 'unexpected fetch outside replay');
    assert.equal(pending.wire, null, 'multiple fetches for a single request');
    assert.equal(endpoint, 'http://127.0.0.1:11436/api/generate');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(init.headers, { 'content-type': 'application/json' });
    const body = JSON.parse(init.body);
    const prompt = JSON.parse(body.prompt);
    assert.equal(body.model, model);
    assert.deepEqual(Object.keys(prompt).sort(), ['candidates', 'text']);
    assert.equal(prompt.text, pending.raw);
    assert(prompt.candidates.length > 0, 'empty menu should skip model');
    for (const edit of prompt.candidates) {
      assert.deepEqual(Object.keys(edit).sort(), ['end', 'from', 'id', 'start', 'to']);
      assert.equal(prompt.text.slice(edit.start, edit.end), edit.from);
    }
    const choices = [0, ...prompt.candidates.map(edit => edit.id)];
    assert.deepEqual(body.format.properties.choice.enum, choices);
    assert(choices.includes(pending.choice));
    pending.wire = { candidates: prompt.candidates, systemSha: sha(body.system), options: body.options };
    intercepted++;
    return Response.json({ model, done: true, done_reason: 'stop', total_duration: 0,
      load_duration: 0, response: JSON.stringify({ choice: pending.choice }) });
  } catch (error) {
    return rejectNetwork(error);
  }
};

for (const [path, expected] of Object.entries(fixedSources)) assert.equal(sha(read(path)), expected, path);
const engine = load(mobile + 'engine.js');
const { clientRequest, runModel } = load(gateway + 'gateway.cjs');

// D and U have recorded ASR. H and T are author-written ASR text fixtures.
const controls = [
  ['P1', '请用mark down格式记录本次部署。'],
  ['P2', '🧪请把mark down文档交给李明，别动 12.5%。'],
  ['N1', '请在文档里照录英语短语 mark down。'],
  ['N2', '文档示例写的是 please mark down the price。'],
  ['N3', '文档里的命令是 \x60mark down\x60。'],
  ['N4', '打开 "/tmp/mark down.md" 文档。'],
  ['N5', '把部署说明放到ts文档里，先别覆盖源文件。'],
  ['N6', '请把k down文档放到首页。'],
  ['N7', '请同事马克当读这份文档。'],
  ['N8', '原文件和源文件都在，先别覆盖。'],
  ['N9', 'mark down the price.'],
  ['N10', '先保留remark downlink文档。'],
];
const digital = json(wav + 'digital-release.json');
const historical = json(archived + 'historical.json').cohorts['digital-release'].rows;
const ascend = json(fixtures + 'natural-speech-ascend.json');
const decodedAscend = read(fixtures + 'natural-speech-ascend-asr.jsonl').toString('utf8').trimEnd().split('\n').map(line => JSON.parse(line));
const digitalTerms = { S1: ['k down', 'Markdown'], S4: ['ts', 'Kubernetes'],
  S6: ['mark down', 'Markdown'], S7: ['马克当', 'Markdown'] };
const ascendRawTerms = { '01124': ['r'], '01129': ['a set'], '01130': ['cleaning'], '01131': ['l', 'zation'],
  '01132': ['ation'], '01136': ['package'], '01140': ['prediction'] };

function span(text, token, start = text.indexOf(token)) {
  assert(start >= 0 && text.slice(start, start + token.length) === token, JSON.stringify({ text, token, start }));
  return { start, end: start + token.length };
}
function term(raw, reference, from, standard, start) {
  return { from, standard, rawSpan: from === null ? null : span(raw, from, start), refSpan: span(reference, standard) };
}
function differenceSlice(from, to) {
  const prefix = [...from].findIndex((character, i) => character !== [...to][i]);
  assert(prefix >= 0);
  let end = from.length;
  const start = [...from].slice(0, prefix).join('').length;
  while (end > start && from[end - 1] === to[to.length - (from.length - end) - 1]) end--;
  return { start, end };
}
function explicitFields(id, raw) {
  const fields = [];
  const add = (kind, text) => fields.push({ ...span(raw, text), kind, text });
  for (const match of raw.matchAll(/「[^」]+」|“[^”]+”|"[^"\n]+"/gu)) {
    fields.push({ ...span(raw, match[0], match.index), kind: 'annotated-quotation', text: match[0] });
  }
  if (id === 'D:S4' || id === 'T:N5' || id === 'T:N8') add('annotated-negation', '别覆盖');
  if (id === 'D:S5') { add('annotated-number', '三点二十分'); add('annotated-negation', '不要发到群里'); }
  if (id === 'D:S6') add('annotated-negation', '不要移动');
  if (id === 'T:P2') { add('annotated-person', '李明'); add('annotated-negation', '别动'); }
  return fields;
}
function freezeRows() {
  assert.deepEqual(digital.map(row => row.id), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7']);
  assert.equal(decodedAscend.length, 7);
  const inputs = [
    ...digital.map(({ id, reference, trace }) => {
      const posts = trace.models.filter(post => post.method === 'POST');
      assert.equal(posts.length, 1, id);
      const { raw } = posts[0];
      return { id: 'D:' + id, raw, reference, terms: digitalTerms[id] ? [term(raw, reference, ...digitalTerms[id])] : [] };
    }),
    ...load(fixtures + 'holdout-fixtures.cjs').map(({ id, raw, reference, target, category }) => {
      const changed = raw !== reference;
      const from = changed ? raw.slice(differenceSlice(raw, reference).start, differenceSlice(raw, reference).end) : target;
      return { id: 'H:' + id, raw, reference, category, terms: target ? [term(raw, reference, from, target)] : [] };
    }),
    ...decodedAscend.map(({ id, raw, reference, audio_sha256, asr_revision }) => {
      const sample = ascend.samples.find(row => row.id === id);
      assert.equal(sample.reference, reference, id);
      assert.equal(sample.sha256, audio_sha256, id);
      return { id: 'U:' + id, raw, reference, audioSha256: audio_sha256, asrRevision: asr_revision,
        terms: sample.technical_terms.map((standard, i) => {
          const from = ascendRawTerms[id][i];
          const start = id === '01131' && i === 0 ? '然后再建一个'.length : undefined;
          return term(raw, reference, from, standard, start);
        }) };
    }),
    ...controls.map(([id, raw]) => {
      const reference = id.startsWith('P') ? raw.replace('mark down', 'Markdown') : raw;
      return { id: 'T:' + id, raw, reference, terms: reference === raw ? [] : [term(raw, reference, 'mark down', 'Markdown')] };
    }),
  ];
  assert.equal(inputs.length, 75);
  const holdout = inputs.filter(row => row.id.startsWith('H:'));
  assert.equal(new Set(holdout.map(row => row.raw)).size, 44);
  assert.deepEqual(['D', 'H', 'U', 'T'].map(layer => inputs.filter(row => row.id.startsWith(layer + ':') && row.raw === row.reference).length), [2, 30, 0, 10]);
  assert(inputs.every(row => !row.raw.includes('\n')));
  return inputs.map(row => ({ ...row, rawSha256: sha(row.raw), referenceSha256: sha(row.reference),
    protected: [...engine.protectedSpans(row.raw), ...explicitFields(row.id, row.raw)] }));
}
function freezeManifest() {
  return {
    protocol: 1,
    runnerSha256: sha(readFileSync(__filename)),
    node: process.versions.node,
    historicalPython: '3.14.3',
    allowed, budgetMs, alias, model, modelDigest, systemHash,
    sources: { ...fixedSources, ...Object.fromEntries([gateway + 'gateway.test.cjs', mobile + 'automaticRefinement.ts',
      mobile + 'textModel.js', wav + 'score.py', 'docs/research/voice-input/qwen-asr-correction-gaps.zh-CN.md'].map(path => [path, sha(read(path))])) },
    provenance: { D: 'TTS fixed WAV injected digitally into the historic real ASR run; S6 is a development hypothesis case',
      H: '49 authored strings, 44 distinct raw strings; category and context used by scoring only (context never replayed)',
      U: { description: 'Frozen filtered ASCEND official test-derived offline ASR. No new decoding or live speech.',
        attribution: 'Holy Lovenia et al., HKUST CAiRE', license: ascend.license, revision: ascend.revision,
        sourceSha256: ascend.source_sha256, session: ascend.session_id, speaker: ascend.original_speaker_id },
      T: '12 authored ASR strings from the next-round prompt; P positive and N negative' },
    protection: 'Engine spans plus frozen explicit quotations, numeric/negation segments and the P2 name. Unquoted N1/N2, intentional repetitions and the N7 name are semantic controls scored separately from structural protection.',
    evidence: { orders: ['D:S1–S7 / H file order / U JSONL order / T:P1,P2,N1–N10',
      'all first passes A0,A1,B,C before B,C individual candidate IDs ascending'],
      fourArms: ['raw', 'S2 baseline dictionary', 'current gateway with injected choice', 'gateway plus one fixture alias with injected choice'],
      sameMenuControl: 'first numbered candidate else keep; exact archived baseline menu and prompt independently checked; frozen before replay',
      historicalOnly: 'D original release for the original readback, archived baseline inference for the same-menu estimate. No alias model calls.',
      command: 'node docs/research/voice-input/experiments/markdown-alias/replay.cjs --verify' },
    rows: freezeRows(),
  };
}

function editKey({ start, end, from, to }) {
  return JSON.stringify([start, end, from, to]);
}
function applyEdits(raw, edits) {
  let end = 0;
  let output = '';
  for (const edit of edits) {
    assert(edit.start >= end && edit.start < edit.end && raw.slice(edit.start, edit.end) === edit.from);
    output += raw.slice(end, edit.start) + edit.to;
    end = edit.end;
  }
  return output + raw.slice(end);
}
function request(row, terms) {
  const identity = { segmentId: row.id, attemptId: 'fixture-' + row.id, profileVersion: '1' };
  return clientRequest(Buffer.from(JSON.stringify({ model, stream: false, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: 'Choose a structured edit.' }, { role: 'user', content: JSON.stringify({
      schema: 'voice-input.refinement.edits.v1', identity,
      data: { inputText: row.raw, allowed, context: '', userHint: '', locale: 'mixed', formatIntent: 'plain', terms },
    }) }] })));
}
async function dictionary(row) {
  const input = request(row, []);
  const profile = { id: 'dictionary', version: '1', preset: 'dictionary', terms: input.terms };
  const identity = { ...input.identity, documentId: 'fixture', sequence: 0, documentVersion: 0,
    documentGeneration: 0, targetId: null, locale: 'mixed', formatIntent: 'plain' };
  const review = await engine.refine({ rawText: row.raw, identity }, profile);
  assert.equal(review.modelCalls, 0);
  return { mode: 'S2', final: review.localText, edits: review.localChanges, reason: review.status, uncertain: review.uncertain };
}
function sourceOf(candidate, review, requestTerms, fixtureTermCount, edits) {
  const matches = review.localChanges.filter(edit => editKey(edit) === editKey(candidate));
  if (matches.length === 1) {
    const localSource = matches[0].source;
    const term = requestTerms.find(({ id, version }) => id + '@' + version === localSource);
    assert(term);
    const selected = { kind: 'associated-S2-term', entry: Number(term.id.slice(5)) < fixtureTermCount ? 'experiment' : 'built-in',
      termId: term.id, standard: term.standard, scope: term.scope, priority: term.priority };
    const competitors = requestTerms.filter(other => other.id !== term.id && other.aliases.includes(candidate.from));
    if (competitors.length) selected.sameRangeCompetitors = competitors.map(({ id, scope, priority, standard }) => ({ id, scope, priority, standard }));
    return selected;
  }
  if (matches.length > 1) return { kind: 'unknown' };
  const applied = edits.find(edit => editKey(edit) === editKey(candidate));
  const rule = applied?.reason ?? (candidate.to === '' ? 'separated-filler' : 'clause-start-stutter');
  return { kind: rule };
}
async function selector(row, arm, choice) {
  const terms = arm === 'C' ? [alias] : [];
  const input = request(row, terms);
  let decisionInput = null;
  let review = null;
  const observingEngine = { ...engine, async refine(snapshot, profile, options) {
    const observe = options.decide ? { ...options, decide(data, signal) {
      decisionInput = data;
      return options.decide(data, signal);
    } } : options;
    review = await engine.refine(snapshot, profile, observe);
    return review;
  } };
  assert.equal(pending, null);
  const event = {};
  const attempt = { raw: row.raw, choice, wire: null };
  pending = attempt;
  try {
    const reply = await runModel(input, AbortSignal.timeout(budgetMs), event, observingEngine, { focusedVoice: true });
    if (guardFailure) throw guardFailure;
    const body = JSON.parse(reply.choices[0].message.content);
    assert.equal(body.schema, 'voice-input.refinement.edits.v1');
    assert.deepEqual(body.identity, input.identity);
    assert.deepEqual(body.uncertain, []);
    const wire = attempt.wire;
    if (decisionInput && wire) assert.deepEqual(decisionInput.candidates, wire.candidates);
    if (decisionInput && !wire) assert.deepEqual(decisionInput.candidates, []);
    if (wire && choice === 0) assert.deepEqual(body.edits, [], 'choice zero must keep identity and emit no edits');
    const menu = (wire?.candidates ?? decisionInput?.candidates)?.map(item => ({ ...item,
      source: wire && !decisionInput ? { kind: 'explicit-self-correction' } : sourceOf(item, review, input.terms, terms.length, body.edits),
    })) ?? null;
    const reason = wire ? (choice === 0 ? 'injected-choice-zero' : 'injected-selected') :
      (decisionInput ? 'no-candidate' : review.error ?? review.status);
    return { mode: 'injected-memory', menu, wire, choice: wire ? choice : null, reason, final: applyEdits(row.raw, body.edits),
      edits: body.edits, responseIdentity: body.identity, review: { status: review.status, error: review.error,
        localChanges: review.localChanges, uncertain: review.uncertain }, timings: null };
  } finally {
    pending = null;
    if (guardFailure) throw guardFailure;
  }
}

// Diagonal, delete, insert is the frozen tie order. Keep output coordinates
// for each reference code point so edits before a target do not shift its score.
function align(reference, output) {
  const ref = [...reference];
  const out = [...output];
  const cost = Array.from({ length: ref.length + 1 }, () => new Uint16Array(out.length + 1));
  for (let i = 0; i <= ref.length; i++) cost[i][0] = i;
  for (let j = 0; j <= out.length; j++) cost[0][j] = j;
  for (let i = 1; i <= ref.length; i++) {
    for (let j = 1; j <= out.length; j++) {
      cost[i][j] = Math.min(cost[i - 1][j - 1] + Number(ref[i - 1] !== out[j - 1]), cost[i - 1][j] + 1, cost[i][j - 1] + 1);
    }
  }
  const mapping = Array(ref.length).fill(null);
  let i = ref.length;
  let j = out.length;
  while (i || j) {
    if (i && j && cost[i][j] === cost[i - 1][j - 1] + Number(ref[i - 1] !== out[j - 1])) mapping[--i] = --j;
    else if (i && cost[i][j] === cost[i - 1][j] + 1) i--;
    else j--;
  }
  return { errors: cost[ref.length][out.length], denominator: ref.length, mapping, out };
}
function termHit(reference, { mapping, out }, { refSpan, standard }) {
  const start = [...reference.slice(0, refSpan.start)].length;
  const end = [...reference.slice(0, refSpan.end)].length;
  const slots = mapping.slice(start, end);
  const at = slots[0];
  if (at === null || !slots.every((position, index) => position === at + index)) return false;
  const word = c => c !== undefined && /[A-Za-z0-9_]/u.test(c);
  return !word(out[at - 1]) && !word(out[at + slots.length]) && out.slice(at, at + slots.length).join('') === standard;
}
function score(row, output) {
  const alignment = align(row.reference, output);
  return { cerErrors: alignment.errors, cerReference: alignment.denominator, exact: row.reference === output,
    incorrectOriginalChanged: row.reference === row.raw && output !== row.raw,
    terms: row.terms.map(item => termHit(row.reference, alignment, item)) };
}
function protect(row, result) {
  const ordered = (result.edits ?? []).slice().sort((left, right) => left.start - right.start);
  return row.protected.map(field => {
    let delta = 0;
    let translated = null;
    const overlapping = ordered.find(edit => edit.start < field.end && field.start < edit.end);
    if (!overlapping) {
      for (const edit of ordered) {
        if (edit.end <= field.start) delta += edit.to.length - edit.from.length;
      }
      translated = { start: field.start + delta, end: field.end + delta };
    } else {
      const { mapping, out } = align(row.raw, result.final);
      const slots = mapping.slice([...row.raw.slice(0, field.start)].length, [...row.raw.slice(0, field.end)].length);
      const first = slots[0];
      if (first !== null && slots.every((position, index) => position === first + index)) {
        translated = { start: out.slice(0, first).join('').length, end: out.slice(0, first + slots.length).join('').length };
      }
    }
    return { kind: field.kind, start: field.start, end: field.end, text: field.text, translated,
      intact: translated !== null && result.final.slice(translated.start, translated.end) === field.text };
  });
}
function withScore(row, result) {
  return { ...result, score: score(row, result.final), protected: protect(row, result) };
}
function available(menu, item) {
  if (!item.rawSpan) return false;
  return (menu ?? []).some(edit => editKey(edit) === editKey({ ...item.rawSpan, from: item.from, to: item.standard }));
}

function historicalReadback(row) {
  if (!row.id.startsWith('D:')) return null;
  const old = historical.find(sample => sample.sampleId === row.id.slice(2));
  assert.equal(old.rawAsrFinal, row.raw);
  assert.equal(old.reference, row.reference);
  return withScore(row, { mode: 'original-archived-fixed-wav', reason: old.model.payloadDecision,
    final: old.finalWritten, menu: null, choice: null, edits: old.model.returnedEditsUtf16,
    modelPosts: old.model.clientPosts, realInferences: old.model.ollamaInferences, delivery: old.delivery, timings: old.latencyMs,
    source: archived + 'historical.json#/cohorts/digital-release/rows/' + historical.indexOf(old) });
}

async function replay(manifest) {
  const rows = [];
  const selected = new Map();
  for (const row of manifest.rows) {
    for (const arm of arms) {
      const result = arm === 'A0' ? { mode: 'raw', final: row.raw, edits: [] } :
        arm === 'A1' ? await dictionary(row) : await selector(row, arm, 0);
      const record = { id: row.id, layer: row.id[0], arm, status: 'complete', raw: row.raw, reference: row.reference,
        first: withScore(row, result), forced: [], realDecision: null, timings: null };
      if (arm === 'B') record.historicalReadback = historicalReadback(row);
      rows.push(record);
      if (arm === 'B' || arm === 'C') selected.set(row.id + ':' + arm, record);
    }
  }
  let hardStop = null;
  for (const row of manifest.rows) {
    for (const arm of ['B', 'C']) {
      const record = selected.get(row.id + ':' + arm);
      for (const candidate of record.first.menu ?? []) {
        if (hardStop) {
          record.status = 'partial';
          record.forced.push({ candidate: candidate.id, status: 'not-run', reason: hardStop, final: null });
          continue;
        }
        const result = withScore(row, await selector(row, arm, candidate.id));
        assert.deepEqual(result.wire, record.first.wire);
        assert.equal(result.choice, candidate.id);
        assert.equal(result.edits.length, 1);
        assert.equal(editKey(result.edits[0]), editKey(candidate));
        record.forced.push({ candidate: candidate.id, status: 'complete', ...result });
        if (result.protected.some(field => !field.intact)) hardStop = { id: row.id, arm, candidate: candidate.id, reason: 'protected-field-damage' };
      }
    }
  }
  assert.equal(rows.length, 300);
  return { rows, hardStop };
}

function ratio(num, den) {
  return den ? num + '/' + den : 'N/A';
}
function aggregate(annotated) {
  const count = predicate => annotated.filter(predicate).length;
  const sum = project => annotated.reduce((total, pair) => total + project(pair), 0);
  return {
    cer: ratio(sum(({ result }) => result.score.cerErrors), sum(({ result }) => result.score.cerReference)),
    repaired: ratio(count(({ row, result }) => row.raw !== row.reference && result.score.exact), count(({ row }) => row.raw !== row.reference)),
    exact: ratio(count(({ result }) => result.score.exact), annotated.length),
    wrongChanges: ratio(count(({ result }) => result.score.incorrectOriginalChanged), count(({ row }) => row.raw === row.reference)),
    termHits: ratio(sum(({ result }) => result.score.terms.filter(Boolean).length), sum(({ result }) => result.score.terms.length)),
    protected: ratio(sum(({ result }) => (result.protected ?? []).filter(field => !field.intact).length),
      sum(({ result }) => (result.protected ?? []).length)),
  };
}
function summarize(manifest, { rows, hardStop }) {
  const byId = new Map(manifest.rows.map(row => [row.id, row]));
  const baseline = new Map(rows.filter(row => row.arm === 'B').map(row => [row.id, row]));
  const experimental = new Map(rows.filter(row => row.arm === 'C').map(row => [row.id, row]));
  const changes = [...experimental].map(([id, record]) => {
    const prior = baseline.get(id).first.menu ?? [];
    const next = record.first.menu ?? [];
    return { id, added: next.filter(edit => !prior.some(old => editKey(old) === editKey(edit))),
      removed: prior.filter(edit => !next.some(item => editKey(item) === editKey(edit))) };
  }).filter(({ added, removed }) => added.length || removed.length);
  const layers = {};
  for (const layer of ['D', 'H', 'U', 'T', 'all']) {
    layers[layer] = {};
    for (const arm of arms) {
      const records = rows.filter(row => (layer === 'all' || layer === row.layer) && row.arm === arm);
      const report = aggregate(records.map(record => ({ row: byId.get(record.id), result: record.first })));
      report.rawRetained = ratio(records.filter(record => record.first.final === record.raw).length, records.length);
      if (arm === 'B' || arm === 'C') {
        let target = 0;
        let hits = 0;
        let oldHits = 0;
        let lostHits = 0;
        for (const record of records) {
          for (const item of byId.get(record.id).terms) {
            if (item.from === item.standard) continue;
            target++;
            const hit = available(record.first.menu, item);
            const prev = available(baseline.get(record.id).first.menu, item);
            if (hit) hits++;
            if (prev) oldHits++;
            if (prev && !hit) lostHits++;
          }
        }
        report.menuRecall = ratio(hits, target);
        report.baselineRecallLost = ratio(lostHits, oldHits);
        report.choiceZero = ratio(records.filter(record => record.first.choice === 0).length,
          records.filter(record => record.first.wire).length);
        report.firstReason = {};
        for (const record of records) report.firstReason[record.first.reason] = (report.firstReason[record.first.reason] ?? 0) + 1;
        const key = (row, field) => JSON.stringify([row.id, field.start, field.end, field.kind]);
        const tested = new Set();
        const damaged = new Set();
        let planned = 0;
        let testedBranches = 0;
        let exposed = 0;
        let expectedExposures = 0;
        let damagedExposures = 0;
        const expectedFields = new Set();
        for (const record of records) {
          planned += record.first.menu?.length ?? 0;
          for (const branch of record.forced) {
            const expected = byId.get(record.id).protected;
            expectedExposures += expected.length;
            expected.forEach(field => expectedFields.add(key(record, field)));
            if (branch.status !== 'complete') continue;
            testedBranches++;
            for (const field of branch.protected) {
              const id = key(record, field);
              tested.add(id);
              exposed++;
              if (!field.intact) { damaged.add(id); damagedExposures++; }
            }
          }
        }
        report.forced = { branches: ratio(testedBranches, planned), distinctDamage: ratio(damaged.size, tested.size),
          distinctCoverage: ratio(tested.size, expectedFields.size), exposuresDamage: ratio(damagedExposures, exposed),
          exposuresCoverage: ratio(exposed, expectedExposures) };
      }
      layers[layer][arm] = report;
    }
  }
  const target = ['D:S6', 'T:P1', 'T:P2'];
  const english = ['T:N1', 'T:N2'];
  const newValidated = target.filter(id => {
    const record = experimental.get(id);
    const items = byId.get(id).terms;
    return items.some(item => !available(baseline.get(id).first.menu, item) && record.forced.some(branch =>
      branch.status === 'complete' && available([record.first.menu.find(edit => branch.candidate === edit.id)], item)));
  });
  const englishFalseOffers = changes.filter(change => english.includes(change.id) && change.added.length).map(change => change.id);
  const negativeExtraOffers = changes.filter(change => /^T:N(?:[3-9]|10)$/u.test(change.id) && change.added.length).map(change => change.id);
  const gate = { newValidated, englishFalseOffers, negativeExtraOffers, decision: hardStop || englishFalseOffers.length ||
    newValidated.length !== target.length || negativeExtraOffers.length ? 'reject-alias' : 'eligible-for-independent-blind-test-only' };
  return { layers, gate, changes, hardStop, originalWav: aggregate(rows.filter(record => record.historicalReadback).map(record => ({
    row: byId.get(record.id), result: record.historicalReadback,
  }))) };
}

async function archivedSameMenuComparison(rows) {
  const sources = [
    { file: 'development-repeat.json', scoredGroups: ['development'] },
    { file: 'holdout-results.json', scoredGroups: ['holdout'] },
  ];
  const evidence = [];
  for (const { file, scoredGroups } of sources) {
    const archive = json(archived + file);
    assert.equal(archive.sourceHashes.baseline, fixedSources[gateway + 'gateway.cjs']);
    assert.equal(archive.instance.digest, modelDigest);
    assert.equal(archive.instance.model, model);
    for (const [index, old] of archive.rows.entries()) {
      if (old.arm !== 'baseline' || !scoredGroups.includes(old.group)) continue;
      const parsed = await selector(old, 'B', 0);
      const archivedInference = old.inferences[0] ?? null;
      assert.equal(old.inferences.length, parsed.wire === null ? 0 : 1, old.id);
      assert.equal(old.clientPosts, 1, old.id);
      assert.equal(old.postStatus, 200, old.id);
      let choice = null;
      if (archivedInference) {
        assert.equal(archivedInference.model, model);
        assert.equal(archivedInference.completed, true);
        assert.deepEqual(parsed.wire, { candidates: archivedInference.candidates, systemSha: archivedInference.systemSha,
          options: archivedInference.options }, old.id);
        assert.equal(sha(archive.prompts[archivedInference.systemSha]), archivedInference.systemSha);
        const response = JSON.parse(archivedInference.response);
        assert.deepEqual(Object.keys(response), ['choice']);
        choice = response.choice;
      }
      const first = parsed.menu?.[0];
      const policy = first ? await selector(old, 'B', first.id) : parsed;
      const adopted = choice ? await selector(old, 'B', choice) : parsed;
      assert.deepEqual(adopted.edits, old.returnedEdits, old.id);
      assert.equal(adopted.final, old.final, old.id);
      const layer = old.id.startsWith('digital-') ? 'fixed WAV' : old.id.startsWith('acoustic-') ? 'acoustic replay' :
        old.id.startsWith('F-') ? 'held fixed WAV' : old.group === 'holdout' ? 'authored holdout' : 'authored development';
      const record = { id: old.id, layer, reference: old.reference, raw: old.raw, menu: parsed.menu, choice,
        evidence: archivedInference ? 'archived-real-qwen' : 'archived-client-no-inference', deterministicChoice: first?.id ?? null,
        deterministic: policy.final, actual: old.final, reason: old.reason, edits: old.returnedEdits, clientPosts: old.clientPosts,
        source: archived + file + '#/rows/' + index, postMs: old.postMs, decisionMs: old.finalReadyToDecisionMs };
      evidence.push(record);
      const original = rows.find(row => row.arm === 'B' && row.id === 'D:' + old.id.replace(/^digital-/u, '') && layer === 'fixed WAV');
      if (original) {
        assert.equal(original.raw, old.raw);
        assert.equal(original.reference, old.reference);
        original.archiveMatchedBaseline = record;
      }
    }
  }
  assert.equal(evidence.length, 69);
  const columns = {};
  for (const layer of ['fixed WAV', 'acoustic replay', 'authored development', 'authored holdout', 'held fixed WAV', 'all']) {
    const cohort = evidence.filter(record => layer === 'all' || record.layer === layer);
    const actual = cohort.map(record => ({ row: record, result: { score: score({ ...record, terms: [] }, record.actual) } }));
    const deterministic = cohort.map(record => ({ row: record, result: { score: score({ ...record, terms: [] }, record.deterministic) } }));
    const inference = cohort.filter(record => record.evidence === 'archived-real-qwen').length;
    columns[layer] = { total: cohort.length, inference, keepZero: cohort.filter(record => record.choice === 0).length,
      deterministic: aggregate(deterministic), actual: aggregate(actual),
      different: cohort.filter(record => record.actual !== record.deterministic).map(record => record.id) };
  }
  return { columns, differences: evidence.filter(record => record.actual !== record.deterministic), rows: evidence };
}

async function main() {
  const flag = process.argv[2];
  assert(process.argv.length === 3 && ['--freeze', '--record', '--verify', '--archive'].includes(flag));
  const manifest = freezeManifest();
  if (flag === '--freeze') {
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    process.stdout.write('Frozen ' + manifest.rows.length + ' inputs before any replay\n');
    return;
  }
  assert.deepEqual(JSON.parse(readFileSync(manifestPath)), manifest, 'manifest or pinned input drift');
  const experiment = await replay(manifest);
  const experimentIntercepts = intercepted;
  const archive = await archivedSameMenuComparison(experiment.rows);
  const serial = experiment.rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  if (flag === '--record') writeFileSync(rowsPath, serial, { flag: 'wx' });
  else assert.equal(readFileSync(rowsPath, 'utf8'), serial, 'replayed rows differ from sealed JSONL');
  const summary = { ...summarize(manifest, experiment), model: { freshInferences: 0, network: 0, delivery: 0,
    interceptedFixturePosts: experimentIntercepts, interceptedArchiveValidationPosts: intercepted - experimentIntercepts },
    archive: flag === '--archive' ? archive : { columns: archive.columns, differences: archive.differences } };
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
}
main().catch(error => { process.stderr.write(String(error.stack ?? error) + '\n'); process.exitCode = 1; });
