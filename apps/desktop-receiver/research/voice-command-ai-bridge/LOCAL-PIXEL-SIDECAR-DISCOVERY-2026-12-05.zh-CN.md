# Pixel 5「配置电脑」独立安装与发现实测

2026-12-05，北京时间。Pixel 5，Android 13，USB 经 Mac24Dev。候选包 `com.shopable.voiceinput.mobile.r33statusqa20261205`，版本 0.1.0（1），ARM64。APK SHA-256 为 `53c6a20262f6f2dbdc57fb349d5c09563b5a17cd418e994350bed521593da0a8`。从隔离的状态修复候选仅切换 applicationId 后以 JDK 17、Node 22.19.0 执行 release assemble，Gradle 报 BUILD SUCCESSFUL；apksigner 验签成功。该 APK 早于正式工程提交 `1b1addfabab7536f138d46d5f2d4a059ee3c8ca6`，使用隔离手机候选协议。

| 实测 | 观察 | 结果 |
| --- | --- | --- |
| 独立安装 | USB 安装返回 Success。正式包、上次验收包与本次候选三个包均可查到安装路径。 | 通过 |
| 冷启动与设置入口 | am start 报 COLD。首页显示「电脑未配对」。点「打开设置」→「电脑连接」，实际显示「尚未配置电脑」。 | 通过 |
| 实际局域网发现 | 点「查找电脑」，先出现「正在查找电脑」，随后显示「找到 2 台电脑」。UI 树有 Mac96 和 Mac4g 条目，分别与本地及 SSH 核对的实际 LAN 监听者相符。 | 通过 |
| 原配对状态刷新与选择可写目标 | 独立应用为新安装，两条发现结果未进行配对或目标选择。历史报错对应的旧地址已另行调查。 | 待验 |
| 录音到 Codex 和历史动作 | 本轮只操作设置和发现入口。之前第 7 笔依然是唯一记录在案的这一通路实机试投，结果 UNKNOWN。 | 未通过 |

[脱敏实窗裁图](LOCAL-PIXEL-SIDECAR-DISCOVERY-2026-12-05.png) · [原状态诊断](LOCAL-COMPUTER-STATUS-2026-12-05.zh-CN.md) · [签名核对](LOCAL-PIXEL-APK-SIGNING-CHECK.txt)
