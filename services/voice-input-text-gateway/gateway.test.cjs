'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const engine = require('../../apps/voice-input-mobile/src/refinement/engine.js');
const { clientRequest, runModel } = require('./gateway.cjs');

const SCHEMA = 'voice-input.refinement.edits.v1';
const MODEL = 'qwen2.5:1.5b';
const CLEAN = ['recognition', 'filler', 'repetition', 'self-correction', 'punctuation'];
const IDENTITY = { segmentId: 'synthetic-segment', attemptId: 'synthetic-attempt', profileVersion: '1' };
const CORRECTION = '先把它放在首页，不对，放到设置。';
const REAL_MODEL = process.env.VOICE_INPUT_TEST_MAC96_MODEL === '1';

function clientInput(inputText, allowed = CLEAN) {
  return clientRequest(Buffer.from(JSON.stringify({
    model: MODEL, stream: false, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: 'Choose a structured edit.' }, { role: 'user', content: JSON.stringify({
      schema: SCHEMA, identity: IDENTITY,
      data: { inputText, allowed, context: '', userHint: '', locale: 'zh', formatIntent: 'plain', terms: [] },
    }) }],
  })));
}

function instrumentModel(t, text, candidateCount, decision) {
  const originalFetch = globalThis.fetch;
  return t.mock.method(globalThis, 'fetch', async (endpoint, request) => {
    assert.equal(endpoint, 'http://127.0.0.1:11436/api/generate');
    assert.deepEqual(request.headers, { 'content-type': 'application/json' });
    const body = JSON.parse(request.body);
    const prompt = JSON.parse(body.prompt);
    assert.equal(body.model, MODEL);
    assert.deepEqual(Object.keys(prompt).sort(), ['candidates', 'text']);
    assert.equal(prompt.text, text);
    assert.equal(prompt.candidates.length, candidateCount);
    assert.deepEqual(body.format.properties.choice.enum, candidateCount ? [0, 1] : [0]);
    if (REAL_MODEL) return originalFetch(endpoint, request);
    return Response.json({ model: MODEL, done: true, done_reason: 'stop', total_duration: 1000000, load_duration: 0,
      response: JSON.stringify({ choice: decision ?? candidateCount }) });
  });
}

const cases = [
  { name: 'baseline explicit correction', text: CORRECTION, kind: 'self-correction', expected: '把它放到设置。' },
  { name: 'explicit correction with a different object and destinations', text: '先把笔记放在桌面，不对，放到抽屉',
    kind: 'self-correction', expected: '把笔记放到抽屉', allowed: ['self-correction'] },
  { name: 'self-correction excluded by profile', text: CORRECTION, allowed: ['recognition'] },
  { name: 'same location', text: '先把它放在首页，不对，放到首页。' },
  { name: 'ambiguous alternatives', text: '先把它放在首页，不对，放到设置还是桌面。' },
  { name: 'compact alternatives', text: '先把它放在首页，不对，放到设置或桌面。' },
  { name: 'multiple destinations', text: '先把它放在首页，不对，放到设置和桌面。' },
  { name: 'uncertain destination', text: '先把它放在首页，不对，放到可能的设置。' },
  { name: 'question', text: '先把它放在首页，不对，放到设置？' },
  { name: 'second action', text: '先把它放在桌上然后吃饭，不对，放到抽屉。' },
  { name: 'intentional location repetition', text: '先把它放在首页首页，不对，放到设置。' },
  { name: 'intentional emphasis', text: '重要重要，这个检测必须重复。' },
  { name: 'negation only', text: '不要把它放在首页，放到设置。' },
  { name: 'protected negation inside discarded phrase', text: '先把它放在非公开区，不对，放到设置。' },
  { name: 'protected negation inside retained phrase', text: '先把它放在首页，不对，放到禁止编辑区。' },
  { name: 'protected action inside discarded phrase', text: '先把它放在删除入口，不对，放到设置。' },
  { name: 'bare Chinese quantity', text: '先把它放在三楼，不对，放到客厅。' },
  { name: 'Unicode digit', text: '先把它放在２楼，不对，放到客厅。' },
  { name: 'number and negation', text: '不要删除 3 个旧文件。' },
  { name: 'code and path', text: '先把文件放在 /tmp/voice，不对，放到 \x60git status\x60。' },
  { name: 'clean text', text: '请把笔记放到桌面。' },
  { name: 'terminology regression', text: '在马克当文档里记下接口说明。', kind: 'recognition', expected: '在Markdown文档里记下接口说明。' },
  { name: 'stutter regression', text: '先先记录评审结果。', kind: 'repetition', expected: '先记录评审结果。' },
  { name: 'filler regression', text: '嗯，写下会议纪要。', kind: 'filler', expected: '写下会议纪要。' },
];

