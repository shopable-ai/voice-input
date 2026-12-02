# 下一阶段：VOICE-INPUT-R3A-LOCAL-DOCUMENT-SHELL

只在用户确认候选 UI 或补齐 UX 门禁后进入正式实现。执行前获取最新 main，核实本专项和并行 R2/R3 Lab、模型/真机任务，不重复。唯一正式手机 App apps/voice-input-mobile/，唯一正式预览 apps/prototype-preview/voice-input.html。本专项作为设计依据，不整体覆盖。先读本目录 README、数据合同、验收矩阵及正式 NEXT。

P0 本地：在现有 canonical journal 增加最小 metadata/revision 与 migration，保留 local-draft 及所有旧 operation/segment/confirmation/outbox；显式 docId 接口并做旧库/失败回滚/并发测试；controller 捕获 frozen ID 后所有后续回调按 ID。现有真实 ASR、AI 采用门禁、电脑配对/投递门禁不变。先完成本地基础验收，未通过停止新功能。

P1 Shell：增量 Modal+Animated 左抽屉，独立于稳定 Main runtime；分离全局导航和语音操作；5 尺寸/动画/焦点/返回键/盲反馈及设备 rail 回归；实现文档列表/编辑/恢复/冲突。只经用户确认再合并正式交互原型/PRD。P2 独立 Web Notes 使用同一数据合同与 mock sync adapter；没有授权不上传；不建真实云；生产同步另开专项。

本地 Codex 验收：git pull --ff-only（工作区有未提交修改则先记录，不覆盖），npm ci（按仓库说明），apps/voice-input-mobile npm run typecheck、npm test、npm run verify:legacy、npm run test:ui:i18n；运行已有 interaction-lab 及设备浮层/盲反馈脚本；按本目录矩阵补 SQLite 与 UI 测试，在正式 Expo Web 和已批准手机设备截图并测试。保留原文、段身份、旧稿 hash、commit SHA、命令与失败日志。对实际语音及真实投递必须使用明确授权测试，禁止模拟宣称真机成功。分项100分、算术均值≥95且所有关键门禁 PASS；失败保留证据、不给发布。

## 先完成 R3 UX 差量（不重复已完成设计）

在原型提交9d1835bf基础上，仅修正 README 最后一节缺口：捕获中禁同步；可感知同步中/失败；轻量分类和独立全文优化候选；缩短编辑工具栏；明确简化语音板不是正式规格。运行14组既有回归，再增补门禁/分类/故障/实际动画/真实URL及逐页截图、用户试用。未通过各项及综合≥95不进入正式入口合并。已有设计文档/源码审计不要重做。
