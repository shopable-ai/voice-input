# 设置与聚焦直写离线验收

从仓库根目录运行。Python 3.9+ 可复算历史档案和合成反例。交付材料中的非 plain 手势格式另用本仓库的 Node 渲染函数核对。交付录屏需本机 ffprobe 读取视频流、音轨和可审阅时长。各命令只读档案，合成自测临时文件写入磁盘临时目录并在结束时清理。 [设置合同](../../../mobile-settings-overlay-acceptance.zh-CN.md#设置产品目标) · [直写合同](../../../voice-input-ui-acceptance.md#待交付批次的证据与离线复算)

~~~sh
python3 docs/research/voice-input/ui-acceptance-audit/audit.py archive
python3 docs/research/voice-input/ui-acceptance-audit/audit.py --json archive > /tmp/voice-input-archive.json
python3 docs/research/voice-input/ui-acceptance-audit/audit.py inventory
python3 docs/research/voice-input/ui-acceptance-audit/audit.py verify /path/to/evidence/manifest.json
python3 docs/research/voice-input/ui-acceptance-audit/selftest.py all
~~~

## 判定

| 退出码 | 含义 |
| --- | --- |
| 0 | 此次输入的全部适用检查通过。单案例合成入口的结果只适用于自测。`inventory` 退出 0 表示合同索引输出成功。 |
| 1 | 至少一条实测偏离合同，或证据中的字段、身份、时序、来源、哈希彼此冲突。其余待验行照常输出。 |
| 2 | 只有通过或待验，至少一条适用项缺可核验的候选装载、原图、读回、时标、回执或人工审阅。 |
| 3 | 清单结构、命令范围或参数不受支持。参数用法错误由 argparse 返回 2。 |

`archive` 从原归档入口定位 TAP、实际装载记录、字段和原回执，输出逐文件重新计算的 SHA-256 和原记录位置。归档中的通过限定于该历史版本、该装载和该实验路线。发布缺证仍逐平台给待验。`verify` 从待交付清单复算，默认要求正式 Expo Web、Android 真机、Mac4g 实机。iOS 若纳入交付须填写 `iosInDelivery: true`。`inventory` 列适用的专项、补充合同条目及门槛。原型、不同日期的实装或浏览器夹具可保留作为补充，候选的同批证据用各自正式入口提交。 [历史归档总入口](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/acceptance.zh-CN.md)

## 交付清单

下面是 `schema: 1` 的文件关系。`runs` 按平台登记，例中只列一个 Android 用例。缺失平台和条目的结果自动列待验。

~~~json
{
  "schema": 1,
  "scope": "delivery",
  "iosInDelivery": false,
  "artifacts": {
    "apk": {"path": "android/candidate.apk", "sha256": "完整 SHA-256"},
    "installed": {"path": "android/installed.apk", "sha256": "完整 SHA-256"},
    "identity": {"path": "android/runtime.json", "sha256": "完整 SHA-256"},
    "settings-entry-trace": {"path": "android/settings-entry.json", "sha256": "完整 SHA-256"}
  },
  "runs": {
    "android": {
      "origin": "android-device", "sessionId": "现场会话 ID",
      "device": "Pixel 5 用户 0", "platformVersion": "实际系统版本", "buildVersion": "待交付版本号",
      "candidate": "apk", "loaded": "installed", "receiverCandidate": "receiver-artifact-id",
      "receiverLoaded": "running-receiver-artifact-id", "identity": "identity",
      "cases": {"settings-entry": {"trace": "settings-entry-trace"}}
    }
  }
}
~~~

- 登记的路径相对清单目录。候选和实际加载各保留字节。Web 是主 bundle，Android 是实际包，Mac4g 是实际运行的接收器，`receiverCandidate` 和 `receiverLoaded` 为接收器产物及运行副本。身份原档应记录会话、`origin`、设备、系统、版本、`loadedSha256` 和 `receiverSha256`。身份记录再以 loadSource 与 receiverProcess 指向两个独立探针 JSON。加载探针的 kind 按平台填写 web-bundle-response、android-installed-runtime、macos-running-editor 或 ios-installed-runtime，并回读同一会话、来源、设备、系统、版本、loadedSha256。Android 同时记录 package、userId、signingSha256、embeddedBundleSha256、foregroundPackage、installedApkPath 和 launcher，前四项也登记在 identity。进程探针记录 kind 为 receiver-process、running、sessionId、binarySha256、pid、executablePath 及 version。Web、Android、Mac4g、iOS 的 `origin` 依次是 `formal-web`、`android-device`、`mac4g-device`、`ios-device`。
- 用例原档对象包含 `case`、`sessionId`、`data` 和 `scenarios`。子场景键见 [合同映射](contract.py)。每个场景记录 `sessionId`、`origin`、`appSha256`、`receiverSha256`、`locator`（段 ID、事件号或录屏时码）、`sources`（手机原图 `phone_before`、`phone_after`，按用例增加目标原图 `target_before`、`target_after` 和 `recording`，及 `trace`），和 `review`（审阅记录的附件 ID）。场景 `trace` 是另存的原事件 JSON，带同一会话、来源、两端哈希、`case`、`scenario`、`locator` 和 `events`。
- 人工审阅 JSON 记录 `scenario`、`locator`、`sessionId`、`reviewer`、`reviewedAt`、`status`、`observed`、`opened`（实际打开的原图和录屏附件 ID）及 `clip`（适用录屏区间 [起始秒, 结束秒]）。从原图核实未裁切的安全区、白面收口、遮罩及焦点，听实际 TalkBack／VoiceOver 状态与错误、核对按键或触控、路线和领读次数。人工审阅结果和可计算的行为都须满足。
- `data` 按 [逐项计算](verify.py) 和 [字段读回](readbacks.py) 的键填写。每个目标快照和接收器原回执用 `{"$read":"artifact-id","pointer":"/rows/0/receipt"}` 指向独立原件。`pointer` 为 JSON Pointer，可指向原文件顶层。写入字段至少保留目标、备用和对照全文，各字段身份及目标 UTF-16 选区。还须由独立字段读回给出应用、窗口、角色及来源。正例的起录捕获另带应用、窗口、原字段、全文哈希、认证身份、捕获有效性及选择。保护字段给原终稿和结果两组 UTF-16 范围，工具按编辑位移逐字复算。原回执以投递、原段、设备、配对 epoch、捕获 identity、内容哈希及回执 ID 对账。
- `clock` 以 ms 记录同一单调钟的 `id`、`captured`、`micOpened`、`stop`、`finalReady`、`decision`、`dispatch`、`apply`、`proof`。`events` 中的时标须关联 `clockId`、段、尝试、原事件号，并用 $read 读取原时标日志，派发／应用／证明关联原投递 ID，证明也关联原回执 ID。有模型请求时附 `modelStart`。采用／确定回退从 `max(stop, finalReady)` 起算，限 2400 ms。停录到证明、模型往返分别计量。音源分 `digital-wav`、`speaker-replay`、`human`，负载分 `cold`、`warm`、`fault` 或 `unclassified`，冷热凭开录前的实测驻留。样本足够时按最近秩给 P95，本工具以 n ≥ 20 为门槛。
- 合同补充项携带 `comparisons`。每个判断保留名称、合同预期和原始实际读回，用 `equal` 或闭区间 `range` 复算。原合同各分支须保留观察与定位，报告输出的通过条件取合同行。C11.1 另核对两种正常停录的原字段和菜单、浮层，C11.2 直接核对原 GET、电脑、原 ID 与回执。静默直接从该场景原日志 /takes 读取文稿与计数。审核者仍须逐项打开来源，确认补充条目的对照覆盖原合同的全部分支。离线哈希核对归档字节和登记的一致性，现场来源及人工观察由实际采集与独立审阅确认。 [C01–C12、AR01–AR06 与 P0](../../../voice-input-ui-acceptance.md#六位码配对后直接输入验收)

## 归档复算结果

| 归档和范围 | 预期与实测 | 判定 |
| --- | --- | --- |
| AR01 正式 Web 与受控切换 | 正式试运行授权前 0 POST，之后 1 POST、1 次推理、1 处预览编辑，重开文稿相同，电脑投递 0。保存和刷新共 11 个开关读回。两组夹具各 13 个唯一原 ID，保存 B 后 4.085／17.230 ms 中止在途 A。 | 已采集的分支通过。试运行前后全部持久态及待交付原生冷启待验。 [正式试运行](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/final-trial.json) · [切换原数据](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/deployment/ego-18672/segments.json) |
| AR03 冻结合成终稿及真实模型 | H14 误删有意应答「嗯，」。共享树基线、锁定候选、部署源码复刻各损伤 1/89。本组实际电脑目标证明 0。 | 已观察到保真偏离，归档失败。 [逐段保真复算入口](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/quality/acceptance.zh-CN.md) |
| 18868 独立开发夹具 AR03–AR06 | 32/32，48 个检查点实收 `02cca2ed…`，34 笔独立 DOM 实写，错字段、重复实写、真实推理各 0。 | 夹具通过。 [原 TAP](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/final/browser.log) |
| 18672 EGO 夹具 AR03–AR06 | 32/32，48 个检查点实收 `db038a86…`，34 笔独立 DOM 实写，错字段、重复、真实推理各 0。 | 夹具通过。 [原 TAP](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/ego-final/browser.log) |
| 18672 AR05 专项 | 2/2、实收 `8440863f…`，分别模拟页面隐藏和窗口失焦。原段 0 写。另有可见性中断后新段独立写入 1 次。 | 该浏览器场景通过。 [原 TAP](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/origin-18672/browser.log) · [新段原回执](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/recovery/origin-18672/ar05-resumed.json) |
| `db038a86…` 固定 WAV、真实 FunASR 和模型 | 6 次尝试，4 笔隔离 DOM 取得同笔证明，2 笔 ASR 超时且零模型 POST、零投递。停录至证明分别为 751.885、609.045、2723.110、2136.535 ms。有效终稿就绪和决定时标缺项。 | 逐笔档案复算通过。正式 AR02 外部字段和 AR04 整理预算待验。 [逐段原数据](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-ar01-four/linked.json) · [独立松手](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-ar01-hold-repeat/linked.json) |
| Pixel 5 用户 0 | 主机记录同签。候选实算 `bd6efc34…`，实装读回 `157fe6d9…`，候选装载 0。 | APK 档案一致性通过，候选真机设置和直写待验。 [候选产物](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/candidate-provenance.json) · [设备读回](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/native/field-readback.json) |
| Mac4g 路由 | `48448` 与原投递/回执定位到 OpenDesk 2.15.0 面板文稿。本轮新捕获、新投递均为 0。 | 面板归档路由复算通过。Notes 真正文和最后派发待验。 [运行端点及原读回](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/host-readback.json) |
| EGO 实体麦静默 | 4 笔中 2 笔超时、2 笔非空终帧。一笔实测文稿从 14 到 16 UTF-16 单元，另一笔非空终帧无独立末值。 | 有实测偏离，历史失败，候选实测待验。 [改稿原记录](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/physical-silence-third.json) · [交接记录](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/acceptance.zh-CN.md) |

历史等待按来源分开。固定 WAV 数字注入和外放收音各 7 笔，停录至证明中位 588.57 与 528.73 ms。真实同链真人口述 0 笔。另一次 S7 固定 WAV 冷机 1 笔 3966.79 ms、热机 1 笔 820.78 ms、注入故障 4 笔中位 1777.50 ms。冷／热文本模型探针各 3 笔，加载中位 1296.997／162.761 ms。各组逐段端点、样本数、范围、缺证与失败数见 `--json archive` 的 `stats`。所有这些历史组均少于 20 笔。归档共 **16 通过、2 失败、270 待验**，总退出码 **1**。 [原计时与音源口径](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/acceptance.zh-CN.md#四路复算与计时)

## 隔离正例与反例实测

从仓库根目录执行下表每条命令。正例与反例都由 [生成器](selftest.py) 在临时目录生成，文件及现场 ID 标为 `SYNTHETIC`。批量命令 `selftest.py all` 对每项断言实际 CLI 退出码与对应理由，全组符合预期时自身退出 0。

| 复算命令 | 合成数据变更 | 实测退出码和结论 |
| --- | --- | --- |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py pass` | 两次 Notes 合成读回，折叠光标与选区各一次。含 UTF-16 代理对和编辑后数字映射，原 ID 各一。 | 0，预算 1500／1100 ms，停录至证明各 1550 ms。另将这份档案直接交给 `verify`，范围被拒绝，退出 3。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py missing-image` | 删原始手机结果图。 | 2，缺原文件。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py missing-receipt` | 删接收端独立原回执。 | 2，缺原文件。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py wrong-build` | 加载字节换为另一版本。 | 1，候选和加载 SHA-256 不同。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py fixture-as-device` | 交付清单申请 Android，原登记为 Web 夹具。 | 1，平台与现场来源矛盾。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py panel-as-notes` | 路由改 OpenDesk 面板并申报 Notes 正文。 | 1，目标非备忘录正文。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py wrong-time-start` | 终稿先于停录，只用终稿作起点申报。 | 1，起点需取二者较晚值。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py budget-exceeded` | 正常结束与终稿都就绪后 2450 ms 才决定。 | 1，超过 2400 ms。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py mixed-clock` | 将整理决定时间移入另一进程的时钟。 | 1，原时钟身份不一致。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py duplicate-write` | 同一个原 ID 增至两次实写。 | 1，实际应用次数错误。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py silent-draft-change` | 实体麦静默样段增加一个字。 | 1，文稿变化。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py route-label-only` | 用例自称 Notes 正文，独立读回仍标 OpenDesk 面板。 | 1，读回的目标来源与原笔矛盾。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py silent-source-conflict` | 手填文稿相同，原静默日志记录改稿。 | 2，证据格式缺直指原事件的读回，禁止晋级。直接复算该实测改稿见 silent-draft-change。 |
| `python3 docs/research/voice-input/ui-acceptance-audit/selftest.py c11-tautology` | 以无关归档中的 0 等于 0 申请 C11.1。 | 2，缺浮层、菜单及两种实际写入。 |

## 独立反方复核

独立复核者打开两份完整矩阵和 AR05 专项原始记录，核对 32/32、32/32、2/2。每份完整矩阵 39 条写入快照对应 34 个唯一原 ID，另 5 条为后续检查点复记同一实写。复核了固定 WAV #144 的同笔 APPLIED / PROVED 与 2136.535 ms 停录至证明、Pixel 候选与实装摘要不同、Mac4g 仅面板原笔，以及静默 14→16。原始记录未证候选原生设置和冷启、TalkBack 实听、Notes 正文读回或同段整理决定时标。 [#144 段原件](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/linked/mac24-ar01-hold-repeat/linked.json) · [静默原事件](../../../../apps/voice-input-mobile/evidence/qwen-final-2026-12-05/web/physical-silence-third.json)

反方用实际未实装 APK 和浏览器日志申报真机，并加入无关的 C11.1 对照、假写的静默前后值及同文件多角色引用。早期实现的三个子项可伪通过，整单始终非零。补上独立加载探针、C11 固定读回、静默读取原日志和原件去重后，用同一反方输入复跑退出 1，三个伪通过均消失。C11 与静默的独立重放命令见上表。复核还提供了只有文件头的 MP4，交付入口用 ffprobe 阻断无可读视频或越界片段。合成脚本只证明工具在规定输入上的判定。独立审阅仍需核实设备探针、捕获方式、截图实际内容和有效朗读。全套待交付设备档案仍待采集。

## 交给现场执行的取证

1. 归档候选同渠道上机的实际加载证据及同轮 Mac 接收器。留三个短态的默认和适用紧凑原图、长内容首末原图、切页归零、真实软键盘及独立电脑浮层原图，记录触点、可见边界、每个尾距和底层滚动值。保留 TalkBack 正反向焦点、实际错误语音、关闭回焦，另记真实键盘轨迹。 [设置取证矩阵](../../../mobile-settings-overlay-acceptance.zh-CN.md#取证和判定)
2. 正式走麦克风、ASR 与文字整理授权拒绝、恢复和撤回，分别核对保存、核验、冷启、授权开关、试运行的零持久变化及零投递，补配对身份、错码、原位编辑、离线恢复与退出回焦。取真实撤权时标和同一请求旧回包对照。 [设置功能入口](../../../mobile-settings-overlay-acceptance.zh-CN.md#入口与设置功能用例)
3. 以正式配对和实际鼠标／光标字段完成真人实体麦松手、点停和无障碍启停。补真人静默复跑的实体音轨、结束释放和前后文稿。原配对 Notes 正文两轮依次做折叠光标和选区替换。保留手机文稿、真实 Notes 正文及选区、独立对照笔记、OpenDesk 面板、原投递 ID 和原回执。Mac4g 复跑最后派发边界，分别对改稿、移光标、切焦取原事件与零写读回，再做真实无注入正例。 [备忘录正文合同](../../../voice-input-ui-acceptance.md#系统备忘录正文直写验收) · [Mac4g 门禁](../../../voice-input-ui-acceptance.md#mac4g-跨应用焦点直写验收)
4. 同段保留正常结束、有效终稿就绪、模型开始、采用／确定回退、派发、应用、原始证明及撤权和迟到时标。断网、重启、失证重查原 ID、真实前后台与 Android 采集到限分轮复跑。独立 LF 和范围撤销各给原字段前后全文、选区、对照及对应原 ID。 [自动修复矩阵](../../../voice-input-ui-acceptance.md#自动文字修复直写验收)
