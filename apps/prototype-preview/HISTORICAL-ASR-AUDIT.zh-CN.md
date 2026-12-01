# TodoUser 历史语音识别与延迟发送：源码证据
2026-12-01 · R1.23 接续依据 · 已读源码，未复测原生链路

## 1. 固定参考版本
参考仓库 [shopable-ai/todo-user](https://github.com/shopable-ai/todo-user)，main 提交 `4edb7d0b59f008684c43f6c6213cf46d8d6e548b`。本次只读核查；不修改旧产品。

| 文件与定位 | 已确认行为 |
| --- | --- |
| [document-ai.vue L651–690](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-ai.vue#L651-L690) | voiceResult 解析 data、origin、pgs、is_last。pgs=rpl 为 replace，否则 append；isTouchEnd 且 (is_last 或 origin 非空且等于 lastText) 时调用 delaySend，最终回包设 immediately=true。否则更新临时显示及 temp 消息。voiceEnd 为结束说话反馈，不代表最终文本已到。 |
| [document-ai.vue L791–863](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-ai.vue#L791-L863) | sendText：doDelete 且存在 text 时清空临时文字并返回；空文字且无其他操作时返回。通过 axios GET state.url（/text/input）传 text/origin/action/preEnter/doEnter/doDelete/wrapper/prefix/postfix/reSend，超时1000ms。无论 HTTP 请求成功与否仍调用 add2Md；lastText 在异步请求后更新。add2Md 将前后缀、回车及 wrapper 转为 Markdown，append 在 lastText==origin 时尝试去掉重复部分；replace 用字符串替换；doDelete 调用 delLastAword。reSend 不重复追加本地 Markdown。 |
| [document-ai.vue L910–929](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-ai.vue#L910-L929) | delaySend：immediately 时直接调用 sendText 并取消计时器、清空 delayArr。否则将候选 [sdata,mute] 入数组，仅在没有计时器时创建600ms计时器，到期 pop 最新候选、发送并清空。后续事件不会重新计时，因此不是传统 trailing debounce；是固定窗口的末项合并，终稿可提前触发。 |
| [document-ai.vue L980–1057](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-ai.vue#L980-L1057) | handleVoiceDown 生成 currSoundId、启动识别；handleVoiceMove 计算方向、反馈；handleVoiceUp 计算格式、写 soundDic[currSoundId]，以 showTxt 与格式进入 delaySend，再 stopVoice。 |
| [GameJoyPad.js](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/utils/GameJoyPad.js) | L144–185、L298–300：按真实触点测量位移和区域外松手；L342–347 是注释中的历史删除示例，不当作运行证据。 |
| [SpeechXunfeiPlugin.ts](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/app-plugins/SpeechXunfeiPlugin.ts) | startVoice/stopVoice 及 voiceResult/voiceEnd/voiceError 监听接口；TS 外层驼峰字段与 JSON 内层字段需按实际契约核对。 |
| [SpeechXunfeiPlugin.java L147–212](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src-capacitor/android/app/src/main/java/com/common/SpeechXunfeiPlugin.java#L147-L212) | onResult 读取 sn/pgs/rg，生成修正前 origin，rpl 时删除对应序号范围、保存本次片段并重新拼接，向 JS 发 data、pgs、origin、is_last。onError 发 voiceError/voiceEnd；10118 注释指出可能是权限问题，不能据此直接认定无语音。onEndOfSpeech 发结束事件而非终稿。 |
| [SpeechXunfeiPlugin.java L232–268](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src-capacitor/android/app/src/main/java/com/common/SpeechXunfeiPlugin.java#L232-L268) | VAD_BOS 与 VAD_EOS 均4000ms；dwa=wpgs 动态修正；标点开启。历史参数不直接移植。 |
| [SpeechXunfeiPlugin.java L286–320](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src-capacitor/android/app/src/main/java/com/common/SpeechXunfeiPlugin.java#L286-L320) | startVoice 清缓存并启动；stopVoice 调 stopListening 并返回 stopped；不能将停止请求的成功当作最终文本事件。 |

Blob 核对：document-ai.vue e5971ed668b239dde70aa1bd5c3f1e3de2c0d1fd；GameJoyPad.js 6270a26b94b922590b4cef7e8a06bb6229bcd767；TS 97dce0c657881c60604142635f656f524e36ae18；Java 9aed2a5924f7ac9fa3cfa5f4695b8afc93122366。

## 2. 历史执行链路与适用边界
起录 → partial/动态修正 → 更新临时区 → 松手锁定格式，将当前候选放入600ms窗口并请求停止 → 若满足松手后回调条件则更新候选，最终回包触发立即发送并清理缓存；否则窗口到期发送最近候选 → sendText → HTTP /text/input → add2Md。终稿可能在窗口到期甚至上一次请求仍在途时到达；并不保证只发送一次。旧接收端未核实，不推断已插入或幂等。

## 3. 反方审计线索（风险假设，尚未通过事件回放验证）
- 全局 timer、delayArr、isTouchEnd、currSoundId、soundDic、lastText 可能串段；全局候选窗口不能当可靠消息队列。
- 600ms到期先发部分结果，终稿迟到又立即发送，异步请求可能重叠、乱序或重复；lastText 的更新在请求完成后，不能保证正确衔接。按内容相等去重会丢掉连续两段相同的合法输入。
- replace 按字符串替换可能碰到更早相同内容，格式前后缀可能重复或丢失；核查原生序号排列、重复、缺片和 rpl 边界。
- doDelete 且 text 为空会走删除路径，但无结果、失败、权限不足和真实静音不是同一状态；晚到结果不得复活已取消段。
- GET 传输文字及失败吞掉异常不适合作为现代可靠投递的合同；接收端真实协议、身份认证、授权、去重、接收确认、实际插入及安全撤销均待核对。HTTP 超时后可能已产生副作用，禁止盲目重新发送。
- 4000ms VAD 与 600ms 合并窗口分别属于识别端点和应用提交策略；不能混为一谈。旧代码的实际目的还需对历史提交和时序证据验证。

## 4. 继承结论
继承实时临时区与正式文稿隔离、松手冻结意图、最终结果优先、动态修正、取消和反馈的思想；不要原样移植全局延迟数组或以 lastText 去重。分段状态机、最终快照、识别尝试隔离、可靠投递和安全撤销的要求见 [PRD](PRD.md) R1.23 补充。后续执行见 [R1.23 专项任务](NEXT-R1.23-ASR-DELIVERY.md)。

证据边界：仅历史源代码阅读；未运行旧 Android App，未核实接收端，未测延迟、重复发送概率或真实网络。以上风险需通过专项测试确认，不属于已修复事项。


## 5. R1.23 深度审计增补（2026-12-01）
- 复核历史固定提交的四文件。GitHub 路径历史仅 50a931bf5740a8a1420d4073adfdd1238adcd768（2026-08-02 clean snapshot，明确未导入旧GitLab历史）和 25a6b724dac9a8bd5c80b65bf3f29d42341aa1de（2026-08-04）。600ms 原始数值选取依据不可证；其实际语义已证。
- [25a6b724](https://github.com/shopable-ai/todo-user/commit/25a6b724dac9a8bd5c80b65bf3f29d42341aa1de) Java 从 Gson包装迁移到直接对象（L322–344），但 Vue L655–690 仍 JSON.parse(event.data)；TS L3–21 camelCase 与 Java success snake_case 不一致。P0 契约漂移，静态证据明确，尚未真机复现。Vue 无 voiceError 处理。Java L90–91、190–210 LinkedHashMap按插入顺序拼接，乱序/rg解析/共享缓存须验证。Vue L817–858 网络返回后更新lastText且失败仍add2Md；state.url在发送时读取，跨目标风险。风险不是已确认线上事故。
- 接收端：组织及四相关repo代码检索未命中 /text/input；已知 delaySend 检索也空且 incomplete_results=true，不能证明不存在。核查 todo-user 树3265项、voice-input完整树、opendesk master 树及 pkg/http/handler.go L302–335，未定位历史处理器。todo-admin-midway dev df17da6f87ebb4d414b2bbf9f5862cae70badad6 的 common/controller/app/text.ts 与 common/controller/ws.ts 为文本服务/Socket.IO，非已证实输入接收器。voice-input desktop/service/hotkey_server.go L45–68 是本地快捷键入口，main_standalone.go L741–742 是 / 与 /ws。旧接收端实际注入/ACK/撤销 BLOCKED；需旧电脑仓库/原GitLab或授权设备进程与源码映射。禁止试发旧GET到实际编辑器猜协议。
- 当前 Voice Input 审计基线 acd014ba328b8e6df8fc1259f067063c0e93eee4：[预览 L446–459](https://github.com/shopable-ai/voice-input/blob/acd014ba328b8e6df8fc1259f067063c0e93eee4/apps/prototype-preview/voice-input.html#L446-L459) 投递撤销模拟，L490–523同步处理，L560–629松手即提交样例；[HomeScreen L64–142](https://github.com/shopable-ai/voice-input/blob/acd014ba328b8e6df8fc1259f067063c0e93eee4/apps/mobile/src/screens/HomeScreen/index.tsx#L64-L142) stop/sendEndSignal后直接读已有React状态，未等待final；[AudioService L49–62](https://github.com/shopable-ai/voice-input/blob/acd014ba328b8e6df8fc1259f067063c0e93eee4/apps/mobile/src/services/AudioService.ts#L49-L62) 实时PCM TODO；[WebSocketService L48–65](https://github.com/shopable-ai/voice-input/blob/acd014ba328b8e6df8fc1259f067063c0e93eee4/apps/mobile/src/services/WebSocketService.ts#L48-L65) 过滤空文本终态，L99–138连接初始化不等于段初始化；types/websocket.ts L18–23缺段ID。services/funasr/server.py L153/245 HTTP接口不能假定与手机WS兼容。
- main 在审计期间前进至 9b1ddfe504b21b8cc1df4802dbd288128ce216da，仅前期资料/PRD/NEXT更新；已保留。现行 HTML blob f6dd814785f467c5ece1a142e242c2719cd72326 未变，标题R1.19；不能证明R1.22完整同步。既有UI不改。
- 设计结论、状态机、测试矩阵及错题库分别见 ASR-DELIVERY-PRD.zh-CN.md / ASR-STATE-MACHINE.zh-CN.md / ASR-DELIVERY-TEST-MATRIX.zh-CN.md / ASR-REGRESSION-CASES.zh-CN.md。模型26/26，生产未验收。


## 6. 可复现证据已入库
[独立模型、原始26项运行日志、复验和反方探针](tests/asr-r1.23/README.md)。历史模型存在三项可复现的简化缺口，不能直接移植到生产；正式设计合同不变。所有真实手机、ASR和电脑副作用验收仍待执行。

## 7. R1.23 差量复核（2026-12-01）
实际 main 1baf7485650852591eee1f5cef9e2082063334a9 比用户给出的 9b1ddfe504b21b8cc1df4802dbd288128ce216da 超前两次提交、未分叉；已有历史审计、四设计合同、模型证据和 R1.24 入口，不重复旧仓库无目的搜索。历史 600ms/4000ms、旧接收器、R1.22 原件的证据边界不变。
现有真实手机源码增量：WebSocketService 的 connect/onopen/onmessage/onclose/close/attemptReconnect/startHeartbeat 共用可变 this.ws，且无明确 generation、关闭授权或可取消重连句柄。AudioService 的 startRecording 在 native await 之后才标记 isRecording，stop/dispose 提前到达可能漏清理；同时没有真实 PCM 输出。实际基线两个 blob 的受控 TS 故障探针复现 S01–S12，详见 [原始脚本/日志](tests/asr-r1.23/README.md)。此外，HomeScreen 的直接 React 状态读取、无持久化文稿事务，以及 markdown.ts 的 processText 折叠空白、up 删除分支（入口空文本短路使该分支不可达）、down 直接换行不保留传入语音均需在真实已确认手势映射下复核；此处仅静态发现，未声称这些手势实际缺陷或真机事故。新合同以 R1.22 确认的产品语义为准，禁止直接把旧删除字符/行/全文的 sentinel 接上新静音撤销。所有历史接收器和真实 ASR 依赖仍未核实。
