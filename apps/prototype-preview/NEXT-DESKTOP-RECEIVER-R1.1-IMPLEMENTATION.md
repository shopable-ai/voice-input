# GOAL：Voice Input · Desktop Receiver R1.1 — P0 真实安全接收闭环与受控插入尖峰

> **R2.1 架构裁决（2026-12-01）**：桌面接收器为同仓库内独立应用，正式实现目录 `apps/desktop-receiver/`，唯一后续执行入口 [NEXT.md](../desktop-receiver/NEXT.md)，目录及依赖边界见 [README.md](../desktop-receiver/README.md)。旧 `apps/desktop/` 为独立 GameJoyPad Desktop（录音/ASR/编辑器/快捷键），本专项只读参考，不在其 main.go、internal、配置、构建或进程中增加 Receiver。此前 R1/R2 的同宿主/同进程/旧工程内 receiver-only 分支等建议已废止。历史源码事实与共用通信/可靠投递契约仍有效；阶段一须验证真实自动输入及条件撤销，手动复制仅降级。 **本文件仅为历史研究执行合同，不再直接执行。**


> **2026-12-01 R2 接续更新：** 用户已提供历史 aiPhone.exe 恢复版 main.py、TextHelper.py、config.txt，旧 handler 接口已由实际恢复源码与20项隔离断言补证（原始发行物和真实Windows运行仍未证）。旧文中“未定位”是R1历史状态；新版两阶段顺序以 [R2设计](DESKTOP-RECEIVER-R2-DESIGN.zh-CN.md) 与 [R2执行合同](NEXT-DESKTOP-RECEIVER-R2-MD-DRIVEN.md) 为准，先按 [历史功能需求基线](LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md) 实现并真实验证，自动输入不再全部推迟至第二阶段。原R1安全/ACK合同保留。

任务 VOICE-INPUT-DESKTOP-RECEIVER-R1.1；正式仓库 https://github.com/shopable-ai/voice-input，main；以包含本合同的最新 main 为基线。原始目标：独立手机语音/手势Markdown/纠错→最终段→已授权电脑→可靠接收→主动复制→经本地授权的可证明自动插入。保留 R1.22 交互、R1.24 ASR，不改 NEXT.md 主线，不重复历史搜索。
先读 DESKTOP-RECEIVER-{PRD,API,ARCHITECTURE,TEST-MATRIX}.zh-CN.md、tests/desktop-receiver-r1/、ASR-STATE-MACHINE §2.3。已完成候选设计/关键源码审计/23项纯逻辑检查；综合93，未达95；旧 handler 未定位，无新线索不重复。生产未完成。
1. 构建与共用契约
   1.1 核验最新 main/本地修改，真实 go list/build/test、CGO/WebView、macOS签名/TCC；确定 --receiver 或同工程 cmd/receiver，独立于 ASR，保留19527 loopback。
   1.2 核对 mobile outbox sequence、字段/hash、身份/原目标重试差异，新增双方 fixture/契约测试，不改手势。
2. P0 安全传输与配对
   2.1 Go独立 receiver package/单实例/secure store/独立LAN HTTPS、pin、QR/完整手工邀请、桌面批准、epoch、撤销、健康。短数字码仅有 vetted PAKE 证据才开放，禁 insecure fallback。
   2.2 mDNS/手工地址、历史缓存、真实网络权限、双电脑/伪发现/DHCP/限速/取消；自动重连不补发。
3. P0 可靠接收与交互
   3.1 SQLite真实事务、严格JSON/hash/序列、重复/冲突、查询、取消CAS、容量、防重。go test -race、进程kill/restart、丢ACK、DB满、授权冲突原始日志；禁止把参考模型直接移植为生产。
   3.2 菜单栏/管理窗口、收件箱、主动复制、撤权、状态、隐私。真实手机发中文/英文/Markdown，重启/断线/换网，实际粘贴自有编辑器；RECEIVED不是APPLIED。
4. P1 最小尖峰（P0门禁后）
   4.1 受控编辑器版本/范围/hash、intent、实际proof、UNKNOWN、单租约。验证崩溃/焦点/撤销条件，不自动在第三方聊天/终端输入；未证平台禁用。
5. 验收交付
   5.1 DR01–DR48 分阶段 PASS/FAIL/BLOCKED；环境/命令/日志/失败根因/复测，至少100段指标（未测明确）；误投/误删/重复副作用/越权/静默补发/伪成功/丢稿否决。
   5.2 一次安全提交 main，核验实际SHA/diff，保并行提交。实际完成/未完成、角色评分及只剩余差量的下一轮。缺真机/依赖不得声称完成。
