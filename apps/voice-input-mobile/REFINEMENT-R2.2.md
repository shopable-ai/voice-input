# R2.2 — verified text model adapter and independent consent (partial source)
Task VOICE-INPUT-MOBILE-R2.2-REAL-MODEL-INTEGRATION. Single entry: NEXT.md. Baseline 04323b31fbbb24f36b1f015c416cb51ab538d330.

## 当前要求 · 配对直写的自动修复（2026-12-04）

- 在「设置 → 文字整理」选择已核验的预设并启用自动修复。启用时说明传输文本、处理位置和撤回方式，一次确认并持久化开关及匹配的部署授权。凭据继续由可信主机或平台安全存储托管，保存配置或凭据本身不授予传输权限，也不证明实际连通。关闭自动修复或切换部署撤销旧授权，取消仍在途的请求并拒绝尚未采用的结果，重新启用时确认当前部署。独立试运行及主动语音段复盘保留各自的显式授权。
- 正常松手或点「停止」后，已配对且支持聚焦直写的段取得有效 ASR 终稿才可请求模型。复用 Mac96 的已核验本地模型预设、可信 HTTPS 和结构化编辑校验，保留原始 ASR 快照，只发送必要的终稿。应用验证结果、应用锁定格式并沿既有焦点令牌及投递 ID 写入。每段无需另外授权、确认、审阅采用、发送、重新选择目标或按电脑热键。
- 从正常结束且有效终稿就绪起计时，按交付构建的冷机、热机和故障实测确定并记录有限的自动整理等待。每段至多一个模型请求和一笔有实际证明的电脑写入。关闭、无授权、失败、超时、结构不合规、歧义或涉及受保护内容时，在原目标仍有效的前提下按原终稿及时直写。目标失效时留存原文和原因，零改投、零自动补发。取消生效后，迟到的模型结果不得恢复写入资格，重复和迟到结果均不得覆盖新段。 [产品契约](../../docs/voice-input-product-requirements.md#电脑直写的自动文字修复)
- 2026 年 12 月 4 日 EGO 窄屏设置及逐段审阅报告记录了 Mac96 的 qwen2.5:1.5b、托管凭据、已校验的 HTTPS，以及真实模型的保留和修正。较早设置试运行的整句改口未通过，后续逐段审阅的明确改口通过。固定 WAV 经真实 FunASR 得到终稿，模型返回保留。Pixel 5 隔离候选验证的是 HTTPS 夹具下的手动审阅。正式 EGO 和当前原生候选的自动修复直写分别按同一段真实音频、真实 ASR、真实模型内容变更、真实目标读回及原投递 APPLIED / PROVED 取证，缺证的分支继续待验。 [设置试运行](evidence/ego-mac96-text-settings-2026-12-04/ACCEPTANCE.zh-CN.md) · [逐段审阅](evidence/ego-mac96-text-segments-2026-12-04/ACCEPTANCE.zh-CN.md) · [自动修复直写验收](../../docs/voice-input-ui-acceptance.md#自动文字修复直写验收)

以下各节保留 2026 年 12 月 2 日各候选的部署盘点、手动授权方案、门禁状态和当时的测试结论。当前自动修复需求以上节为准。

## Mac96 模型实测与多段修复验收（2026-12-02）

Mac96 的 Ollama 0.32.14 当前有 `qwen2.5:1.5b`（986 MB，Q4_K_M，ID `65ec06548149`）、18 GB 的 Qwen 文本模型和 274 MB 的嵌入模型。Ollama 清单和权重目录、Hugging Face 缓存、常见独立模型目录、下载目录及旧 Gemma 4B 测试目录都未查到可运行的约 4 GB Google Gemma 权重。旧测试目录只有空的工作和输出子目录，浏览器开发目录中有 Gemma 4B 配置文件。Mac96 整段 FunASR `18765` 和流式 FunASR `18767` 健康检查通过。

### 现有模型可用性

12 段合成转写覆盖中文、中英混合、英文、语气词、术语、重复、否定、数字、路径、emoji 和多句。用 SSH 在 Mac96 调 Ollama 回环地址，复用项目文本模型响应解析、纠错校验和预览选择。时延按最近秩统计。冷启动单独测量，表中热机的 SSH 端到端从进入纠错引擎计到校验完成，样本按序执行。该实验使用临时测试传输，手机、正式 HTTPS 部署及真实录音链路仍待验收。

| 实验 | HTTP 200 | 通过项目校验 | 实际修正 / 应修 | 热机 SSH 端到端 P50 / P95 |
| --- | ---: | ---: | ---: | ---: |
| 现有 `json_object` 合同 | 11/12 | 0/12 | 0/8 | 1.91 秒 / 6.20 秒（含一次超时回退） |
| 完整编辑 JSON Schema，最多 384 tokens | 12/12 | 0/12 | 0/8 | 3.26 秒 / 3.95 秒 |
| 给定一个编辑候选，只让模型选择采用或保留 | 12/12 | 12/12 | 3/8 | 0.54 秒 / 0.81 秒 |

- 现有合同首轮从未加载的状态以 6 秒 HTTP 上限连试 12 段，全部回退。随后允许 20 秒的最小推理探针完成于 13.61 秒，其中加载 13.53 秒。正式试用应先预热，冷机或不可用时立即允许用户选原文或词库结果。
- 热机现有合同的返回缺少或不匹配所需编辑结构，另有一段超时。完整 Schema 的输出仍出现偏移错误、把相同文字当成编辑，以及达到 token 上限的截断。校验均安全回退。
- 候选实验为每段手工提供一个候选。测试代码计算 UTF-16 范围，模型只做二选一，回填同一个编辑合同后继续经过原有保护校验。4 段应保留的样本均保留，全部 12 段的原文一致。结果支持继续用 Qwen 做隔离联调，真实口述纠错质量与候选生成仍待验证。

### 第一阶段 · 连续多段修复

1. 保持 FunASR 负责实时字幕和终稿。终稿落原文后按段 ID、顺序和修订进入独立纠错处理，预热 Qwen，每段最多发出一次模型请求。等待纠错期间可录下一段。先复用现有词库和保护逻辑给出少量可定位的候选，在调试路径验证短输出，再接入现有审阅和本地文稿写入。输入和模型错误均保留原文。
2. 用户在验收环境按段比较原文、词库结果和通过校验的建议，手动选择后沿用现有 SQLite 与 Markdown 写入。同一文稿按录入顺序写入一次。冻结后拒绝迟到结果，以原文或词库结果解除失败段阻塞。手机接入复用独立文本授权与可信 HTTPS。
3. 功能验收和质量验收分别记录。先在隔离联调环境跑功能矩阵，手机分段接线以 [NEXT.md](NEXT.md) 的 ASR、原生和部署门禁为准。

| 关键测试 | 第一阶段通过条件 |
| --- | --- |
| 连续输入 | Pixel 5 连录 10 段，包含重复口述、中文与 API/SQLite/Markdown 混合、至少一段 ≥15 秒。前段待修复可继续录制，临时字幕与终稿有明确区分。至少两段产生真实模型修正，经现有校验、手动采用后写入文稿。 |
| 乱序、取消与恢复 | 强制第 2 段先返回、第 3 段超时，另测取消、断线重连、坏 JSON、迟到和重复回包、强停重启。终稿、采用文本、Markdown 和顺序逐段通过 SQLite 对账。丢段、串段、重复写入和迟到覆盖均为 0。 |
| 保真与回退 | 数字、否定、单位、URL、路径、代码、Markdown 和有意重复无擅改。超时、无效建议或歧义可立即选原文或词库结果。原始终稿保留率 100%。受控合成样本还要注入受保护字段改写，验证拦截。 |
| 可用速度 | 至少 30 个热机短段（≤120 个字符），以 ASR 终稿确认起算，计入排队、网络、推理和校验。至少 95% 在 5 秒内返回通过校验的结果，含明确保留原文的结果。通过校验的结果 P50 ≤2 秒、P95 ≤4 秒。5 秒截止后可继续使用原文。成功和回退分开统计，长段和冷启动单列。 |

### 第二阶段 · 模型替换

当前候选判断实现、Mac96 浏览器模型时延、固定样音回归和手机门禁见[多段语音修复验收](evidence/r2.2-multisegment/ACCEPTANCE.zh-CN.md)。

收集至少 50 段经授权、带人工参考的口述，覆盖短段、长段、干净原文、技术混语和保护字段。锁定同一组 FunASR 终稿，比较原文、词库、Qwen 与候选模型，并另做录音端到端回归。统计中文 CER、英文 WER、术语错误率、正确修正率、误改率、回退率及冷/热 P50/P95。换模仍须通过第一阶段的功能与时延验收，目标为正确修正率相对 Qwen 提高 ≥20%、整体误改率不升、保护字段严重误改为 0。切换保持段身份、原文、审阅和写入契约，按模型 ID 和配置版本回滚。

## R2.2-C 本地原生验收（2026-12-02）

- Android Pixel 5 已实际安装、启动并加载 VoiceTextNative。独立验收包使用正式应用 JS 和另一个用于原生矩阵的调试入口。测试 CA 仅用于验收包的 USB 回环域名。源码、APK 散列、截图、服务端计数、平台测试范围和九维评分见[本轮真机证据](evidence/r2.2-c-local/ACCEPTANCE.zh-CN.md)。
- 实测 Android 503 加 Retry-After: 0 时，防重放拦截器阻止了第二次交换，错误却降级为网络失败。已避免 OkHttp 对该响应发起后续交换，并保留服务端 HTTP 失败分类。Android 非法 UTF-8 现在与 iOS 一样记为响应解析错误。试运行到期时，设置页优先显示纠错引擎的超时结果，底层取消仍负责阻断迟到结果。
- [指定源码 CI](https://github.com/shopable-ai/voice-input/actions/runs/46801538049) 的 Logic、Android APK、iOS 模拟器编译均已完成并成功。Apple 侧尚无 R2.2-C 真机运行、Keychain 或 URLSession 数据。真实 AI 文本模型试运行仍缺平台门禁及已核验的授权部署。R1.2 手机语音闭环继续引用并行记录。正式自动修复、自动采用和电脑自动投递关闭，R2.2 仍待验收。

## Deployment inventory and boundary
- services/funasr/server.py + README describe ASR /recognize and /recognize_stream, not text-model correction.
- apps/desktop/text/punctuation.go implements a historical POST /chat/completions bearer client with gpt-3.5-turbo, free-text output and default HTTP redirect behavior. apps/desktop/config/config.go and config.json.example provide an example/default base URL, empty default key, and disabled punctuation flag. None is an attestation of a live authorized deployment, JSON support, data retention or current model. Do not copy legacy credential handling or free-text writes.
- No actual authorized local/company text endpoint, model, credential, deployment-specific protocol evidence or retention policy is established in the reviewed source. No real service calls were made. Do not assume compatibility or scan private hosts.
- Narrow candidate contract chat-completions-json-edits-v1 accepts only exact canonical HTTPS /v1/chat/completions or /chat/completions URLs, bearer (or explicitly verified unauthenticated local service), one non-streaming response, response_format json_object, temperature 0, max_tokens 4096, exact response model ID, one assistant choice with finish_reason stop. Must verify these fields with actual deployment; unsupported providers need an explicit adapter, no silent fallback or model substitution.
- Trusted composition root supplies an immutable deployment descriptor (service, deployment ID/revision, credential revision, evidence reference, data policy). Arbitrary typed service config is NOT registration. Default mobile app has no runtime/registry injection, no credential entry, zero external requests. Descriptor evidence is caller attestation, not automatically verified truth.

## Source contract
- src/refinement/textModel.js + .d.ts: exact R2 Service/Profile/Grant/ProviderRequest contracts, one-use in-memory explicit text-refinement-trial grant bound to deployment, model, endpoint, protocol, authentication, credential revision, normalized profile and original/attempt/format/locale. Only selected allowed terms/context/hints and original/local text are transferred; no audio, document identity, device or delivery metadata. Grant is not a persistent credential. Revocation aborts current attempt; edits, screen close/background, and re-authorization revoke previous ticket. No automatic retries: preserves existing one-call bound and avoids uncertain duplicate transfers. Timeout bounds vault/transport, late response discarded. Diagnostics use a fixed error code and attempts only; provider exception/HTTP body/headers are not logged. Actual request attempts differ from engine provider invocation count. A transport response is not semantic approval.
- scripts/text-model-https.cjs: Node-only reference HTTPS transport, standard TLS hostname/chain verification, optional explicit test CA, never follows redirect, caps UTF-8 request/response, aborts/limits response, no retry. Not a React Native transport. Never set rejectUnauthorized=false or bypass TLS.
- Native platform boundary: SecureVault.read and StrictTransport.request interfaces. Real Android Keystore/Encrypted storage and iOS Keychain plus verified native HTTPS no-redirect behavior, cancellation and response byte limit are NOT implemented/accepted in this increment. No credentials are written into SQLite, draft, Git or logs; no mobile credential entry is enabled. Do not plug generic RN fetch into this interface until native tests prove redirect blocking BEFORE transmission, TLS/hostname checks, cancellation and size bounds. Vault must bind deployment+credential revision, permit deletion/rotation, avoid backup/ordinary storage, and not expose logs. Revocation cannot recall already delivered text.
- RefinementPanel optional runtime dependency, separate per-trial Alert showing destination/model and data policy, local-only default, cancellation, error/status/diff. No document/receiver imports or production calls. Existing R2.1 prepareReview accepts injected options; production NATIVE_REFINEMENT_GATE and AI gate unchanged. No UI/device acceptance or live service evidence.
- Existing R2 engine validates structured edits, protected fields, exact identity and review selection; no automatic acceptance, no new engine. The lexical guards do not establish semantic correctness. Real model quality remains unmeasured.

## Tests and current acceptance
Run npm test, npm run verify:legacy, npm run typecheck in apps/voice-input-mobile. New tests/text-model.test.cjs uses a real ephemeral loopback HTTPS server with generated SAN certificate and synthetic response/credential; it is a controlled protocol fixture, NOT a real AI model. Includes unauthorized zero calls, endpoint/model/protocol mismatch, exact response, repeat/revoke/profile/raw mismatch, errors/redirect/size, TLS rejection, vault failure, protected edits, cancel/timeout, R2.1 prepareReview and closed production gate. Requires Node 22+ and OpenSSL CLI. Read exact source CI before marking any test PASS. Keep previous 164 R2 assertions and 14 SQLite groups in npm test.

## Remaining R2.2 only
1. Obtain user-approved actual text-service deployment dossier: exact URL/model/auth, request/response JSON, retention/processing jurisdiction, credential provisioning and TLS trust; separately authorize a non-sensitive trial. No key in chat or repo.
2. Implement and verify native secure vault + strict transport, integrate real deployment descriptor at composition root; confirm revocation/rotation and Android/iOS privacy/backup. No unsafe generic fetch fallback.
3. Verify actual native settings, successful authorized real model call and failure cases with redacted evidence (status/code, model, elapsed time, structural validation, no secrets/text in diagnostics). Test on-device and with existing segment review while production gate stays closed.
4. Only after R2.2 source + actual model acceptance and existing R1.1 native ASR/SQLite gates, R2.3 owns ordered nonblocking correction, safe adoption/delivery and real spoken corpus. No repeat R2/R2.1 or unrelated native setup.

### Initial R2.2 exact source CI (2026-12-02)
- Source [ed0a18f48b723edc7e858cbb2d4e8781787dbcb9](https://github.com/shopable-ai/voice-input/commit/ed0a18f48b723edc7e858cbb2d4e8781787dbcb9); [logic job 143178331496](https://github.com/shopable-ai/voice-input/actions/runs/46798437955/job/143178331496) completed SUCCESS: real Node 22.16.0, actual loopback TLS fixture 21 groups, R2 164 assertions, R2.1 14 real Node SQLite groups incl. actual child SIGKILL, 107 refinement labels, legacy regressions PASS. No actual model, no native network/vault evidence.
- [Android job 143178331713](https://github.com/shopable-ai/voice-input/actions/runs/46798437955/job/143178331713) actual dependency resolution, TS and JS bundle SUCCESS; build was in progress at observation. iOS in progress. No install or real ASR/model.
- Follow-up narrow hardening: revoke/reset when runtime changes, require canonical allowed route in new saved endpoint drafts, explicit missing/wrong bearer and local none, delayed vault cancellation, actual HTTPS plus actual SQLite review and write guards. Verify this new source SHA independently; no production gate change.

### Latest observed R2.2 bounded-source acceptance (2026-12-02)
- Exact application/test SHA [169563d6477672dac5592f1ed4057e2079a28382](https://github.com/shopable-ai/voice-input/commit/169563d6477672dac5592f1ed4057e2079a28382). [Logic job 143179912969](https://github.com/shopable-ai/voice-input/actions/runs/46798849123/job/143179912969) completed SUCCESS: real Node 22.16.0 / SQLite 3.49.1; npm test and npm run verify:legacy passed; R2 164 assertions, 107 refinement labels, R2.1 14 real Node SQLite groups (incl. real SIGKILL), R2.2 26 controlled actual HTTPS groups. New evidence includes actual wrong bearer, local no-auth, delayed vault read revocation, actual HTTPS + SQLite original preservation, no draft write before independent ASR acknowledgement and choice, immutable freeze/replay, unsafe suggestion rejected. All model responses are synthetic fixtures, not actual model or speech quality evidence.
- [Android job 143179913263](https://github.com/shopable-ai/voice-input/actions/runs/46798849123/job/143179913263): actual dependency resolution, TypeScript and JS bundle SUCCESS; APK build in progress at last observation. iOS job 143179913489 dependency resolution SUCCESS, simulator compilation not yet verified. No install/real phone. This evidence-only commit skips CI so as not to cancel in-progress builds; source and tests unchanged.
- Source/controlled protocol integration PASS. Real deployment verification/authorization BLOCKED (no actual authorized address/model/protocol/data policy/credential provisioning found in reviewed project or prior supplied context). Android/iOS secure vault and strict native transport not implemented; current app injects no runtime, remote button disabled, no external model calls. Native ASR/SQLite and production refinement gate remain closed. No actual model accuracy, latency, native credential security or delivery claim. Do not declare R2.2 complete or advance to R2.3. Only remaining R2.2 delta is native secure vault/transport + verified deployment/composition root + real authorized trial/device evidence. Reuse this adapter and tests, existing engine and segment store; do not regenerate native projects or repeat completed earlier work.


## R2.2-B native integration candidate (2026-12-02)
Task VOICE-INPUT-MOBILE-R2.2-B-NATIVE-MODEL-ACCEPTANCE. Baseline a8534f784a4018fc395c8936ed70f7570b7510f4. This section supersedes the older statement that no Android/iOS native source exists; it does NOT establish device acceptance.
- Rechecked [prior exact-source CI](https://github.com/shopable-ai/voice-input/actions/runs/46798849123): all logic, Android (including assembleDebug) and iOS simulator compile jobs are SUCCESS. This is the previous source, not this native module.
- Local Expo module `modules/voice-text-native/`: Android AndroidKeyStore AES-256-GCM with random IV, authenticated ciphertext in noBackupFilesDir AtomicFile; iOS generic password Keychain, WhenUnlockedThisDeviceOnly, non-synchronizing. One active descriptor + credential record, replace/rotate/delete, metadata only load, exact descriptor read binding; no SQLite credentials. Deletion/rotation invalidates active trial. Android noBackup applies only to this record, not general draft backups; iOS Keychain uninstall behavior must be checked locally. Secrets are transient in the React Native bridge because the existing SecureVault.read interface returns a string; never persist or log them.
- Android independent OkHttp client: HTTPS platform trust, direct connection, no redirects, no retry, no authenticators/cookies/cache, single network exchange guard, bounded call time, exact UTF-8 byte cap. iOS ephemeral streamed URLSession: system trust, no redirect or credential challenge follow-up, one initial body stream only, bounded data delegate and resource timeout. A second send caused by any platform-level replay behavior must be tested and is a hard stop. Native reservation/cancel tokens and JS generation/abort guard reject stale responses. No TLS override, generic fetch fallback, arbitrary response decoding, or automatic send.
- `src/refinement/nativeAdapter.js` and `nativeTextModel.ts` compose the existing runtime and native bridge. Settings supports explicit operator attestation (evidence reference and retention policy), exact service registration and secure credential replacement/deletion; no actual deployment is auto-detected or verified by the app. Saving config does not authorize transfer. Exact service and per-trial independent Alert consent remain required. No secret display, automatic transmission, draft/outbox write or production gate change. Existing ASR/SQLite gate stays false.
- New `tests/native-text-adapter.test.cjs` covers the JS bridge contract with synthetic native bridge and model result; it is not a native network/vault test. Existing 26 actual Node HTTPS groups + real SQLite/historical regression remain. Native compile, autolinking, SDK compatibility, on-device vault, native TLS/redirect/replay, cancel, app state and localized UI are NOT yet accepted. Do not use production secrets in a debug build, inspect network inspector/backup policy, and complete controlled device acceptance before any actual service trial. Release signing remains separate.
- Actual user-approved deployment (URL/model/auth/JSON contract/data retention and credentials provisioned locally) remains unavailable. No real model requests were made. No actual ASR, native SQLite, real model quality or editor claim.

### Controlled platform acceptance (remaining)
Use an owned HTTPS fixture with a platform-trusted test certificate and exact host name, and synthetic token/non-sensitive input only. Never disable trust. Register the fixture explicitly as controlled, then confirm individual trials. Collect request counts and redacted codes, not bodies/tokens. Verify Android and iOS build/install and module registration, credential load after restart, rotation/delete and backup exclusion, no requests on load/save/no consent, request/body size, trusted/untrusted and wrong-host TLS, HTTP 301/302/307/308 cross-host redirects with target counter zero, 401/403, 408/503 Retry-After: 0 with exactly one request, cancellation before native dispatch and while in-flight, timeout/late responses, malformed UTF-8/JSON/oversize, app background/close/edited service, profile and original preservation. Inspect debug/release logging and screenshots with secrets hidden. Device tests must record exact SHA, platform/version, fixture counters and actual results. Do not assert platform safety from source or Node test.

### Exact R2.2-B source and observed CI evidence (2026-12-02)
- Source commit [d2837c8ea775ab41de72001d4646c67a69922456](https://github.com/shopable-ai/voice-input/commit/d2837c8ea775ab41de72001d4646c67a69922456), non-force main update read back; 21-file delta preserves concurrent R1.2 evidence. [CI run 46801538049](https://github.com/shopable-ai/voice-input/actions/runs/46801538049) uses that exact source.
- [Logic job 143188931709](https://github.com/shopable-ai/voice-input/actions/runs/46801538049/job/143188931709) SUCCESS: checked actual logs; 164 R2 assertions, 14 real Node SQLite groups, 26 real controlled HTTPS groups, 126 refinement labels, new controlled native-bridge contract (save/attest/rotate/load/one-shot/cancel/redaction/delete), legacy regressions PASS. This is a synthetic bridge, not native security testing.
- [Android job 143188931584](https://github.com/shopable-ai/voice-input/actions/runs/46801538049/job/143188931584) dependency resolution, TS, native module autolinking, JS bundle PASS. At observation: in_progress/no conclusion. [iOS job 143188931762](https://github.com/shopable-ai/voice-input/actions/runs/46801538049/job/143188931762) dependency resolution/typecheck and Apple module autolinking PASS; at observation: in_progress/no conclusion. No new device install or actual native trial claimed.
- Parallel [R1.2 local acceptance](evidence/r1.2-local/ACCEPTANCE.zh-CN.md) confirms the PREVIOUS APK installed and cold-launched on Pixel 5 / Android 13, divider drag, fullscreen/settings, SQLite file creation. Phone microphone/ASR, draft business persistence and actual editor delivery not accepted. Do not conflate with R2.2-B.
- Use `node scripts/native-text-fixture.cjs <cert.pem> <key.pem> <bind-IP> <port> [owned-redirect-origin]` on an authorized test host. The fixture token is intentionally synthetic: `voice-text-native-test-only`. Register exact HTTPS /v1/chat/completions and one of fixture-ok, fixture-none, fixture-301/302/307/308, fixture-401/403/408/503, fixture-late/invalid/utf8/large/protected. Use `stats`/ `reset` on server stdin; no transcript/token logs. Cross-host redirect test uses a second owned fixture with its own stats. Android may reject user-installed CAs; use a properly platform-trusted test cert or controlled emulator system trust, not trust-all or network-security bypass. For wrong-host/untrusted cases expect zero HTTP requests. Test only non-sensitive inputs and do not provision real secrets until controlled native acceptance. 
- Remaining: exact new native builds, platform device test matrix, then authorized actual text deployment/response trial. R1.1 real ASR/native SQLite and reliable delivery gates remain closed. Do not start R2.3.
