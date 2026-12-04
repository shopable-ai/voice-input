# Pixel 5 到 Codex 普通投递补测

本机回归的工程提交为 `d904c46546131518b85c90b717900c6b29cfbdd0`。此次实机使用已在并行验收中配对的隔离构建，生产发布结论仍待验。 [工程 CI](https://github.com/shopable-ai/voice-input/actions/runs/47373309822)

## 实装身份

- Mac24Dev 为 macOS 26.5.1 arm64。经 SSH 确认实体 Pixel 5 为 Android 13，USB 状态为 `device`。Mac24Dev 的前台桌面应用为 `/Applications/ChatGPT.app`，bundle 为 `com.openai.codex`，版本 26.1120.50957（30866）。该桌面未做本轮实写。
- Pixel 正式包 `com.shopable.voiceinput.mobile` 0.1.0（1）的设备 APK SHA-256 为 `f28c86ca9909cf7fd7a52706fcfd064d0bdfc13269f0f274821ac15f0cd5dbc8`，与并行报告记载的缺少内嵌 JS 构建相同。本轮保留原安装、签名和数据。实测用既有隔离包 `com.shopable.voiceinput.mobile.autorefineqa2026120404ba88f6` 0.1.0（1），设备 APK SHA-256 为 `f64c58747973b8e50f8e2e8e91ba83bc817fc516a7e6e7bafebd5c8cfce17e8b`。尚无该隔离 APK 对应正式 main 构建的证据。
- 文字目标为 Mac4g 上的 `com.openai.codex` 26.727.51351，macOS 12.7.6 Intel。沿用手机已经选择的 Mac4g 配对及一条接收器账本。接收器 SHA-256 为 `99645eff945647eee2f19d397186eacc74d2c41cf32d81dac81127c5ea9a01e9`。本次未安装或启用另一个接收器。

## 实测结果

1. 在 Mac4g 的实际 Codex 菜单核实 `文件 → New Window` 唯一可见条目，打开后独立观察到窗口数从 5 增至 6。新窗口仍显示上一轮合成草稿 `前乙🌱后`，切入新建的无源文件夹验收项目 `Voice Input R3.3 QA` 后也保留该文字。本次仅将光标放到此合成正文末尾，UTF-16 范围为 `5,0`。真实新对话和绑定就绪尚未证实，未提交 Codex 任务。
2. USB ADB 注入一次 6.7 秒按住和松手。实体麦克风通过空气录入 4.04 秒合成样音，手机使用已授权的 WSS 识别服务。持按期间原字段正文和光标保持，新增账本记录为 0。手指实触、真人口述、拖动和长段均待验。
3. 松手后接收器新增一条序号 7 的投递，脱敏 ID 为 `f192d0bd5331`。接收器回执为 `UNKNOWN / UNCERTAIN`，revision 1。独立 AX 读回同一窗口及 `AXTextArea`，正文完全匹配原合成草稿，选区仍为 `5,0`。未出现成功反馈。
4. 手机 SQLite 由 6 条 ACKED 出站记录变为 6 条 ACKED 和 1 条 BLOCKED，快照由 6 条变为 7 条。序号 7 的原始快照按 segment ID 精确对账。原文、请求正文、回执正文 SHA-256 一致，手机和接收器为同一投递。已留原文，未重试 UNKNOWN。视觉保留提示、声音及振动本轮未证实。 [脱敏回执和读回](LOCAL-PIXEL-CODEX-PILOT-2026-12-05.json) · [实际输入框和项目裁图](LOCAL-PIXEL-CODEX-PILOT-2026-12-05.png)

## 放行条件

Mac4g 隔离 Codex 写入候选的既有 EGO 对照证明该版应用可走候选的整框 AXValue 写入，并具有事后读回。独立审查指出，比较正文与实际 setter 之间的并发编辑仍可能被覆盖。OpenDesk 提示词插入路径有目标、草稿、光标及读回保护，实际输入依赖其键盘和宿主能力。此次未移植该路径，生产仍由原接收器负责。先解决终稿与 outbox 持久交接、原目标绑定代、前序未决阻塞和 Codex 并发编辑，再以来源可核验的手机和接收器构建复跑普通逐段与异常用例。

本次实机结论为 P0 失败。完整设备验收无通过分数。内部准备度沿用前次七角色平均 83.00，独立评审记录和工程 CI 结果见前次报告。正式快捷动作仍未接线，三类实际 launcher、手机确认和原文出口、真正的新对话、十段连续投递及完整故障矩阵尚未通过。 [前次分项及独立评审](LOCAL-ACCEPTANCE-2026-12-05.zh-CN.md)
