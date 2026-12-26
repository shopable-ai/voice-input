'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const Module = require('node:module');
const {test} = require('node:test');
const ts = require('typescript');

const file = require.resolve('../src/refinement/automaticRefinement.ts');
const loaded = new Module(file, module);
loaded.require = Module.createRequire(file);
loaded._compile(ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText, file);
const {captureFocusedDictionary, applyFocusedDictionary, grantForDeployment, matchesRefinementSelection} = loaded.exports;
const term = {id: 'md', version: '1', aliases: ['马克当'], standard: 'Markdown', hints: ['格式', '文档'],
  match: 'context', source: 'user-confirmed', enabled: true, confirmed: true, priority: 50, scope: 'personal', language: 'any'};
const profile = {id: 'dictionary', version: '1', preset: 'dictionary', terms: [term]};
const plan = captureFocusedDictionary(() => JSON.stringify({focusedDictionary: true, profile}));
const identity = {attemptId: 'attempt', documentId: 'doc', documentGeneration: 1, documentVersion: 1, sequence: 1, formatIntent: 'plain'};
const repair = rawText => applyFocusedDictionary(plan, {id: 'segment', rawText, identity, payload: rawText}, 'zh', performance.now());

for (const pair of ['“”', '‘’', "''", '「」', '『』', '«»', '""']) {
  test('quoted aliases stay literal inside ' + pair, async () => {
    const raw = '引用' + pair[0] + '马克当格式' + pair[1] + '。';
    assert.equal(await repair(raw), raw);
  });
}

test('English apostrophes do not suppress a valid contextual hit', async () => {
  for (const text of ["It's 马克当格式。", 'It’s 马克当格式。']) {
    assert.equal(await repair(text), text.replace('马克当', 'Markdown'));
  }
});

test('only legacy or explicitly off dictionary settings allow a matching model grant', () => {
  const service = {location: 'local', endpoint: 'https://model.example.test/v1/chat/completions',
    modelId: 'fixture-a', contractId: 'chat-completions-json-edits-v1', auth: 'bearer'};
  const grant = grantForDeployment({id: 'a', revision: '1', credentialRevision: '1', evidenceRef: 'synthetic',
    dataPolicy: 'isolated', service});
  for (const flag of [undefined, false, true, 'true', 'false', 1, null, {}]) {
    const saved = JSON.stringify({profile, modelMode: 'mac96', service, focusedDictionary: flag});
    assert.equal(matchesRefinementSelection(grant, JSON.parse(saved)), flag === undefined || flag === false, saved);
    assert.equal(!!captureFocusedDictionary(() => saved), flag === true, saved);
  }
});
