# 连接手机与隐藏收件 · 2026 年 12 月 26 日

**P2、P3、P7 在本机隔离环境分项通过。P4、P6 外部正文实写受阻，P5 部分验证。** 最后一轮扩测的 37 条 Web 用例通过 34 条，3 条配对断言超时，详见[原始测试结果](web-regression.txt)。未经真人实麦、Android 与目标电脑同批复验。

## 实际入口和版本

Mac24dev 上的 OpenDesk 2.17.0 开发签名宿主以 App Mode 加载已解包的 com.opendesk.voice-input-receiver 0.14.3 面板包。使用独立 HOME、测试身份和回执库。运行快照与 main.js 同为 424dcc3eb5b5，17 个打包文件逐项比对见[构建摘要](build.json)。Expo Web 的 Chrome 触屏视口 390 × 844，加载包 f819a7b938f7。浏览器使用合成音源与受控 HTTPS 识别结果，手动配对、桥接、OpenDesk 原生面板投递和原回执查询走正式接口。连接地址按本机真实监听 TCP 48448 核对。本轮未打开自动扫描授权。

[补丁](../../../desktop-receiver/adapters/opendesk/receiver-0.14.3.patch)以 OpenDesk d811e8e0 的 0.14.0 为基线。相邻 clawdesk 6c188234 的 0.13.1 没有改动。[并行记录](../mac96-auto-pairing-2026-12-26/README.md)曾观察 Mac96 的 0.16.0。不要用隔离包替换它。新版本须按源文件合并，保留原连接页的最近消息。未操作 Mac96 或更新手机。另一个含 Go helper 的开发包只验构建、签名完整性、参数和清单，不能用面板的实测证明它可直写。

## 配对与异常恢复

下列全尺寸图均已打开复看。码和地址已遮盖。测试在私有副本内暂时令回执库路径不可用，恢复原测试库后在同一进程操作。没有改动日用数据库。

| 入口与预期 | 实测 | 结论 |
| --- | --- | --- |
| [启动](desktop/blocked.png)、[400 点](desktop/normal.png)、[360 点](desktop/narrow.png)只显示连接控件 | 码、扫描开关、手动地址及复制同序，无旧页、测试区或返回按钮。手动码完成配对，复制值与当次 HTTPS 端点一致 | 本机通过，未覆盖实体网卡断开、自动免码和 2× 几何 |
| [连接反馈](desktop/connected.png)与[未绑定](web/unbound.png)应区分配对与可写 | 桌面显示 Yulian Web 已连接，Web 已配对、在线、暂无法使用，提示先查原笔再恢复。[托盘](desktop/menu-before.txt)有恢复操作 | 通过 |
| [恢复](web/recovered.png)只恢复可用性 | [菜单恢复项消失](desktop/menu-after.txt)，刷新后同一授权显示可写，仍选本地，零投递。改选面板、隐藏窗口并[重载](web/paired.png)后保持目标 | 通过 |
| [托盘唤回](desktop/tray.png)、[重复启动](desktop/reopened.png)复用同一实例 | 同一运行目录仅一份脚本快照，显示连接窗。收件后[菜单](desktop/menu-success.txt)有复制已收文字。终局复查全文 93 字节未变 | 通过 |

## 关窗后四笔实收

[发送端连续屏幕记录](web/recording.mp4)从重载后开始，未录入声音。桌面留有窗口状态采样、截图、主动复制后比对的全文和只读 SQLite 核验，缺少桌面连续录像。[逐笔时间线](web/record.json)含脱敏 ID、目标、授权世代、独立对照、UTF-8 半开范围和原生全文。测试读回后立即还原剪贴板，写入未使用粘贴。四笔投递 ID 各异，每笔只追加一次，均为 APPLIED / PROVED。核对同一面板身份、范围摘要、数据库的原 ID 和回执 ID。独立浏览器对照字段均保持「对照字段 🟣」。

| 操作与预期 | 实测 | 结论 |
| --- | --- | --- |
| [按住](web/recording0.png)录中零投递，[松手](web/release.png)仅追加本段 | 明早到南门。加 LF，范围 [0,19) | 通过 |
| [轻点](web/recording1.png)录中保留 19 字节，[停止](web/stop.png)仅追加第二段 | 晚上去图书馆。加 LF，范围 [19,41)。原 ID GET 返回同一回执，仍为 41 字节 | 通过 |
| [电脑连接 → 发送当前文稿](web/settings.png)一次发原始 Markdown | 含空行、列表、Emoji、尾 LF，范围 [41,67) | 通过 |
| [更多操作 → 发送到电脑](web/more.png)一次发同一全文 | 新 ID，范围 [67,93)，对照不变 | 通过 |

每笔现有语音区成功标签一次、电脑完成音数字信号一次。触发后没有新弹窗、核对、遮罩或手动关闭。原图直接截取。未核真人听感。早期两轮单台面板轻点不起录，修正 App.tsx 的 canTapToRecord 后实际触屏复验通过。

## 受控回归及缺口

| 预期 | 观察 | 结论 |
| --- | --- | --- |
| 本地去向不向电脑投递，无法安全写入不开麦 | [本地](fixtures/web-target-local-draft.png)、[无焦点](fixtures/web-missing-focus.png)、[安全阻断](fixtures/web-unsafe-health.png)符合预期。[阻断计数](fixtures/web-unsafe-health.json)中捕获、开麦、写入均为零 | Web 夹具通过 |
| 原字段连续输入，切焦拒写 | [松手](fixtures/release.png)、[停止](fixtures/stop.png)成功，[切焦](fixtures/refused.png)只保留本地原文，[字段](fixtures/fields.png)只含前两段 | 浏览器字段通过，外部编辑器待验 |
| 独立 LF、验证范围后撤销 | [换行](fixtures/web-newline-proved.png)、[撤销](fixtures/web-undo-proved.png)状态和请求符合预期 | 夹具通过，原生正例受阻 |
| 待查不重发，查证及允许重试不弹窗 | [全文](fixtures/menu-sent.png)、[待查](fixtures/pending.png)、[查证](fixtures/proved.png)、[恢复](fixtures/segment-after-recovery.png)状态符合预期 | 夹具通过 |

[测试汇总](tests.txt)含手机类型检查及 npm test、桌面 Go race 和从干净源码应用补丁后的 85 项测试。OpenDesk 的 internal/voiceinputingress 与 tools/phone-fixture/verify.js 通过。复建面板包时在独立的 d811e8e0 完整仓库根目录用 git apply --check 和 git apply 应用补丁，运行 node --test tests/voice-input-receiver/*.test.js。仅将小应用目录的 JS、CSS、HTML、清单与两份托盘图标装入同名目录，使用 app doctor 后以 -app 启动。直接运行防误写复测前先看[编辑器限制](../../../desktop-receiver/tests/p4-focused-input-review.zh-CN.md)。默认 Darwin 注册缺少能在执行写入时原子复核的编辑器，新增安全状态探测保留旧管理接口，不解除拒写。

**P2 后续** 先前 27 项 Web 回归通过，扩大范围后 #31 首配支持直写的电脑未等到本地仍选中，#32、#34 分别在设置和更多操作未等到同 IP 的 48449 行。根因待核。检查实际加载包与并行源码、去重和选择持久化，结合 TCP 48448 讨论自动扫描规则。保留独立 Go 接收器和旧配对兼容范围。用匹配版本重跑后再签核。P4、P5、P6 仍需正式条件写入路径、备忘录与 TextEdit 独立对照和真人实麦。
