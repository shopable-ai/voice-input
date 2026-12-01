# R3.0 固定证据与源码审计
2026-12-02 查询 GitHub REST repository、git trees、releases/latest 及固定 ref 源码。M=metadata；S=指定代码片段（不是全仓审计）；D=公开说明；R=实机证据。本轮第三方 R=0。文件数为 Git tree blob 数（含文档/资产），仓库 size 为 GitHub KiB，均不是运行依赖或 LOC。release 可能与默认分支 SHA 不同，必须另记录 tag 所指 commit、包 SHA256、签名后才测。Star<10 不入正式竞品排名；VoiceSync 因本轮明示只作为专项试用及反例。
| 项目 | Star | 默认分支固定 SHA | 最新正式 release / 发布 UTC | 许可证元数据 | blob数/仓库KiB | 最近 push UTC |
|---|---:|---|---|---|---|---|---|
| Voltip |145|535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5|v0.3.2 / 2026-12-01|AGPL-3.0|1545/42413|12-01|
| QAA AirType |87|66a2877691868b30a9203643cc32bc82f4f8be5b|0.0.4 / 2026-01-04|MIT|19/995|01-19|
| PhoneMic |82|5f66dcb0fa790229e0d4b0df2389af674f483617|v0.6.2 / 2026-11-08|Apache-2.0|149/4175|11-30|
| Nextype |63|faa8ec69bed06defbe701ed46959572d84dcda08|v1.0.2 / 2026-03-24|AGPL-3.0|375/8798|06-07|
| VibeCast |54|374e37b799dfc708e9c66c882fbdc35b859b2fe2|v0.4.0 / 2026-06-24|MIT|180/1420|06-24|
| Handy |41033|e95d488805ed95268f5f0e7482b806c4d9851d51|v0.10.2 / 2026-11-24|MIT|491/26211|11-27|
| OpenWhispr |12504|55b3cae1731363b1514d58fbcb697b5445fe5c02|v1.12.2 / 2026-11-25|MIT|4420/422949|12-01|
| CapsWriter-Offline |7182|84912d5218ee5e51e216c54dc15a1cb0f466eb76|v2.6 / 2026-05-30（资产名含20260914）|MIT|348/16671|09-14|
| OpenLess |4209|10d8b533b4832d20f7354f60c46b7fdf3b4c9e95 (beta)|v2.0.3-tauri / 2026-12-01|AGPL-3.0|3188/135595|12-01|
低热度专项备忘（不排名）：VoiceSync 2、MIT、f95b2e61160c002bbbd2669ff3eeb64ed754192a、v0.3.1 2026-05-12、82/8110；voice-keyboard 1、MIT、c158de2cc43af8a607a722936469cdb180e3908f、v0.1.17 2026-09-21、27/488；VoiceInput 3、Apache-2.0、f9945a24f5bd3ad0fa17fb628ef4527dce692d2a、158/377；PhoneDeck 7、MIT、377ec3b64960c9ba8885bc59a43ffb53ebd6cbcb、523/12969。后两者 releases/latest 404，不等于无任意 tag/预发布。各 repo 元数据见 https://api.github.com/repos/OWNER/REPO；既有热度文档提供完整 owner、分组及 fork。
## 关键差量证据（S）
### Voltip（sunerpy/voltip）
- [remote.rs](https://github.com/sunerpy/voltip/blob/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-core/src/dictation/remote.rs#L1-L25) 手机 PCM 音频分片由电脑作为 AudioSource 识别；**不等价于手机 final 文字路径**。同仓 [app.rs L49–104](https://github.com/sunerpy/voltip/blob/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-protocol/src/app.rs#L49-L104) 有手机 typed/clipboard、queued/delivered(pasted bool)/failed 状态，但 Delivered 可只是剪贴板；不可直接映射为现有 APPLIED，未证明重启幂等或目标范围证明。
- [realtime.rs](https://github.com/sunerpy/voltip/blob/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-asr/src/realtime.rs) 有 realtime packet 100ms 上限、deadline、节奏；provider partial/final、取消、迟到/缺帧须真机验证。
- [secure.rs](https://github.com/sunerpy/voltip/blob/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-transport/src/secure.rs) Noise session cipher 加解密，含 replay 反例测试；[nonce_ledger.rs](https://github.com/sunerpy/voltip/blob/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-pairing/src/nonce_ledger.rs) 容量有限的内存 nonce 队列。未执行测试、未审计完整密钥身份绑定/持久回放保护。
- [prompt.rs](https://github.com/sunerpy/voltip/blob/535dd351a3b9d0ab6be4aaa8b7110b30a3daa5b5/crates/voltip-refine/src/prompt.rs) 中文指令、语言/场景/词典；具体音素效果、用户管道与隐私待测。inject/focus 多平台模块及真实剪贴板测试入口存在；restore.rs 是 GNOME portal 授权 token，不是剪贴板恢复。
- v0.3.2 发行含 manifest/SHA256SUMS、mac arm64 dmg 等，须检查本机架构与完整资产清单，不下载不运行即声称通过。workspace Rust/Tauri、RN/Android native、relay/server、ASR/audio/model 等较大，避免全量引入。
### VibeCast（Pls-1q43/VibeCast）
- [IME controller](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/web/src/ime/imeController.ts) 普通120ms debounce、composition 250ms throttle、compositionend立即同步；这些是 UI 快照语义，不是 raw ASR final/stop barrier。
- [RevisionGate](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/mac/Sources/VibeCast/Session/RevisionGate.swift)、[SendGate](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/mac/Sources/VibeCast/Session/SendGate.swift) 单调 revision、session+target+revision 内存集合去重，不能证明重启/ACK 丢失幂等。
- [TextWriter.swift L60–170](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/mac/Sources/VibeCast/Accessibility/TextWriter.swift#L60-L170) AXValue 直写读回相等，禁止部分目标整页替换，编辑器选区、粘贴及可选 Cmd+Z fallback。Cmd+Z 可能撤销用户其他编辑，不能直接复用；剪贴板并发/焦点/UTF16/读回须实测。
- [Pairing.swift](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/mac/Sources/VibeCast/Session/Pairing.swift) 单长期 token 存 UserDefaults；[Server.swift](https://github.com/Pls-1q43/VibeCast/blob/374e37b799dfc708e9c66c882fbdc35b859b2fe2/mac/Sources/VibeCast/Server/Server.swift) NWParameters.tcp HTTP/WS，抽查无 TLS。拒绝直接暴露于不可信 LAN，不替换 pinned TLS/secure store。
- Swift Package tools 5.9 + Sparkle 2.9.3 起，web TypeScript/Vite；v0.4.0 只有 mac zip，手机网页。优先独立试用及 MIT AX 参考，不 fork 整个服务。
### VoiceSync（sedationh/VoiceSync，专项）
- [Android ServiceDiscovery.kt](https://github.com/sedationh/VoiceSync/blob/f95b2e61160c002bbbd2669ff3eeb64ed754192a/VoiceSyncAndroid/app/src/main/java/com/sedationh/voicesync/ServiceDiscovery.kt) Android NsdManager callbackFlow；同目录 IpHistoryManager.kt 存在（缓存具体实现未读）。
- [Windows server.py L12–55](https://github.com/sedationh/VoiceSync/blob/f95b2e61160c002bbbd2669ff3eeb64ed754192a/VoiceSyncWindows/server.py#L12-L55) /sync 接任意纯文本或 JSON，回调即 200，无该 handler 鉴权/持久事务，HTTPServer 绑定 0.0.0.0。不可用于生产；隔离网络、合成数据、禁 autoEnter，仅用于低风险对照。剪贴板 Win32 API 源码存在；真实恢复未验。
- Android Gradle/Kotlin、Mac Swift、Windows Python（zeroconf/pystray/Pillow三项直接依赖）；release 同时有 APK/Windows zip/Mac zip。
### PhoneMic / QAA / Nextype
- [PhoneMic direct_input.py](https://github.com/franj/PhoneMic/blob/5f66dcb0fa790229e0d4b0df2389af674f483617/phonemic/gui/direct_input.py) Win32 SendInput 逐字符实时修订，窗口/控件 focus signature 和公共前缀；不能保证真实文档版本或可靠撤销。 [api.py](https://github.com/franj/PhoneMic/blob/5f66dcb0fa790229e0d4b0df2389af674f483617/phonemic/server/api.py) HTTP+WS、ApprovalRegistry、SecureChannel；E2EE 实现/测试目录存在，完整握手与落盘 ACK→编辑器效果未核验。[text_corrector.py](https://github.com/franj/PhoneMic/blob/5f66dcb0fa790229e0d4b0df2389af674f483617/phonemic/utils/text_corrector.py) 用户词典确定性替换。Python Qt/网络依赖，v0.6.2 Windows exe 两个版本；另有 LGPL license 文件。
- [QAA remote_server.py](https://github.com/QAA-Tools/qaa-airtype/blob/66a2877691868b30a9203643cc32bc82f4f8be5b/src/remote_server.py) Flask/Tk，Windows paste、Cloudflare WS/AESGCM 解密函数；LAN 鉴权及目标效果待审，不能把 relay 加密推广到所有路径。Python pyproject 当前1.0.0 与 release0.0.4不同；Windows exe。静默时间只作 UI debounce。
- 落笔既有商业基线实际也开源：[bi-boo/luobi-nextype](https://github.com/bi-boo/luobi-nextype)。[relay server.js](https://github.com/bi-boo/luobi-nextype/blob/faa8ec69bed06defbe701ed46959572d84dcda08/relay-server/server.js) HTTPS/WS、内存配对码、JSON 信任关系、异步写盘；官方 README 声称 AES-CBC E2EE，未核验完整认证/密钥与篡改。官网 Android/mac 下载，Win/iOS 标敬请期待；源码有四端目录但最新 release 仅 arm64 dmg，不能以目录当可安装。独立试用、AGPL 审核，不引入 relay 作为必要服务。
### 专项模块 S（不等于远端输入）
- [Handy clipboard.rs](https://github.com/cjpais/Handy/blob/e95d488805ed95268f5f0e7482b806c4d9851d51/src-tauri/src/clipboard.rs) 粘贴串行锁、保存/恢复；[transcription.rs](https://github.com/cjpais/Handy/blob/e95d488805ed95268f5f0e7482b806c4d9851d51/src-tauri/src/managers/transcription.rs) streaming worker、finalize 与 batch fallback。Rust/Tauri+原生模型；独立离线基线，不移植全套。
- [OpenWhispr onDeviceDictionary.ts](https://github.com/OpenWhispr/openwhispr/blob/55b3cae1731363b1514d58fbcb697b5445fe5c02/openwhispr-mobile/src/lib/onDeviceDictionary.ts) 本地 prompt 预算与个人词典；[DirectLocalTranscription.swift](https://github.com/OpenWhispr/openwhispr/blob/55b3cae1731363b1514d58fbcb697b5445fe5c02/openwhispr-mobile/plugins/keyboard-extension/ios/DirectLocalTranscription.swift) iOS Parakeet 适配。Electron/移动端多模块，模型/子项目许可另验。未证明远端可靠发送。
- [CapsWriter clipboard.py](https://github.com/HaujetZhao/CapsWriter-Offline/blob/84912d5218ee5e51e216c54dc15a1cb0f466eb76/core/client/clipboard/clipboard.py) 安全复制/恢复接口；pyproject 有 pypinyin，音素纠错质量及具体算法仍待抽查与测试。Python+模型、客户端/服务器，不全量引入。
- [OpenLess RimeFuzzyPinyin.kt](https://github.com/Open-Less/openless/blob/10d8b533b4832d20f7354f60c46b7fdf3b4c9e95/openless-all/android/kotlin/RimeFuzzyPinyin.kt) Rime 键盘模糊拼音规则，不是语音音素纠错证明。AGPL 仅参考。
低热度源码：voice-keyboard rust/src/inject.rs 封装 Enigo 键盘注入；VoiceInput desktop/internal/transport/server.go 单 active client/PIN/WS。PhoneDeck 仅 tree/既有文档，未读具体源码。均不纳入生产。
## 商业应用 D
[豆包输入法](https://shurufa.doubao.com/pc) 官网多端、超级互传复制粘贴；不证明自动指定电脑目标上屏或外部 ASR API。[Typeless](https://www.typeless.com/) 多端语音与自动格式；[2026-08-26 iOS history sync](https://www.typeless.com/help/release-notes/ios/keep-your-history-synced) 是历史同步，不证明直接远程光标输入。[Nextype 官网](https://www.yuanfengai.cn/) 声称手机输入、电脑输出，见上述源码。三个产品均未安装实测、未确认地区/账号/费用。
## 本轮运行限制
实际调用 CodexPro open_current_workspace 返回 UNAVAILABLE / Connection failed；Mac96 Desktop tm_status 返回 UNAVAILABLE / SSE probe 429。当前环境无法完成真实手机、macOS/Windows 安装与真实焦点输入。未下载发布包、未构建第三方、未运行其测试；无 R 级第三方结论。继续使用 TEST/NEXT 合同，不把缺测试等同通过。