test('gateway candidate selection preserves exact text and edit identity', async t => {
  for (const row of cases) {
    await t.test(row.name, async t => {
      const upstream = instrumentModel(t, row.text, Number(!!row.kind));
      const event = {};
      const result = await runModel(clientInput(row.text, row.allowed), new AbortController().signal, event, engine);
      const content = JSON.parse(result.choices[0].message.content);
      const revised = content.edits.reduceRight((text, edit) => text.slice(0, edit.start) + edit.to + text.slice(edit.end), row.text);
      if (REAL_MODEL) t.diagnostic(JSON.stringify({ model: result.model, requests: upstream.mock.callCount(),
        ...event, original: row.text, expected: row.expected ?? row.text, revised, edits: content.edits }));
      assert.equal(upstream.mock.callCount(), 1);
      assert.equal(result.model, MODEL);
      assert.equal(result.choices[0].finish_reason, 'stop');
      assert.deepEqual(content.identity, IDENTITY);
      assert.equal(content.schema, SCHEMA);
      assert.deepEqual(content.uncertain, []);
      assert.equal(revised, row.expected ?? row.text);
      assert.deepEqual(content.edits.map(edit => edit.kind), row.kind ? [row.kind] : []);
      if (row.kind === 'self-correction') assert.deepEqual(content.edits, [{ start: 0, end: row.text.length,
        from: row.text, to: row.expected, kind: row.kind, reason: 'explicit-self-correction' }]);
    });
  }
});

test('model can keep the original and cannot select an unknown edit', { skip: REAL_MODEL }, async t => {
  for (const choice of [0, 2]) {
    await t.test('choice ' + choice, async t => {
      const upstream = instrumentModel(t, CORRECTION, 1, choice);
      const pending = runModel(clientInput(CORRECTION), new AbortController().signal, {}, engine);
      if (choice === 0) assert.deepEqual(JSON.parse((await pending).choices[0].message.content).edits, []);
      else await assert.rejects(pending, { status: 502, message: 'upstream-edit-rejected' });
      assert.equal(upstream.mock.callCount(), 1);
    });
  }
});

test('focused Web voice invokes Ollama only for safe candidates', async t => {
  for (const row of cases) {
    await t.test(row.name, async t => {
      const upstream = instrumentModel(t, row.text, Number(!!row.kind));
      const event = {};
      const result = await runModel(clientInput(row.text, row.allowed), new AbortController().signal, event, engine,
        { focusedVoice: true });
      const content = JSON.parse(result.choices[0].message.content);
      assert.deepEqual(content.identity, IDENTITY);
      assert.deepEqual(content.edits.map(edit => edit.kind), row.kind ? [row.kind] : []);
      assert.equal(upstream.mock.callCount(), Number(!!row.kind));
      assert.equal(event.inferenceSkipped, row.kind ? undefined : true);
    });
  }
});

test('a matching term remains on the terminology path', { skip: REAL_MODEL }, async t => {
  const text = '先把马克当文档放在首页，不对，放到设置。';
  const upstream = instrumentModel(t, text, 1);
  const result = await runModel(clientInput(text), new AbortController().signal, {}, engine);
  const content = JSON.parse(result.choices[0].message.content);
  assert.deepEqual(content.edits.map(({ kind, from, to }) => [kind, from, to]), [['recognition', '马克当', 'Markdown']]);
  assert.equal(upstream.mock.callCount(), 1);
});

test('focused choice zero with a real candidate returns empty edits for the original attempt', async t => {
  const text = '请让马克当把文档交给李明。';
  const input = clientInput(text);
  const upstream = instrumentModel(t, text, 1, 0);
  const event = {};
  const reply = await runModel(input, new AbortController().signal, event, engine, { focusedVoice: true });
  assert.equal(upstream.mock.callCount(), 1);
  assert.equal(event.inferenceSkipped, undefined);
  assert.deepEqual(JSON.parse(reply.choices[0].message.content), {
    schema: SCHEMA, identity: input.identity, edits: [], uncertain: [],
  });
});
