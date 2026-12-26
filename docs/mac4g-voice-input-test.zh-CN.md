# Mac 4G · 手机语音直写接收端验收

## 测试目标

把窗口聚焦、文字写入、切窗和锁屏测试放到 `mac4g` 的桌面。当前电脑通过 SSH 管理测试文件和收集证据，通过屏幕共享操作远端窗口。实体 Android 手机使用正常入口，经私有局域网向 Mac 4G 投递。

手机配对一次。每次起录锁定 Mac 当时的前台应用、窗口、输入框、原文和 UTF-16 选区。按住说话后松手，或点击录音后点「停止」，有效终稿自动写入一次。下一段可切到别的输入框、窗口或应用。正式跨应用验收覆盖实际 Codex 双窗口及空草稿、TextEdit 和普通浏览器表单，逐笔对账目标全文、选区、独立对照、实际变更及原回执。

## 正式签核与解除条件

按 [正式 App 接线与状态](voice-input-ui-acceptance.md#电脑与本地文稿状态验收)、[M4G01–14](voice-input-ui-acceptance.md#mac4g-跨应用焦点直写验收) 和 [真机执行单](native-direct-input-run.zh-CN.md#mac4g-跨应用执行与取证) 复跑。五维量表为安装升级与权限 30、直写及零额外操作 30、异常恢复与防误写 20、快捷栏 10、报告与原图 10。每个子项满足现行条件且同批证据齐备时得全分，签核至少 95/100，同时要求原位升级及原身份续连、两种停录及动态落点、零误写及零提交、崩溃及去重、LF 和撤销、明确零写复制全部通过。 [五维子项及评分](../apps/voice-input-mobile/evidence/mac4g-cross-app-focused-input-2026-12-05/acceptance.zh-CN.md#评分规则)

- **编辑器能力。** Chrome 的 AXValue 和 TextEdit 的 AXSelectedText 已在最后复核返回后改变目标。恢复各编辑器的自动语音写、LF 或撤销，须先在编辑器执行侧实现原目标、全文、UTF-16 选区及捕获有效性的条件变更，再在 Mac4g 按 M4G07 复验。当前工作树默认拒绝聚焦文字变更，保留配对、管理及原 ID 查询。手机可选择「本地文稿」录音后手动复制。 [竞态与最终保护证据](../apps/voice-input-mobile/evidence/mac4g-cross-app-focused-input-2026-12-05/acceptance.zh-CN.md#真实图形会话的隔离诊断)
- **Intel 发行候选。** 正式 0.11.1 当前运行，保留其 helper、钥匙串、状态、配对及草稿。取得可信渠道签发的 x86_64 helper，支持 macOS 12，满足发行 Team、Developer ID Application 与固定标识 com.opendesk.voice-input-receiver.helper 的指定要求。先核对严格签名和打包门禁，再从实际 OpenDesk 入口做原位验证，复查原 SPKI、既有配对认证、原 ID 查询、图形会话辅助功能及冷启。 [签名打包脚本](../apps/desktop-receiver/scripts/package-opendesk.sh)
- **Pixel 发行候选。** 用原安装渠道取得同 Android 用户、同包、同证书且版本码兼容的标准包，包含实际待交付 JS。已有 Pixel 5 上的标准包保留。安装前核对设备和构建，原位更新后验证原草稿、设置和配对，再从原图标进入实际设置与录音入口。 [USB 原位更新门禁](android-usb-update-acceptance.zh-CN.md#安装前确认)

## 2026 年 12 月 4 日 · 钥匙串复现与 0.11.2 复验

唯一推荐的产品入口是 **Mac4g 菜单栏 OpenDesk 图标 →「Voice Inpu…」**。该入口启动接收器，配对或查看权限时才需要点「打开管理页」。Mac4g 仍实装 0.11.1。用户点「允许」后，管理端报告聚焦直写、辅助功能就绪、原配对 1 个、原回执 6 笔。0.11.2 目前是构建候选，正式发布签核阻断。 [允许后管理回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/installed-0.11.1-after-allow.json)

### 安装、升级与权限

0.11.0 与 0.11.1 的 Intel ZIP 都使用 ad hoc 签名，指定要求分别绑定各自的代码哈希。0.11.1 安装路径上的实际 helper 与当期 ZIP 的哈希及指定要求相同。严格签名校验仅验证该构建自身的完整性，两个构建的系统身份仍然不同。当前接收器在开监听前，以状态目录的散列作为账户名，读取登录钥匙串中的接收器身份条目。对该条目重新授权以前，配对的 TLS 服务及管理端点均无法启动。 [签名与实装副本](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/versioned-helper-requirements.txt) · [系统弹窗原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/keychain-prompt.png) · [Apple 指定要求说明](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements)

| 门禁 | 预期 | 实测 | 证据 | 结论 |
| --- | --- | --- | --- | --- |
| I05 原位升级后沿用身份 | 正常升级免重复询问，原配对、公钥和回执持续有效 | 0.11.0 → 0.11.1 升级需要登录钥匙串密码。用户点「允许」后原管理账本仍有一个配对和六笔回执，原浏览器的认证续连另见 E08 | [弹窗原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/keychain-prompt.png) · [允许后管理回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/installed-0.11.1-after-allow.json) | 免询问失败，管理端恢复通过，正式续连待验 |
| I06 指定要求与条目访问 | 用同一个隔离钥匙串条目和固定可执行路径验证更换构建后的访问边界 | Intel Mac4g 非交互读取。ad hoc 构建 A 读回成功，换构建 B 后返回 -25293，换回 A 立即还原。用同一个 Apple Development 签名身份与 identifier 重做，独立编译的 A、B 均读出同一条目。锁定后返回 -25293，解锁即恢复 | [Ad hoc 矩阵](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/keychain-adhoc-intel.txt) · [开发签名矩阵](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/keychain-development-intel.txt) | 根因复现通过，开发签名对照通过 |
| I07 发布签名和旧条目迁移 | 签发稳定 Developer ID 候选，按系统流程将原条目的访问权授予该身份，随后换另一份正式构建及冷启 | 打包校验固定 helper identifier、Apple Developer ID 证书链、Team ID 和指定要求。Ad hoc 负样本在出包前被拒。构建机仅有 Apple Development，Mac4g 无有效签名身份。已原生构建 0.11.2 Intel 隔离开发 ZIP。正式流程可在 Intel 构建机器编译 helper，交由持有生产私钥的签名机签名，再把已签二进制送回 Intel 环境验证及打包 | [发布拒绝回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/release-rejects-adhoc.txt) · [Intel 开发候选](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/intel-candidate.txt) | 发布阻断，正式迁移及连续升级待验 |
| I08 锁定、拒绝、取消、恢复 | 常规启动在后台检查。仅用户选择恢复时请求系统交互。系统拒绝或取消后显示实际状态 | Intel 隔离钥匙串锁定后可在解锁时恢复。Mac4g SSH 会话不弹窗并报钥匙串已锁定。OpenDesk 本机实窗用受控 helper 核对了恢复动作、等待和取消，实际系统弹窗的拒绝、取消和恢复仍缺正式候选原图 | [Mac4g 诊断](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/ssh-locked.txt) · [恢复原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/panel-fixture-keychain-recovery.png) · [等待原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/panel-fixture-keychain-waiting.png) · [取消原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/panel-fixture-keychain-cancelled.png) | 受控 UI 与锁定诊断通过，正式系统操作待验 |
| I09 首装、启动等待、缺辅助功能、冷启 | 就绪前禁用管理入口。取得管理状态后显示真实权限。冷启重用端口与 TLS 身份 | Mac4g GUI 会话以隔离状态启动 0.11.2 Intel 的真实 helper，首装及冷启均报告缺辅助功能，停止后状态探针失败。冷启保留端口，独立客户端实测两次 SPKI 相同。窗口的禁用、缺权与就绪来自 OpenDesk 本机的受控 helper | [Mac4g 取证](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/intel-candidate.txt) · [两次端口与 SPKI 原值](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/receiver-gui-intel-endpoints.json) · [启动原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/panel-fixture-startup.png) · [缺权原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/panel-fixture-accessibility-required.png) · [就绪原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/panel-fixture-ready.png) | 隔离实机与受控面板通过，原条目升级后恢复、辅助功能授权后恢复及正式安装待验 |

发布方案采用稳定 Developer ID 和固定指定要求，维护运行路径、现有钥匙串条目、配对账本及 TLS 公钥。旧 ad hoc 条目的首次授权仍须由 macOS 处理。系统提示中「允许」供单次访问。首轮迁移须验证「始终允许」只授予该签名身份，并用同一签名要求的下一构建验证续连。保留固定旧 helper 只能延续当前可执行文件，一旦它需要更新仍面临同一个授权问题。把密钥交给另一个长期驻留进程会新增进程间密钥操作边界。现有已签名发行路径支持稳定的指定要求，无须新增守护进程、重建身份或扩大钥匙串 ACL。 [macOS 钥匙串应用访问控制](https://support.apple.com/guide/keychain-access/allow-apps-to-access-your-keychain-kyca24346/mac)

旧款启动每次让系统选新端口；当独立接收器占用 Bonjour 时，原客户端无法自动获知新端口。0.11.2 首次启动把系统选定端口保存在接收器私有目录，之后在同一网络地址冷启仍使用该端口。首次从旧版升级时，客户端可能需要核验一次当前地址；仅在确认原设备 ID、公钥与已授权配对仍有效时复用。端口冲突会显示故障并等待重试。 [接收器启动](../apps/desktop-receiver/cmd/desktop-receiver/main.go) · [同机冷启对账](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/intel-candidate.txt)

### 协议、Ego 实麦与快捷栏

| 门禁 | 预期 | 本轮实测及结论 | 证据 |
| --- | --- | --- | --- |
| P04 正式升级后原协议身份 | 原客户端以相同公钥及配对代次认证，原回执可查询 | 正式 0.11.1 的回执仍在。独立开发候选证明同一构建冷启的公钥不变。跨正式版本的客户端认证及原 ID 查询仍待验 | [正式管理回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/installed-0.11.1-after-allow.json) · [候选冷启](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/intel-candidate.txt) |
| E04 上滑取消 | 松手前显示「松手取消」，松手后显示「已取消本段」，零新增、零写入 | 本地 Chromium 回放旧 CDP 参数 `button: 'none', buttons: 1` 时，在 `pointerup` 前丢失 pointer capture，复现「录音已中断」。改为 `button: 'left', buttons: 1` 后，回放正常取消且零投递。真实系统取消仍报告中断。0.11.2 正式实麦复验待验 | [旧轨迹](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/cdp-mouse-none.json) · [修正轨迹](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/cdp-mouse-left.json) · [修正后松手原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/cdp-mouse-left-result.png) |
| E08 Ego 续连和原生门禁 | 保留同一工作区与两个原标签。独立端点与正式端点分别复用既有配对 | 两标签沿用原窗口、地址和 granted 麦克风许可。Mac4g 独立接收器仍就绪且有一个配对。本地 18618 Web 桥未监听，两个原标签均无法获取桥接状态。Web 桥的配对凭据存于进程内存，重新启动会丢失原有会话。当前两条 Ego 链路不可用。同批 E01–E07、真人和适用原生验收继续待验 | [Ego 两标签核对](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/ego-recovery.json) · [独立接收器状态](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/independent-receiver.json) · [原生门禁](native-direct-input-run.zh-CN.md) |
| B02 空缓存 | 当前实装实例在原授权下报告空缓存。实际按钮显示零并禁用 | 0.11.1 正式实例和随包 helper 的哈希吻合。在原授权下调用 voiceBuffer.status 成功，enabled=true、count=0、revision=0。Mac4g 快捷栏 0.3.1-dev 的实际 AX 按钮为「语音缓存 0 段」，已禁用，原图角标为 0。0.11.1 通过 | [调用回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b02-status-receipt.json) · [当前安装](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b02-installed-versions.json) · [按钮原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b02-toolbar-button.png) · [AX 读回](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b02-toolbar-ax.json) |
| B03 焦点拒绝和当前实例 | 仅将可恢复且确定零写的终稿放入当前实例的缓存；原框及新焦点保持原值 | 0.11.1，用隔离临时配对从真实 TextEdit 切焦提交两个合成终稿，两次均为 NOT_APPLIED / REJECTED / FOCUS_CHANGED。全文、选区及对照不变，实际快捷栏从 0 到 1 再到 2。0.11.1 通过 | [实际 AX、全文及原回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b03-b06-live-evidence.json) · [复跑原字段原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b03-rejected-textedit-target.png) |
| B04 实际点击和剪贴板原字节 | 点击复制全部，按接收顺序保留原字节、尾部 LF 及 Markdown，复制不消耗 | 0.11.1，同一原授权下实际点原生按钮两次，独立核对原字节均为同一 79 字节，末尾为 0A。两次都核对编辑框和对照，缓存均保持两条。每次均核对原剪贴板随后恢复。0.11.1 通过 | [原字节、SHA-256 和两次对账](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b03-b06-live-evidence.json) · [复跑第二原字段](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b04-rejected-textedit-target.png) · [复跑对照原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b04-rejected-textedit-control.png) |
| B05 去重与非缓存路径 | 原 ID 重放去重，成功、主动取消及结果待查不新增缓存 | 0.11.1，同一 ID 查询和重放返回相同回执。成功实写样本 APPLIED / PROVED，账本仅多一笔，缓存维持 2。只捕获焦点而未提交的测试零新增。实测通过的子场景为同 ID 和成功；录音取消与 UNKNOWN 待验 | [逐笔回执和账本](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b03-b06-live-evidence.json) · [复跑实写原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b05-applied-textedit-target.png) |
| B06 撤权与冷启 | 被撤权来源的内容失效，旧会话不可复制，重启清理缓存 | 0.11.1，只撤销临时测试配对，实际按钮变为「语音缓存 0 段」且禁用，旧的唯一真实配对与六笔原回执保留，快捷栏原 Automation 授权仍有效。配对撤权后，用旧修订调用 voiceBuffer.copy 返回 STALE_BUFFER，剪贴板原值未变。接收器冷启后的缓存清理仍待验 | [撤权、清空和原配对对账](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b03-b06-live-evidence.json) · [旧修订拒绝及复跑账本](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b03-b06-images-evidence.json) · [撤权后快捷栏原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b06-toolbar-window-retake.png) |

快捷栏计数 1、2 的原生 AX 状态与实际点击已对账。正数角标的局部截图未取得；上表附复跑合成字段原图和空态按钮原图。

### 独立评分

| 维度 | 首轮 | 第二轮 | 补端点原值 | 终轮 | 终轮扣分与依据 |
| --- | ---: | ---: | ---: | ---: | --- |
| 安装、升级与权限 | 11/30 | 22/30 | 22/30 | **22/30** | 缺正式 Developer ID 出包、连续升级及冷启免询问 −5；缺旧钥匙串条目迁移后的原 TLS／配对认证及原回执查询 −3。见 I05–I09、P04。 |
| 直写及零额外操作 | 21/30 | 20/30 | 20/30 | **20/30** | 缺正式候选零绑定与双端自动直写 −6；缺原生真人口述、跨应用和适用 UI 门禁 −3；Ego 两标签均不能连接原桥 −1。见 E01–E08。 |
| 异常、恢复与防误写 | 9/20 | 13/20 | 13/20 | **13/20** | 正式上滑实麦待验 −1；缺实际系统拒绝、取消、等待及辅助功能恢复闭环 −3；缺候选切焦、待查及原 ID 恢复 −3。见 I08–I09、E03–E04。 |
| 提示词快捷栏 | 2/10 | 3/10 | 3/10 | **8.5/10** | 正式录音取消、UNKNOWN 不入缓存待验 −1；重启后缓存清理待验 −0.5。见 B05–B06。 |
| 报告和原图可复核性 | 7/10 | 9/10 | 10/10 | **10/10** | 两次隔离冷启、Intel 开发 ZIP、端口、TLS 版本和 SPKI 的原值已逐项对账。 |
| **总分** | **50/100** | **67/100** | **68/100** | **73.5/100** | **阻断签核。** |

首轮主要扣分来自升级弹窗与许可后证据不足、缺当前构建实麦和系统恢复、缺快捷栏实测。第二轮新增双版本指定要求与隔离钥匙串复现、许可后状态、面板和空缓存结果。两次隔离冷启的脱敏原值补回 1 分。0.11.1 的实际切焦、剪贴板和隔离撤权再补 5 分，旧修订明确拒绝且剪贴板原值不变再补 0.5 分。专家独立重算了剪贴板字节及样本哈希，并核对原回执、账本和隔离冷启原值。0.11.2 签核要求同批正式安装、原身份续连、零绑定、零误写及相关关键原图全部通过，且至少 95/100。 [冷启端点对账](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/receiver-gui-intel-endpoints.json) · [快捷栏原始数据](../apps/voice-input-mobile/evidence/mac4g-opendesk-recovery-2026-12-04/b03-b06-live-evidence.json)

## 2026 年 12 月 4 日 · Mac4g OpenDesk 安装后验收

正式入口为 Mac4g 菜单栏的 OpenDesk 图标 →「Voice Inpu…」→「打开管理页」。Ego 用六位码配对一次。每段开始时，接收器捕获 Mac 当前可编辑字段及其光标或选区。正常松手或点「停止」后，有效终稿自动写入原字段一次。绑定窗口是阻断项，绑定控件、目标选择、逐段确认、显式发送和电脑热键均须为零。关闭面板后继续接收，下一段可沿用同一配对直接换字段。

用实际安装构建复跑并打开 Ego 与 Mac4g 原图。每笔记录起录前目标全文和 UTF-16 选区、停录前投递计数、实际终稿和预期目标全文、后续焦点与对照、原投递 ID／回执和实际写入次数。界面成功须与 APPLIED / PROVED 和全文读回相符。切焦用例要求确认零误写。取消用例要求零新增投递。缺证据的门禁保持待验。实体原生手机的发布签核仍按 [正式 UI 验收](voice-input-ui-acceptance.md#六位码配对后直接输入验收) 执行。

### 安装启动

| 门禁 | 预期 | 实测 | 截图或回执 | 结论 |
| --- | --- | --- | --- | --- |
| I01 正式安装、菜单启动及运行副本 | 用 OpenDesk 安装 Intel ZIP。结果页显示版本。一级菜单启动，并能盘点实际运行的副本 | 在 Intel macOS 12.7.6 上，经 OpenDesk 2.10.0 build 1 原位替换并菜单启动 0.11.0。17 个已安装文件与 ZIP 一致，运行 helper 位于 `~/Library/Application Support/OpenDesk/voice-input-receiver/bin/desktop-receiver`。严格签名和 Intel `go test ./...` 均通过 | [安装核对](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/install-review.png) · [安装结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/install-result.png) · [构建、进程及 SHA-256](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/deployment.json) | 通过 |
| I02 管理页与六位码 | 管理页可核对辅助功能状态并生成六位码。Ego 用码建立配对，刷新沿用同一身份 | 正式面板打开管理页。隔离 Ego 页完成手填地址、身份确认和六位码配对。管理页显示一台已授权手机，健康为 focusedInput=true、input=ready。刷新仍显示「输入到 mac4g」 | [管理页](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/manage-paired.png) · [Ego 配对后](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/ego-paired.png) | 通过 |
| I03 辅助功能缺权 | 显示缺权原因和系统授权入口，恢复后可起录 | 本轮实际安装副本运行时辅助功能已授权 | [管理页](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/manage-paired.png) | 待验 |
| I04 零绑定窗口 | 面板和管理页不出现历史「绑定窗口」或目标选择。主路径无需确认、发送和热键 | 0.11.0 两个入口原图均无上述控制。正式实麦的整段操作按 E01–E07 单独签核 | [正式面板](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/focused-panel.png) · [管理页](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/manage-paired.png) | Mac 界面通过 |

0.11.1 Intel 已通过同一正式入口原位替换，并从「Voice Inpu…」启动。18 个包内文件与 ZIP 一致，运行 helper 同包、严格签名核验通过，Intel 上的 Go 测试通过。正式 helper 启动后请求访问原登录钥匙串中的接收器身份，当时等待用户在 Mac4g 点「允许」，管理端点尚未就绪。当时可继续使用的是 Ego「Mac4g 语音直写 · 可继续使用」中的原 127.0.0.1 标签页。已复核原页麦克风已授权，独立接收器辅助功能就绪、仍有一个配对。 [独立入口在线核对](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/independent-entry.json) · [安装核对](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/install-review.png) · [安装结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/install-result.png) · [菜单启动](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/menu-launch.json) · [运行副本和 SHA-256](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/deployment.json) · [钥匙串原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/keychain-prompt.png)

| 门禁 | 预期 | 实测 | 截图或回执 | 结论 |
| --- | --- | --- | --- | --- |
| I05 0.11.1 安装后续连 | 管理页就绪，辅助功能可用，使用已有钥匙串身份及 Ego 配对 | 菜单启动了正确的 helper。Mac4g 安全性弹窗请求登录钥匙串密码，管理端点未就绪 | [钥匙串原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/keychain-prompt.png) · [实际运行副本](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/deployment.json) | 安装、菜单启动及副本通过，续连待验 |

### 协议诊断

以下用例来自独立认证协议客户端和正式安装的 0.11.0 helper。文本为人工固定样本，焦点及正文由 Mac4g 的 TextEdit 实际控件读回。

| 门禁 | 预期 | 实测 | 截图或回执 | 结论 |
| --- | --- | --- | --- | --- |
| P01 光标写入与回执 | 目标中间插入一次，保留前后缀、Markdown 和尾部 LF，对照不变 | 起始为 AB、光标 1,0。写入两行 Markdown 一次，保留前缀 A、后缀 B 和样本文字末尾的 LF，光标 19,0。对照为「对照保持 🟣」。原 ID 为 89481e5c6c62，APPLIED / PROVED。原 ID 查询和重放返回相同回执 | [写入前](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/formal-protocol-before.png) · [实际目标](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/formal-protocol-written.png) · [对照](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/formal-protocol-control.png) · [全文及回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/protocol-readback.json) | 通过 |
| P02 切焦拒绝 | 捕获后切换焦点，原框和后续焦点零写入 | 原框 AB、光标 1,0，对照仍为「对照保持 🟣」。原 ID 为 61d5ce38795f，NOT_APPLIED / REJECTED，FOCUS_CHANGED。查询一致 | [原框](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/formal-protocol-rejected.png) · [对照](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/formal-protocol-control.png) · [全文及回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/protocol-readback.json) | 通过 |
| P03 关闭面板后继续接收 | 关闭接收器面板，正式 helper 仍可用 | 面板关闭后窗口列表为空。P01 在同一后台进程中完成一次真实 TextEdit 写入 | [运行副本](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/deployment.json) · [后台写入回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/protocol-readback.json) | 通过 |

### Ego 实麦

隔离页为 **http://localhost:18618/**，Ego 工作区为「Mac4g 语音直写 · 可继续使用」。浏览器复核麦克风许可为 granted，已选 Mac4g。测试使用实体麦克风收本机扬声器样音，经真实 FunASR 转写。原 **http://127.0.0.1:18618/** 标签页继续用于此前独立接收器的链路。两页的配对、文稿和设置各自保留。

| 门禁 | 预期 | 实测 | 截图或回执 | 结论 |
| --- | --- | --- | --- | --- |
| E01 按住说话后松手 | 停录前零投递。松手后有效终稿自动在原光标写一次 | 0.11.0。FunASR 终稿「今天下午开会」。TextEdit 从 AB、光标 1,0 变为「A今天下午开会B」、光标 7,0。对照不变，账本 3 → 3 → 4。唯一原回执 8b2fbb547962，APPLIED / PROVED | [Ego 录音](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z-held.png) · [Ego 结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z-result.png) · [Mac 起始](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z-before.png) · [Mac 结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z-after.png) · [对照](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z-ctrl.png) · [原回执及全文](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z.json) | 0.11.0 通过 |
| E02 点击录音后点「停止」 | 停录前零投递。点「停止」后自动写一次 | 0.11.0。点「停止」后收到有效终稿「今天下午开会」。TextEdit 读回「A今天下午开会B」、光标 7,0，对照不变。账本 2 → 2 → 3。唯一原回执 86873c6b3596，APPLIED / PROVED | [Ego 录音](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-click-rm47w-held.png) · [Ego 结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-click-rm47w-result.png) · [Mac 起始](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-click-rm47w-before.png) · [Mac 结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-click-rm47w-after.png) · [对照](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-click-rm47w-ctrl.png) · [原回执及全文](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-click-rm47w.json) | 0.11.0 通过 |
| E03 起录后切焦 | 有效终稿可恢复。FOCUS_CHANGED，原框、新焦点和对照均零误写 | 0.11.0。点击录音后切到对照文稿，再点「停止」。FunASR 终稿「今天下午开会」保留在 Ego。原框 AB、光标 1,0，随后焦点「对照保持 🟣」。账本 5 → 5 → 6，唯一原回执 0c8b0128f55f，NOT_APPLIED / REJECTED，FOCUS_CHANGED，实际零写入 | [Ego 录音](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-reject-ru0kn-held.png) · [Ego 结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-reject-ru0kn-result.png) · [Mac 起始](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-reject-ru0kn-before.png) · [Mac 结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-reject-ru0kn-after.png) · [对照](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-reject-ru0kn-ctrl.png) · [原回执及全文](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-reject-ru0kn.json) | 0.11.0 通过 |
| E04 上滑取消 | 本次已经真实收音，上滑松手后反馈取消。目标全文、选区、对照不变，账本无新增 | 0.11.0。收到临时「今天」，上滑试跑显示「录音已中断」。原框、选区、对照不变，账本 2 → 2 → 2。取消结果文案与预期有差异 | [上滑结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-cancel-rkhq7-result.png) · [读回及计数](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-cancel-rkhq7.json) | 0.11.0 上滑反馈失败 |
| E05 关闭接收面板后实写 | 关闭面板，继续沿用同一配对，正常结束后自动写一次 | 0.11.0。E01 和 E02 均沿用现有配对。待机窗口列表为空，后台 helper 持续运行 | [实际窗口列表](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/panel-windows.json) · [E01 写入对账](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z.json) | 0.11.0 通过 |
| E06 选区替换 | 只替换起录时的非折叠选区，保留选区前后全文 | 0.11.0。起录前为「A[REPLACE]B」，选区 1,9。终稿替换选区，独立读回「A今天下午开会B」、光标 7,0，对照不变。账本 4 → 4 → 5，原回执 3c0d13720a70，APPLIED / PROVED | [Ego 录音](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-choice-held.png) · [Ego 结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-choice-result.png) · [Mac 起始](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-choice-before.png) · [Mac 结果](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-choice-after.png) · [对照](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-choice-ctrl.png) · [原回执及全文](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-choice.json) | 0.11.0 通过 |
| E07 录完后换字段 | 原框已写入一笔。下一次主动起录沿用配对，只写入新字段一次 | 0.11.0。同一配对从 E02 切至 E01 的另一 TextEdit 文稿。E01 只在新文稿写一次。前一文稿复读仍为「A今天下午开会B」，光标和对照不变 | [新字段](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z-after.png) · [旧字段复读](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/previous-field-after-hold.json) · [原回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rmq1z.json) | 0.11.0 通过 |

0.11.0 试跑还出现停录后 FunASR 超时。对应音频帧已发送，目标和账本均保持原值。用较短的停录前取证流程复测通过的笔见上表。 [长按超时](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-hold-rjd56.json) · [点停止超时](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-click-rhqa7.json) · [切焦超时](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/real-reject-rojll.json)

E01–E07 以上结果归属 0.11.0。0.11.1 与 0.11.2 的关键路径复跑状态见本报告的 E08。

### 提示词快捷栏

快捷栏 0.3.1-dev 通过既有的 App Automation 授权使用缓存。缓存只接受仍可恢复且已明确零写入的终稿，按原投递 ID 去重，并有明确的范围和失效条件。用户显式点击麦克风才复制。成功直写、取消、结果待查各自保持原行为。

| 门禁 | 预期 | 实测 | 截图或回执 | 结论 |
| --- | --- | --- | --- | --- |
| B01 候选安装及操作发现 | 实装副本与候选匹配。正式聚焦模式注册 voiceBuffer.status 和 voiceBuffer.copy | 0.11.0 缺少接收器实例和两项操作。0.11.1 正式实装的聚焦模式实例注册两项，作用域分别为 metadata.read 和 content.read | [0.11.0 操作清单](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/toolbar-operation-discovery.json) · [0.11.1 运行实例及作用域](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/deployment.json) | 0.11.0 失败，0.11.1 通过 |
| B02 空缓存 | 已授权且操作可发现时，零条显示为空且禁用 | 0.11.0 缺少操作。0.11.1 已有原快捷栏凭据，调用已注册的 status 返回 OPERATION_FAILED，钥匙串弹窗出现且管理端点未就绪 | [0.11.0 按钮原图](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/toolbar-disabled.png) · [0.11.1 状态回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-focused-buffer-2026-12-04/blocked-status.json) | 待验 |
| B03 焦点拒绝后启用、来源及零误写 | 本次实际焦点拒绝产生一条可恢复缓存，按钮启用，来源是当前实装接收器。原编辑框和对照保持不变 | P02 与 E03 已证明 0.11.0 零写入，按钮仍禁用。0.11.1 等待使用当前配对复测 | [回执](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/protocol-readback.json) · [按钮状态](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/toolbar-after-rejection.json) | 0.11.0 失败，0.11.1 待验 |
| B04 显式复制和原字节 | 两条按接收顺序复制到剪贴板，UTF-8 字节包含 Markdown 和尾部 LF。连续复制结果相同且缓存数量不减，编辑框及对照不变 | 剪贴板独立读回等待 0.11.1 接收器就绪 | [操作清单](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/toolbar-operation-discovery.json) | 待验 |
| B05 去重与非缓存路径 | 原 ID 重放仍仅一条。成功直写、取消和结果待查均不入缓存 | 正式 helper 的成功重放已对账，快捷栏缓存路径待验 | [协议对账](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/protocol-readback.json) | 待验 |
| B06 撤权与失效 | 撤销授权后按钮失效。旧会话／修订无权限复制。重新启动后的会话不复用旧正文 | 0.11.1 等待隔离撤权及新会话验证。保留原快捷栏授权和配对 | [操作清单](../apps/voice-input-mobile/evidence/mac4g-opendesk-intel-2026-12-04/toolbar-operation-discovery.json) | 待验 |

0.11.1 源码和本地测试已覆盖缓存资格、每个会话一台配对设备、1 MiB 和 4,096 段限额、按投递去重、复制不消耗、授权与缓存有效性重验。Go 竞态测试通过。ClawDesk 有 448 项通过、2 项跳过。真实快捷栏的字节读回与撤权仍须按 B04–B06 签核。

[独立接收器的实麦记录](../apps/voice-input-mobile/evidence/ego-mac4g-mic-handoff-2026-12-04/acceptance.zh-CN.md) · [0.4.1 同机回环缓存及剪贴板专项](../apps/voice-input-mobile/evidence/mac4g-opendesk-prompt-cache-2026-12-04/acceptance.zh-CN.md)

## 目标机与候选

| 项目 | 2026 年 12 月 3 日观察 |
| --- | --- |
| SSH | `ssh mac4g` 已通过。目标为 Intel `x86_64`、macOS 12.7.6、16 GiB。 |
| GUI | SSH 用户与控制台用户一致，GUI 域已存在。经 SSH 转发已收到屏幕共享协议响应。在客户端登录后确认解锁。 |
| 目标应用 | TextEdit 1.17、Safari 17.6 和 Script Editor 均在目标机。 |
| OpenDesk | `/Applications/OpenDesk.app` 为 2.0.1。该宿主加载本轮 Receiver 的兼容性待验。 |
| 独立接收器 | Intel CGO 构建，最低 macOS 12.0，基线 `08b2158` 加本轮工作树。SHA-256 为 `09ede1c3924103d5bf54871e4345552f97d1bee0bfcbc7d892f4e826aafce664`。 |
| 远端测试目录 | `~/voice-input-mac4g-qa.cBnBIMkB`，内含接收器、校验文件及 Safari 合成表单。已在 Mac 4G 验证哈希和临时签名，回环模式启动并打开管理页面端点取得 HTTP 200，随后退出。 |

先从远端用户目录运行独立接收器，验证 Mac 4G 的系统权限、私网配对和真实写入。正式 OpenDesk 候选另做应用目录安装和冷启验收。Mac 只负责接收和输入。录音由手机完成，转写使用手机已配置的 ASR。

## 启动与首笔实写

1. 在当前电脑开一个终端保持 SSH 转发。另一个终端打开远端屏幕共享，使用已授权的远端登录。确认屏幕共享画面是 Mac 4G，随后只在该桌面操作测试文稿。

   ~~~sh
   ssh -NT -o ExitOnForwardFailure=yes \
     -L 127.0.0.1:15900:127.0.0.1:5900 mac4g
   # 另一终端
   open 'vnc://127.0.0.1:15900'
   ~~~

2. 在 Mac 4G 桌面打开 Terminal。将示例 IPv4 换成手机能访问的 Mac 4G 私网 IPv4，并选一个当前空闲的固定端口。后续复验使用同一绝对状态目录和端口，便于手填地址的手机在冷启后直接重连。

   ~~~sh
   qa_dir="$HOME/voice-input-mac4g-qa.cBnBIMkB"
   cd "$qa_dir"
   shasum -a 256 -c SHA256SUMS
   mac_ip=192.168.1.20
   ./desktop-receiver-darwin-amd64 -listen "$mac_ip:60866" \
     -state-dir "$qa_dir/state" -name 'Voice Input QA · Mac 4G'
   ~~~

3. 在 Mac 4G 另开一个 Terminal 窗口打开管理页。按页面提示进入 macOS 12 的「系统偏好设置 → 安全性与隐私 → 隐私 → 辅助功能」，允许本轮接收器。回到页面确认权限就绪、开启接收并生成六位码。遇到 Keychain 启动错误时，记录错误并复核该 GUI 用户的登录钥匙串。

   ~~~sh
   qa_dir="$HOME/voice-input-mac4g-qa.cBnBIMkB"
   "$qa_dir/desktop-receiver-darwin-amd64" -open-management -state-dir "$qa_dir/state"
   ~~~

4. 用支持当前焦点捕获协议的 Android 原生候选和 Mac 4G 连到可互通的私网。在手机「电脑连接」选择同名电脑，或用管理页显示的地址和端口手动添加。输入六位码，确认电脑在线，再关闭双方设置。记录手机包版本和接收器哈希。
5. 在远端 TextEdit 新建纯文本，输入 `A-prefix  A-suffix` 并保留尾部换行。光标放在两个空格之间。手机口述一句短句并正常结束录音，核对它自动进入原光标。保存测试文件并独立读回全文，核对前后缀、尾部换行和原回执。若需单独定位 ASR 或传输故障，可通过文稿发送入口投递固定样本 `甲 English 🎙️`，预期全文为 `A-prefix 甲 English 🎙️ A-suffix` 加原尾部换行。固定样本记为诊断证据。
6. 沿用同一配对继续下表。完成后回到本轮接收器的 Terminal 按 Ctrl+C 停止进程，断开屏幕共享和 SSH 转发。保留隔离目录供重启对账和复验。

## 重启与权限恢复

- 确认实际运行的接收器路径、SHA-256、监听地址和状态目录。用同一候选执行 `-open-management`，核对管理页显示的接收器名称和辅助功能状态。Pixel 显示「在线」时，仍需以接收器报告的辅助功能状态判断能否捕获焦点。
- 进程启动后未监听时，在同一已登录的图形会话检查 Keychain 询问。新二进制访问旧身份时若系统要求确认，处理该询问后再检查管理页。保留旧状态目录。需要隔离新候选时使用新的状态目录并重新配对。
- Mac 4G 使用「系统偏好设置 → 安全性与隐私 → 隐私 → 辅助功能」，添加并勾选步骤 2 运行的可执行文件。管理页确认权限就绪后切回合成文稿。若仍提示缺权，重新核对运行路径与授权项，并用同一个二进制、状态目录和端口重启复核。

## 关键 UI 与写入条件

| 用例 | 操作与通过线 |
| --- | --- |
| 配对与权限 | 用未配对的手机分别走发现与手动地址。Mac 显示正确电脑名、接收开关、辅助功能状态、六位码和有效期。错码及过期码给出可恢复提示，含前导零的正确码可提交。关闭设置和手机冷启后沿用已验证身份。权限缺失时给出系统授权入口。 |
| 自动投递 | 分别走按住松手、点击录音后停止，覆盖流式与整段 ASR。临时字幕阶段零投递，正常结束并取得有效终稿后自动写一次。过程态显示处理中，只有原投递 `APPLIED / PROVED` 且读回相符才显示一次「已写入」。同一段重复终稿最多写一次。 |
| 三款应用实写 | TextEdit 验证中间插入及尾部换行。Safari 打开远端 `synthetic-browser.html`，用多行框替换 `[REPLACE]`，再用单行框验证行中插入。到 Script Editor 临时正文再录一段。每笔在起录前聚焦目标。中英、Emoji 和多行 Markdown 用固定样本补足。独立读回前后全文和旁侧文本。 |
| 错焦点与敏感输入 | 起录后切到另一窗口、移动光标或修改正文，并复测短暂失焦后切回。另测 Safari 只读、密码、普通按钮和 Mac 锁屏。原框、新框和对照均零误写。有效稿件可恢复并有明确提示。取消、空音和 ASR 失败均零文本投递。 |
| 断线与回执 | 测暂停、写入前断线和写入后丢回执。恢复连接、焦点或重启时零自动补发。另切到一个对照窗口，重开手机按原 ID 查询。允许显式同 ID 重试时，原框至多写一次，新框零写入。重启接收器并复用状态目录，核对配对、暂停状态和原回执。 |
| 换行与撤销 | 独立换行在多行框中插入一个 LF。用带 Enter 事件和提交次数记录的测试表单验单行框零写入、零按键和零提交。撤销上一句只撤回已证明且仍可验证的原范围，保留上一段和独立换行。换框、手改、回执待查时零删除。候选缺少相应入口时按未通过记录。 |
| Mac UI | 正常窗宽与窄窗都能看清电脑名、接收开关、配对码、授权入口和阻塞原因。键盘可达且焦点可见。正常配对后的自动直写无需 Mac 热键、确认窗口或常开管理页。 |
| 手机 UI | 320 dp、200% 字号和软键盘开启时，关键操作可见或可纵向滚动到达。TalkBack 可独立完成连接、录音、换行、撤销和待查查询。正常直写从停止录音到写入的额外点击数为零。 [C01–C09 验收](voice-input-ui-acceptance.md#六位码配对后直接输入验收) |

每笔成功保留目标应用和控件、投递前全文与选区、预期全文、独立读回、对照值、脱敏投递 ID、回执和写入次数。Safari 在回执后点「读取合成表单全文」取证。真人口述、扬声器回放及受控 ASR 分别记录。截图遮盖配对码、地址和凭据。首轮 GUI 验收要求三个应用均完成真实写入，成功笔均精确写一次，拒绝笔零误写。正式候选按 C01–C09 签核。

## 2026 年 12 月 3 日 · EGO 浏览器模拟与远端实写

EGO 打开当日的 Expo Web，复用应用的录音 UI、文稿和电脑连接。控制合成 PCM、临时字幕及终稿，保留真实 TLS、六位码配对和投递回执。该历史构建停录后保存在本地文稿，通过「更多操作 → 发送到电脑」投递。12 月 4 日的 Ego 实麦构建已支持从起录到正常松手自动投递。 [录音分流实现](../apps/voice-input-mobile/src/App.tsx) · [直写门禁](voice-input-ui-acceptance.md#六位码配对后直接输入验收)

1. 通过 `npm run web -- 18548 18549` 启动 Expo Web。EGO 从本地回环打开页面，将 Mac 4G 管理页显示的私网地址和端口填入「手动添加」。检查身份，验证错码，再用有效码配对。浏览器留下一个已配置电脑状态。
2. 从仓库根目录把下面的合成音源脚本载入已打开 Expo Web 的 EGO 标签页，把 `1` 换成该测试空间的编号。在 EGO 的语音设置中「填入本机调试地址」，应用地址并授权识别和合成音源。刷新后重新载入测试脚本。

   ~~~sh
   {
     printf 'const spaceId = 1;\n'
     cat apps/voice-input-mobile/tests/fixtures/ego-mac4g-asr.mjs
   } | "$HOME/.local/bin/ego-browser" nodejs
   ~~~

3. 在 Mac 4G 允许隔离接收器，再让远端 TextEdit 的 `EGO-TextEdit-QA.txt` 取得焦点，光标置于 `A-prefix  A-suffix` 的两个空格之间。在 EGO 模拟「点击录音 → 停止」，确认临时字幕阶段零文本投递。从浏览器发送面板提交终稿。核对实际窗口、保存后的全文和原回执，确认只写一次，对照文档保持原样。
4. 切到远端 Safari，打开 [Mac 4G 合成表单](../apps/desktop-receiver/tests/fixtures/mac4g-safari.html)。从同一配对提交另一笔，覆盖多行替换、单行写入、只读及密码拒绝。在不同的测试中核对请求前后全文和对照值。附加换行用例由支持该入口的候选跑，检查单行框的 Enter 与表单提交计数均为零。
5. 浏览器侧覆盖桌面、390×844、320×568 且 200% 字号和 844×390，逐态核对配对、录音、处理中、写入、缺权和断线。操作可滚动到达，文本和焦点可见。EGO 的 CSS 尺寸结果与 Android 软键盘、TalkBack 分别记录。断线或丢回执时，旧投递只能按原 ID 查询或在协议允许时重试。

### 2026 年 12 月 3 日 · EGO 实测

| 检查 | 结果 |
| --- | --- |
| 目标与配对 | 通过。远端 GUI 域运行隔离接收器，EGO 通过真实私网检查身份。错码被拒，正确六位码后界面显示在线，Mac 管理状态有一个配对。 |
| 模拟录音 | 通过。正式 Web 捕获合成 PCM，显示一条模拟临时字幕，停止后收到一条模拟终稿并保存 `EGO 模拟识别 甲 English 🎙️`。 |
| 缺权限反馈 | 通过。尝试在正式文稿发送入口投递时，EGO 提示授权 Mac 辅助功能并保留原稿。Mac 账本有零笔投递，两份保存的 TextEdit 测试文件与初值逐字节一致。 |
| 缺权限面板版面 | EGO 的 390×844、320×568 配 200% 文字及 844×390 均无横向溢出。两个操作的高度分别为 45 和 44 CSS px。其他状态的布局矩阵待验。 |
| Safari 测试页 | 已复制到 Mac 4G。EGO 上验证页内读回与计数，一次手动按 Enter 产生一次按键和一次提交，其他字段保持原样。Safari 上的实际跨字段写入待验。 |
| 授权后的真实写入 | 阻塞。该 Intel 接收器返回 `permission-required`。TextEdit 首笔全文与 `APPLIED / PROVED`、Safari 跨字段实写和写入后的异常恢复待实测。 |

本轮使用隔离目录 `~/voice-input-mac4g-qa.cBnBIMkB/ego-run.SiSYbNxf`。在 Mac 4G 的「系统偏好设置 → 安全性与隐私 → 隐私 → 辅助功能」添加并勾选 `~/voice-input-mac4g-qa.cBnBIMkB/desktop-receiver-darwin-amd64`。授权后，切回隔离 TextEdit 文稿，沿用 EGO 原配对和已保存的终稿执行首笔。 [此前隔离实机记录](../apps/voice-input-mobile/evidence/focused-input-current-2026-12-03/acceptance.zh-CN.md)

## 2026 年 12 月 4 日 · Ego 实麦直写与独立启动

回到 Ego 工作区「Mac4g 语音直写 · 可继续使用」的 Voice Input 标签页。刷新后曾确认原六位码配对、麦克风许可及 FunASR 配置和授权均保留，目标「Mac4g · 语音直写」在线且可写。在 Mac 4G 聚焦可编辑文本框并放好光标，然后在 Ego 按住麦克风说话，正常松手。有效终稿自动写入起录时聚焦的原框。 [交接记录](../apps/voice-input-mobile/evidence/ego-mac4g-mic-handoff-2026-12-04/acceptance.zh-CN.md)

实测用实体麦克风收取扬声器样音，经真实 FunASR 流式识别。首次等待终稿超时，零投递。复测在录音中仍为零投递，松手后在 TextEdit 的 `AB` 中间写入一次，全文读回为「A语音输入验收南京飞过海面B」，对照文稿原样，原回执为 `APPLIED / PROVED`。样音中的「蓝鲸」被识别成「南京」。录音中上滑取消后，两份全文、光标和账本均保持原值。 [原图与对账](../apps/voice-input-mobile/evidence/ego-mac4g-mic-handoff-2026-12-04/acceptance.zh-CN.md)

接收器退出后，在 Mac 4G 已登录的图形会话中运行以下命令，重新打开专用的 Terminal 启动窗口。已有实例在线时可直接沿用。

~~~sh
open -a Terminal /Users/mac/voice-ego-handoff.d8x1wfwS/run.command
~~~

只读 SSH 已核对实际运行的进程和监听。`run.command` 在交接目录前台执行 `/Users/mac/voice-ego-handoff.d8x1wfwS/gui.py`，由脚本启动独立子进程 `/Users/mac/voice-mac4g-ui-20261204.oNWUAo/desktop-receiver-darwin-amd64`。子进程在指定私网地址监听，带 `-no-bonjour`，并复用 `/Users/mac/voice-ego-handoff.d8x1wfwS/gui-state`。使用期间可最小化这扇临时 Terminal 窗口。结束时在该窗口按 Ctrl+C，脚本退出时会终止仍在运行的子进程并等待其退出。重新启动后在 Ego 核对原目标在线。私网地址、配对码和凭据留在运行环境。

独立接收器以 SHA-256 `99645eff945647eee2f19d397186eacc74d2c41cf32d81dac81127c5ea9a01e9` 标识。Go 构建信息显示主模块为 `(devel)`，由 `go1.25.0` 为 `darwin/amd64` 构建，启用 CGO。Mach-O 最低系统为 macOS 12.0，`LC_SOURCE_VERSION` 为 `0.0`。元数据未提供接收器的语义版本或 VCS 修订。

联调注意事项。保持同一个 Ego 标签页，浏览器麦克风许可与识别服务授权都需要有效。确认本机 FunASR 的 /health 正常后，仍须用样音得到一笔实际终稿。识别超时先核对账本是否新增，识别字词偏差与电脑投递准确性分别记录。独立接收器本次以端口 0 自动选端口，重启后先在 Mac 管理页核对实际端点，必要时在 Ego 重新检查地址和身份。重载同一页面已验证，Web 桥接服务进程重启后的配对恢复未在本轮验证。

## Mac4g · OpenDesk 提示词快捷栏缓存兼容版

Mac4g 的 OpenDesk 2.10.0 已通过菜单安装并加载「提示词快捷栏」0.3.1-dev 与「Voice Input Receiver」0.4.1。0.4.1 面板仍显示旧版绑定控件。实测未绑定窗口时，本机回环两段消息均进入缓存。关闭接收器窗口后，快捷栏麦克风显示 2，点击复制后剪贴板与原文逐字节相符，计数仍为 2。这个结果适用于旧兼容版的缓存专项。当前免绑定的聚焦直写使用起录时的原焦点，任何要求用户绑定窗口的界面都不满足当前产品门禁。 [菜单原图与实测](../apps/voice-input-mobile/evidence/mac4g-opendesk-prompt-cache-2026-12-04/acceptance.zh-CN.md)
