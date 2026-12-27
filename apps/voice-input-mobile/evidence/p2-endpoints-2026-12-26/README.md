# 12 月 26 日 · P2 自动扫描配对与 TCP 48448

**建议 OpenDesk 原生 HTTPS 配对服务沿用 TCP 48448。** 手机按实际公告选电脑。独立 Go 接收器可以指定端口、动态分配或记住上次分配值。旧端、手填和测试保留各自端点。48449 用于验证兼容性，48448 被占用时不会自动改连 48449。详见[端口规则与依据](../../../../docs/voice-input-lan-pairing.zh-CN.md#查找如何取得地址和端口)和[PC11.1–PC11.6](../../../../docs/voice-input-ui-acceptance.md#mac96-自动配对扫描)。

**本轮隔离配对通过。** 两个入口各完成一次授权。已配对且在线，面板未绑定，投递 0 笔。Mac96 原窗、Android 真机首次配对和换网待验。P3 面板实收与 P4 外部应用光标写入均无新增签核。

## 双端连续记录

本机只读取 OpenDesk 2.17.0 对应的 `6c188234` 代码。在隔离副本使用原包 `startBound`、内存 PairingHost 和回环 TLS，未更改正式 `Start` 的接口约束。电脑端加载解包 0.14.3 经[提示补丁](../../../desktop-receiver/adapters/opendesk/receiver-0.14.3-port-feedback.patch)更新的面板脚本 `9f3990b64000`、原 HTML 与 CSS，浏览器代接原生控件。发送端为 Expo Web `a92dd1cd2d53` 和实际同源桥。发现目录仅注入一个对应回环监听的合成候选。两次运行各用新的临时身份，录制前将真码替换为 000000，复制只收集参数。未广播、未改系统剪贴板。

| 入口与时序 | 预期 | 实测与结论 |
| --- | --- | --- |
| [设置事件](joint/settings/events.json) · [电脑连续录像](joint/settings/desk.webm) · [手机连续录像](joint/settings/phone.webm) | 390 × 844 设置首配，重载从更多操作核对 | 发送端摘要 `c307517ebed0`、授权世代摘要 `b75b911ed0da`，双端匹配。明确选择的本地文稿保持。通过 |
| [更多操作事件](joint/more/events.json) · [电脑连续录像](joint/more/desk.webm) · [手机连续录像](joint/more/phone.webm) | 320 × 780 更多操作首配，重载从设置核对 | 发送端摘要 `600a4f11882e`、世代摘要 `d0373f8febf4`，双端匹配。面板不可用时去向仍为本地。通过 |

每轮按事件时间对齐两段独立视频。查找 1 次、点选 1 次，选择前 0 授权和 0 业务请求。选择后 `device.info`、`pairing.auto.start`、`pairing.auto.finish` 各 1 次，含重载在内 `health` 各 3 次，全为 200。每轮授权 0 → 1，换码后截止时刻不变。关闭扫描后仍保留一条授权。未观察到开麦、语音识别请求、文字投递或写入。

| PC11 与原图 | 预期 | 两轮实测与结论 |
| --- | --- | --- |
| PC11.1 默认关闭 · [设置](joint/settings/desk-closed.png) · [更多](joint/more/desk-closed.png) | 地址和复制匹配监听 | 400 × 420 开关关闭，复制参数与原窗均为 https://127.0.0.1:48448。通过 |
| PC11.1 主动开启 · [设置](joint/settings/desk-open.png) · [更多](joint/more/desk-open.png) | 仅限时免码，仍显示手动路径 | 出现约 02:00 倒计时，监听地址保持，授权 0。通过 |
| PC11.2 查找 · [设置](joint/settings/phone-found.png) · [更多](joint/more/phone-found.png) | 一条完整地址，无自动申请 | 两入口都可见电脑 A 与 127.0.0.1:48448。通过 |
| PC11.3 电脑读回 · [设置](joint/settings/desk-connected.png) · [更多](joint/more/desk-connected.png) | 显示发送端和连接状态 | Yulian Web 已连接，授权 1，截止未延长。通过 |
| PC11.3 手机读回 · [设置](joint/settings/phone-paired.png) · [更多](joint/more/phone-paired.png) | 分开反馈授权、在线和可写 | 已配对 · 在线 · 暂无法使用，说明面板文稿未绑定。通过 |
| PC11.6 跨入口 · [设置](joint/settings/phone-reload.png) · [更多](joint/more/phone-reload.png) | 原配对及选择不变 | 原授权世代相同，本地文稿选中，无第二笔申请。通过 |

## 端口占用与恢复

[原版 6 图](desktop/README.md)中，自占 127.0.0.1:48448 时没有误连，但只显示通用等待提示。[增量修复 10 图](desktop/fixed/README.md)在 360 × 420 和 400 × 420 复查。确认占用时原位说明端口、自动重试和取消方式，其他故障只建议检查，暂停后清除旧提示。占位端收到连接 0 次。释放后距失败 5052 ms 在原端口恢复，重建接收主机后地址和内存身份保持。补丁正反向检查、原有 85 项和新增 7 组通过。

[源码指纹](desktop/sources.txt)中，`ingress.go` 与 `pairing_auto.go` 和 Mac96 历史清单一致，`pairing.go` 和面板有差异。补丁只在 0.14.3 上验证。未改 0.16.0 或最近消息功能，未在 Mac96 启动或安装。

## 发现、点选与错误反馈

[合成 DNS-SD 输入和 Web 解析](checks/dns.json)的电脑名均为「电脑 A」。A 在 `192.168.1.40:48448`，B 在同 IP 的 `48449`。另有 A 同端点无 ID 的旧公告、B 的第二地址 `192.168.1.41:48449` 和不支持的 major=2。Web 从五条得到四条，再按完整端点和身份显示两行。[Android JVM](checks/jvm.txt)使用同一组主要地址，旧公告归并后保留三个端点供界面处理，身份有争议的端点不进入认证复网。系统 NSD 与真实 Bonjour 广播待验。

- 先按完整端点排除身份冲突，再去除已配对项并按设备 ID 合并。只有无 ID 的旧公告沿用按主机取较低端口的规则。新查找使用新结果，不会自动改选另一端口。
- [设置逐步记录](ui/trace-390.json) · [更多操作逐步记录](ui/trace-320.json) · [设置录像](ui/ports-390.webm) · [更多操作录像](ui/ports-320.webm)。手机 UI 使用受控网络响应。每一步记录候选、显示行、管理请求和开麦、投递数量。
- 点选后 `inspect` 带所选端点和设备 ID。校验通过才在原地址 `auto-start`，`auto-finish` 只携对应申请 ID。过期取消后另选一次才发新申请。见 [48448 设置](ui/handshake-390.json) · [48448 更多](ui/handshake-320.json) · [48449 设置](ui/handshake-48449-390.json) · [48449 更多](ui/handshake-48449-320.json)。两个 48449 用例的输入数组均与 Web 解析结果逐项相同。48449 成功为兼容夹具，真实 TLS 联调使用 48448。

| PC11 与原图 | 预期 | 实测与结论 |
| --- | --- | --- |
| PC11.2 同址同名 · [设置](ui/ports-390.png) · [更多](ui/ports-320.png) | 保留两个有身份的端点 | 四条公告合为两行，48448、48449 均可选择。通过 |
| PC11.2 身份冲突 · [设置](ui/conflict-390.png) · [更多](ui/conflict-320.png) | 同端点不同 ID 隔离，其他可选 | 提示冲突，仅剩 48449，旧公告和重复项未恢复 48448。通过 |
| PC11.2 全部冲突 · [设置](ui/conflict-only-390.png) · [更多](ui/conflict-only-320.png) | 零可选行，可重查或手填 | 提示、0 台、重新查找和手动填写均可见。通过 |
| PC11.2 重新查找 · [设置](ui/resolved-390.png) · [更多](ui/resolved-320.png) | 消除冲突后按新结果恢复 | 恢复两行，管理调用仍为 0。通过 |
| PC11.5 核址 · [设置](ui/fixed-wrong-port-390.png) · [更多](ui/fixed-wrong-port-320.png) | 点 48448，检查返回 48449 时停止 | 仅检查一次，提示无法核验，表单仍为 48448。通过 |
| PC11.5 核身份 · [设置](ui/fixed-wrong-id-390.png) · [更多](ui/fixed-wrong-id-320.png) | 返回另一 ID 时停止 | 仅检查一次，无申请和授权，不弹码框。通过 |
| PC11.5 申请冲突 · [设置](ui/fixed-busy-390.png) · [更多](ui/fixed-busy-320.png) | 409 提示正在处理其他配对 | 保留 48448，提示稍后重查，无完成请求。通过 |
| PC11.5 限流 · [设置](ui/fixed-limit-390.png) · [更多](ui/fixed-limit-320.png) | 429 提示尝试过多 | 保留 48448，要求稍后再试，无自动重试。通过 |
| PC11.5 拒绝 · [设置](ui/fixed-rejected-390.png) · [更多](ui/fixed-rejected-320.png) | 403 提示核对地址 | 保留 48448，无完成请求，取消后焦点回查找。通过 |
| PC11.5 同址第二行 · [设置](ui/limit-390.png) · [更多](ui/limit-320.png) | 选择 48449，错误不改投 | 图为 429。409、429、403 均仅检查并申请所选 48449，零完成、零码框。通过 |
| PC11.3 重新选择 · [设置](ui/fixed-paired-390.png) · [更多](ui/fixed-paired-320.png) | 拒绝后重新查找可正常配对 | 48448 检查、申请、完成各一次。仅一条受阻记录。通过 |
| PC11.4 到期 48448 · [设置](ui/expired-390.png) · [更多](ui/expired-320.png) | 410 回手动，保留地址 | 48448 保留，空六位码框已聚焦，无新增授权。通过 |
| PC11.6 再选 48448 · [设置](ui/connected-390.png) · [更多](ui/connected-320.png) | 重新选择方可另行申请 | 一次新申请和完成，在线、未绑定、去向本地。通过 |
| PC11.4 到期 48449 · [设置](ui/expired-48449-390.png) · [更多](ui/expired-48449-320.png) | 410 保留第二行地址 | 48449 保留，空六位码框已聚焦，无新增授权。通过 |
| PC11.6 再选 48449 · [设置](ui/connected-48449-390.png) · [更多](ui/connected-48449-320.png) | 独立申请只绑定第二行 | 48449 与 ID 2222… 一致，首次申请 ID 未复用，原 48448 无申请。通过 |
| PC11.6 [首次配对](ui/local-first.png) · [重载换入口](ui/local-reload.png) | 明确点选本地后，首次配对支持直写的电脑不改变去向 | 390 × 844 由设置添加电脑 B，重载后从更多操作读回，两次本地均选中。一次检查、申请和完成，开麦和投递为 0。通过 |

上表其余设置图为 390 × 780，更多操作图为 320 × 780。长内容需内部滚动，窄屏地址和配对状态可读。合计 60 张脱敏原图逐张打开核对，含双端 12 张、桌面前后 16 张和手机 32 张。末次 9 项专项运行与上表 32 张原图逐字节一致。[六段原片](checks/video.txt)已验证可解码。原生键盘、读屏与安全区仍待真机复查。

## 构建、对照和回归

仓库 `81a6df0` 上的工作树快照，Node 22.22.3、Chrome 159.0.8154.113、Playwright 1.67.0-alpha-2026-12-17。[实际源文件清单](checks/source.sha256) · [各轮测试脚本摘要、浏览器实载 SHA-256 和 37 项映射](checks/web-builds.json)。统计来自浏览器读到的主包响应。切换对照源码后重启 CI 模式的 Metro，未重启时仍读到旧内容的尝试不计入结论。

| 轮次 | 实载主包前 12 位 | 结果 |
| --- | --- | --- |
| [12 月 26 日原失败记录](../receiver-simple-2026-12-26/web-regression.txt) | 原失败页缺响应指纹 | 34/37。#31 未读到本地选中，#32、#34 未见 48449，未进入错误分支。此前 `f819a7b938f7` 不能确认为这三次实载 |
| [并行修复快照](checks/prior.txt) | `fedeb4254905` | 与[既有 11 项清单](../mac96-auto-pairing-2026-12-26/recheck/mobile.sha256)匹配，原自动配对 5/5 |
| [隔离旧逻辑对照](checks/control.txt) · [两文件摘要](checks/control.sha256) | `63b33e3eac90` | 同一测试 2/5。恢复按主机合并的旧逻辑并仅让多机路径继承本地选择，重现同一组 3 处超时。证明这两处逻辑足以复现现象，历史包的唯一根因仍未确定 |
| [旧集合](checks/regression.txt) · [补充布局](checks/layout.txt) · [首次合并](checks/final.txt) | `a92dd1cd2d53` | 37/37、另 13/13，加入两入口冲突后合计 52/52。保留原超时阈值，更新所选 ID 的请求断言 |
| [最终专项](checks/ports9.txt) · [最终合并](checks/full.txt) · [响应记录](checks/full.jsonl) | `a92dd1cd2d53` | 新增 48449 到期与重新授权后 9/9，最终合并 54/54。79 次载入均同一主包。原 #31、#32、#34 对应 #35、#37、#41，均通过。含手填、横屏、键盘、320 宽 200% 字体与受控投递回归 |

并行修复保留了不同 ID 的两行，并用 `pairedFromDiscovery` 让首次扫描配对继承明确的本地选择，按新授权世代持久化。本次进一步在已配对过滤前识别冲突并增加中英日反馈。Web 桥复用原授权前核对所选 ID 及同 ID 的已知公钥，手机核对返回地址和身份，IPv6 区域标识保持一致。

- [类型检查和 npm test](checks/checks.json)均通过，7 组 TAP 合计 371 项。[发现、桥与反馈专项](checks/bridge.txt)通过 49 项。缺少外部 `OPENDESK_INVOCATION_APP/lan-external.js`，跳过 1 项旧调用适配器测试。专项与项目测试有重叠。
- [Android 原生 Go race](checks/go-race.txt)通过，保留 Darwin 链接器 LC_DYSYMTAB 警告。[OpenDesk Go](checks/opendesk.txt)通过 7 组，包括在途失效、掉线重绑、限流和原授权保护。
- [Android 内测 0.1.20（20）](checks/android-unsigned.json)在隔离磁盘副本构建，原渠道配置，arm64-v8a，未签名，APK `c53312b3462f`，Hermes `14405d3f494f`。[包内核对](checks/apk-payload.json)通过，含发现、冲突处理与原生握手路径。未安装或覆盖原包。

### 复验与下一步

在手机目录执行 `shasum -a 256 -c evidence/p2-endpoints-2026-12-26/checks/source.sha256`。[离线复核脚本](checks/verify.cjs)检查历史用例、实载主包和双端事件。复跑 UI 时用本地 Playwright 和空闲回环端口启动 `npm run web -- 39641 39642`。在同目录另一个终端运行下列命令，结果写入新目录。结束后关闭本次 Web 服务。联合验证另见[驱动](joint/screens.cjs)、[回环接收器](joint/paired_test.go)和[运行脚本](joint/run.sh)，需要相邻 clawdesk 上述版本、原 0.14.3 解包根目录及空闲 48448。

~~~sh
export VOICE_WEB_ORIGIN=http://127.0.0.1:39641 VOICE_BROWSER_CHANNEL=chrome
qa=evidence/p2-endpoints-2026-12-26
node "$qa/checks/verify.cjs"
out=$(mktemp -d /private/tmp/voice-endpoints.XXXXXXXX)
WITNESS="$out/loads.jsonl" VOICE_RECEIVER_EVIDENCE="$out/ui" node --require "./$qa/checks/witness.cjs" --test --test-name-pattern='自动配对扫描' tests/web-receiver-target.acceptance.cjs
pattern=$(node "$qa/checks/verify.cjs" --pattern) && WITNESS="$out/full.jsonl" node --require "./$qa/checks/witness.cjs" --test --test-concurrency=1 --test-name-pattern="$pattern" tests/web-focused-delivery.acceptance.cjs tests/web-receiver-target.acceptance.cjs
node --experimental-strip-types --test tests/receiver-discovery-web.test.cjs tests/receiver-web-bridge.test.cjs tests/receiver-connection-feedback.test.cjs
~~~

下一批按 [PC11 真机表](../../../../docs/mobile-settings-overlay-acceptance.zh-CN.md#pc11-发现抽屉与原位编辑)在正式接收端与同签隔离手机资料核对监听、真实 SRV、两入口、取消与连点、自然到期、换 IP、冷启和 A 已选时添加 B。另验面板实收、系统备忘录原字段与对照、授权回执、撤销和提示音。默认 Darwin 条件写入能力仍不足，保留拒写。
