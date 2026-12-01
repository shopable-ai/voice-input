# R2 — text refinement gated source contract
Task: VOICE-INPUT-MOBILE-R2-TEXT-REFINEMENT
Entry: NEXT.md (this file is supporting evidence, not a second execution entry).

## Goal and runtime boundary
Keep the original voice-input workflow and gesture Markdown. Repair ASR mistakes and explicit false starts without rewriting intent. The existing R1 controller still uses identitySnapshot and requires explicit HTTP ASR confirmation. This increment adds real deterministic local trial and a bounded injected AI suggestion engine, not automatic production refinement. The panel never imports controller, document writer or outbox. No real model endpoint, token or audio is supplied. Separate text service draft is config-only and not a grant. Actual local/corporate provider adapter and production auto-accept are disabled. Local service is HTTPS-only in this slice; private HTTP is deferred until explicit platform and security review.

## Contract
- S0 belongs to ASR, S1 raw is immutable, S2 applies user-confirmed literal rules with language/scope/context/priority, S3/S4 optional one injected request, S5 protected-span validation and canonical renderAppend, S6 manual/full text deferred.
- Presets raw, dictionary, context, clean; custom booleans. Context/terms/hints are bounded data. Each term has id, version, source, scope, language, matching, priority, confirmation and enable flag. CJK needs context and aliases are >=3 Unicode codepoints. Rule conflicts remain unchanged; no chaining; URL, path, code and protected lexemes are excluded. Context match is heuristic, not Chinese word segmentation.
- Refine requires segment/attempt/document/generation/sequence/version/format/locale/target plus profile version; frozen review separates raw/local/suggestion/final/rendered. Model receives only segment/attempt/profile version and necessary text context, not target/document IDs or credentials. Service format must be HTTPS, grant binds endpoint/model/auth/contract/profile ID/version/exact normalized profile content; grant is memory-only and not a security credential. Caller must establish verified adapter, authorization and secure credentials. No network implementation here.
- Provider returns schema voice-input.refinement.edits.v1, exact identity, ordered nonoverlapping UTF-16 ranges with exact from/to/kind/reason, uncertain spans. Invalid JSON, malformed identity, overlaps, protected edits, out-of-stage edits or excessive output reject; timeout/cancel never mutate a frozen result. S4 permits only narrow filler deletions, exact adjacent repetition reduction, punctuation-only changes and a narrowly validated explicit Chinese self-correction example. This is intentionally conservative; recognition edits are suggestions, not semantic proof. Even a preserved negative token can accompany changed meaning; never silently auto-accept based on these lexical checks.
- choose(review, choice, renderAppend) returns immutable trial preview (only engine-issued review accepted). No persisted production snapshot or delivery payload. S2 uncertainty offsets refer to raw text; AI uncertainty offsets refer to local text. Use separate coordinates in future review renderer.
- Existing SQLite vi_settings key refinement-trial-v1 stores only configuration draft, not trial text or credentials. UI explicitly saves; new profile version each save. Malformed config fallback is raw/default; native restart and corruption handling need device validation. Context may be confidential; review backup/encryption/clear policy before production.

## Regressions and evidence
Run from apps/voice-input-mobile:
```sh
npm test
npm run verify:legacy
npm run typecheck
```
The R2 suite is tests/refinement.test.cjs. 82 controlled assertions executed in isolated JS before commit using canonical gesture renderer and controlled provider/abort doubles; 88 locale entries checked. Cases cover original, scoped terms, Chinese/English mixed, known self-correction, conflict, chain, protected fields, invalid schema, unauthorized/mismatched config, cancellation, timeout, late response, frozen preview, no extra calls. These are synthetic, not a real quality score. Native build/device tests and real Node CI must be read back for exact commit. No real spoken evaluation performed.

## Remaining acceptance
- After local R1 gates, persist immutable versioned production snapshots on existing journal and bind ASR confirmation independently from AI selection. Keep raw on failure, ordered processing and same frozen outbox snapshot on retry; prove real restart/undo/delete/late/retry behavior and no wrong-target sends. Do not change controller or receiver until ownership and gates clear.
- Verify actual text API contract/authentication/TLS/redirect behavior, explicit purpose-specific text transfer grant, secret storage, revocation and cancellation; no API assumption. Keep automatic adoption OFF until safety tests pass.
- Complete real UI review/restore, native locale/viewport/accessibility, import/export and S6 manual versioned full-document review.
- Collect at least 50 real consented spoken segments if available, retain held-out set, compare ASR/local/AI/AI+cleanup CER/WER/term errors/normal text false edits/edit time/call counts/token cost/P50/P95. No unauthorised protected changes, lost original, duplicates or wrong target; any hard gate fails release. Do not score missing empirical data.

### Verified post-commit R2 CI evidence
- Source commit da77a42d360764b2db247dac010c67cb2721f842. [Logic job 142862916133](https://github.com/shopable-ai/voice-input/actions/runs/46708980232/job/142862916133) completed SUCCESS. Actual Node v22.16.0: npm test and npm run verify:legacy passed; exact log `R2 refinement controlled assertions: 82`, `i18n: 88 refinement labels PASS`; existing structured and legacy SQLite 3.49.1 regressions, segment and receiver outbox regressions passed. Provider input/output remains controlled test data, not real-model quality evidence.
- [Android job 142862916228](https://github.com/shopable-ai/voice-input/actions/runs/46708980232/job/142862916228): actual dependency resolution and TypeScript check completed SUCCESS. Latest observed job state: in_progress; JavaScript bundle step: success; APK step: not yet verified. iOS job latest state: queued. No installed device, live ASR, production snapshot persistence, live model or editor evidence. Production identity remains active. Do not rerun completed source gates as a standalone task; resume remaining gates only. This evidence-only commit does not change application source or test code.
