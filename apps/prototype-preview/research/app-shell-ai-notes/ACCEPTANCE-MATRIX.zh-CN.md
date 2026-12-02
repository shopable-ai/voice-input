# R3.1 验收矩阵（候选，2026-12-03）
历史 R3 14组结果只对应旧 blob；见历史提交 6d680887。R3.1 受控 Chromium set_content + storage adapter（真实 localhost URL 被环境阻断），reduced-motion；[脚本](tests/test_r31.py)、[结果](tests/r31-results.json)。先前失败：设备 rail 遮挡、文本焦点不更新、重复装载脚本声明，已修正并复跑 12组 PASS。截图 5 张由脚本生成，随对话交付。测试数据虚构。
| ID | 验收场景 | 受控证据 | 未完成门禁 |
|---|---|---|---|
| U01 | 启动语音首页、抽屉74%/320、Esc | PASS mobile-home-drawer, mobile-home-screenshot | 正式原生动画/Back/读屏/焦点、安全区、短屏 |
| U02 | 当前稿两段乱序完成、依序追加、恢复 | PASS local-order-reload | 真实 ASR、SQLite、进程崩溃/撤销/清空、容量 |
| U03 | 电脑投递不写当前稿 | PASS computer-no-draft-write | 真机编辑器实际插入、无自动提交、真实回执 |
| U04 | 已知失败重试 | PASS known-failure-retry | 持久化同 ID/hash、幂等和重启 |
| U05 | 未知核对不重发 | PASS unknown-query-not-retry | 实际 receipt 查询、失败分支、同目标 FIFO 阻塞、多段 |
| U06 | 捕获期禁导航/切设备，松手后冻结旧目标 | PASS capture-gate-frozen-target | capture lease、目标编辑区域/授权变更、迟到、并行真实模型 |
| U07 | 明确当前稿保存副本，打开列表 | PASS explicit-doc-promotion | 权限、真实云保存失败/未确认稿、手机↔Web真实服务 |
| U08 | Web 新建编辑、自动保存、预览、模拟优化、恢复 | PASS web-create-autosave-preview-ai-reload | Markdown完整、候选真实 diff、拒绝/冲突、导出和删除恢复 |
| U09 | 搜索、列表收起 | PASS web-search-focus | 大列表、手机文档页、真正用户可用性 |
| U10 | 手机5宽+Web4宽无横溢 | PASS responsive-9-widths | 横竖切换、软键盘、大字体、所有命中区域/动画 |
| U11 | JS异常检查 | PASS no-pageerrors | 不等于安全性/生产通过 |
| P01 | 真机几十段连续输入、p50/p95 延迟、无漏/重/乱序 | NOT_RUN | 与 R2 基线对照，先用户实际输入，定义阈值；发生串写/丢段即失败 |
| P02 | 录音/取消/失败/成功/未知真实声震反馈可辨 | NOT_RUN | 保留 R2.5 合同，盲操试验，屏幕关闭/打断恢复 |
| P03 | 旧库与已有段、回执不变，无回归 | NOT_RUN | 读取现有正式测试与真机结果，禁止直接替换正式入口 |
| P04 | SaaS auth/owner/幂等/CAS/断网/崩溃恢复 | NOT_RUN | 独立云阶段，不阻塞核心输入 |
| P05 | 真 URL/file://、跨标签、触摸、无障碍和真人评审 | BLOCKED/PENDING | 不能以 adapter 替代 |
本候选仅模拟；本地稿与队列采用独立 browser storage 写入，非原子生产 journal，异常中断不能证明安全；模拟未知核对采用固定成功回执，不能推断真实编辑器状态。键盘空格路径、浏览器导出、全部手势、文档删除/撤销/清空、真实读屏、完整 Markdown 未测或未实现。各关键专项与综合≥95且真实门禁通过前不得合并正式交互或实现。
