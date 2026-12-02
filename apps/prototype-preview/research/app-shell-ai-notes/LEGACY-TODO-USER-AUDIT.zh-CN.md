# 源码审计：历史 Todo User 与当前 Voice Input

审计版本固定，不把旧系统的功能设想当源码事实。路径均相对于各自仓库。

## Todo User @ 4edb7d0b59f008684c43f6c6213cf46d8d6e548b

| 证据（路径:行） | 确认的行为 | R3 决策 |
|---|---|---|
| [document.vue:5–41](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document.vue#L5-L41) | doc-column 列表与 Vditor 正文，Ctrl+S | 借鉴列表→编辑，桌面三栏；重新实现 React UI |
| document.vue:146–173 | Vditor 右大纲；projectId 驱动 page 查询，首次选择一项 | 使用稳定文档 ID、分页及最近文档；不照搬首次强制打开 |
| document.vue:230–241, 270–335 | 新稿临时 ID，新增 add、已存 update、info 加载，Markdown/frontmatter 标签 | 借鉴新增/更新/详情边界，统一 UUID；保留正文原始 Markdown，不隐式解析并破坏正文 |
| [document-box.vue:84–90,166–195](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-box.vue#L84-L195) | project service、未分类、置顶项目、删除项目、按 projectId 导航 | 借鉴扁平分类和置顶交互；置顶项目不等于收藏文档；不迁移项目任务体系 |
| [document-ai.vue:169–186,283–335](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-ai.vue#L283-L335) | docId、Vditor 文本、add/update 保存，切新文档前先保存旧稿且失败返回 false | 复用保存屏障的行为；不复用旧麦克风、HTTP 明文 baseUrl、配对码存储 |
| [document-show.vue:9–20,117–123,162–165](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-show.vue#L117-L123) | 星形保存动作、Ctrl+S、配对配置 localStorage | 不把星形按钮误认成真正跨端收藏；不迁移凭据 |
| [types/todo.d.ts:67–84](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/types/todo.d.ts#L67-L84) | TodoDocument: 数值 id、title、content、desc、projectId、moduleId、userId、tags、top、recommend、cover、统计和时间 | 语义映射 title/content/timestamps；其他字段仅在未来明确导入时映射；不复用数值 ID 或推荐/任务耦合 |
| [service/document.api.ts:2–9](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/service/document.api.ts#L2-L9) | BaseService 装饰器 app/todo/document；调用 page/info/add/update | 客户端合同证据；服务端实现、授权、并发控制未核实 |
| config.ts:65–68; components/doc-column.vue:12–24,223,238; composables/useTodoPage.ts:144–185 | 文档及 AI 文档路由、滚动列与新增事件、Vditor 初始化 | 可借鉴组件职责；不迁移 Vue/Quasar 到 RN |

树检索未发现该提交中的明确后端 document entity/server 实现（不能证明其他仓库不存在）。未核实真正离线同步、文档版本恢复、幂等或云端权限。不能把旧 Vue 文件直接接入 React Native。

## Voice Input @ 08b2158b809fbfe98e60283b0d876f224f05b68e

| 证据（路径:行） | 实际实现与缺口 |
|---|---|
| [apps/voice-input-mobile/src/storage.ts:14–36](https://github.com/shopable-ai/voice-input/blob/08b2158b809fbfe98e60283b0d876f224f05b68e/apps/voice-input-mobile/src/storage.ts#L14-L36) | expo-sqlite、WAL/FULL，canonical journal，固定 docId=local-draft；document()/pending() 默认单文档。 |
| storage.ts:60–75,83–115,133–135 | trial/confirmation/恢复若干方法隐式 docId；edit/clear 已接受 DocumentRow。逐个去除隐式活动文档，不只改一个常量。 |
| [core.ts:5–21,30–44](https://github.com/shopable-ai/voice-input/blob/08b2158b809fbfe98e60283b0d876f224f05b68e/apps/voice-input-mobile/src/core.ts#L5-L21) | DocumentRow 含 id/generation/revision/body/sequence；reservation 绑定 documentId + documentGeneration + identityHash，canonical JS 已共享。 |
| [packages/voice-input-core/localDraftJournal.js:5–17,28–42,69–91,119–134](https://github.com/shopable-ai/voice-input/blob/08b2158b809fbfe98e60283b0d876f224f05b68e/packages/voice-input-core/localDraftJournal.js#L28-L42) | vi_document 多 ID 主键；创建/预留/按序 CAS append/编辑/清空可按 ID。清空增加 generation 并清理旧代 review；不能把 clear 当删除/恢复。 |
| [controller.ts:52–67,81,276–309](https://github.com/shopable-ai/voice-input/blob/08b2158b809fbfe98e60283b0d876f224f05b68e/apps/voice-input-mobile/src/controller.ts#L52-L67) | active busy；起录冻结文档 ID/generation/seq；写入及错误重试调用 Store。导航必须保护捕获 lease 与被冻结身份，不能让异步回调重新读取当前 ID。 |
| refinement/segmentStore.js:41–42,74–76,114–115,212–235 | 校验身份、代际、顺序；flushTrial(docId)；generation 变化触发清理。必须保留原始语音快照，不通过 clear 迁移。 |
| [App.tsx:104–119,139–180,292–313,526–594,692–696](https://github.com/shopable-ai/voice-input/blob/08b2158b809fbfe98e60283b0d876f224f05b68e/apps/voice-input-mobile/src/App.tsx#L526-L594) | Main 在 SafeAreaProvider 内，Web 手机框 maxWidth 480；现有 Modal+底部 sheet、more、状态和焦点；sheet maxWidth 560、width 100%。用户所述“95%”是观察，不是该源码精确 CSS。 |
| DraftToolbar.tsx:60–70,110–154,174–192 | 编辑/复制、右设备 rail，more 宽176；已有录音、格式、电脑、设置、清空等动作。左导航与操作菜单需划清，不能重复。 |
| apps/prototype-preview/voice-input.html:114–115,225,234–243,278–283,478 | 录音时设备点击保护、分隔条、设备/字幕层级、独立设置。正式 HTML 不改。 |
| PRD.md:169,416,478,522,543 | P0 恢复本地稿，P1 多稿；R1 不引入云；起录目标冻结；自动采用受门禁限制；既有 UX 未过全门禁。R3 是设计增量，不能擅开已有 R1/R2 门禁。 |
| NEXT.md:25–29,67,79,92–100,117–125 | 记录模型留出误改、R2.2 真机未闭合、Web 受控验证；原生 SQLite、真实投递仍部分/未验收。 |
| tests/interaction-lab/R3-BROWSER-ACCEPTANCE.zh-CN.md:3–25 | 历史 Lab 21/21 Chromium、兼容回归 PASS，但 UX_GATE_PENDING；仅模拟。不能复用为本专项通过证据。 |

结论：现有核心 journal 足以承载多文档；新增元数据、活跃文档上下文、按 ID 的 Store 服务、跨端版本和 sync outbox；不重造采集/修复/投递。

