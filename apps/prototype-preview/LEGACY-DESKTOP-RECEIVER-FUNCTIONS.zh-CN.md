# Voice Input · 历史桌面接收器功能恢复与 MD 驱动需求基线

> R2.1 仅修正新版实现所有权：Receiver 在 [独立应用目录](../desktop-receiver/README.md) 中实现，旧恢复源码事实、观察结果和 LF/LB 编号不变。

任务 VOICE-INPUT-DESKTOP-RECEIVER-R2；日期 2026-12-01；前序 R1 c3b8ff386fcaa1598dab97bedc07de8e6d476e00。本轮用户提供 main.py、TextHelper.py、config.txt，解决 R1 的历史 handler 缺证问题。两 Python 文件自述从 aiPhone.exe Python 3.7 字节码重建，原始 exe/依赖/历史版本未实测；文件完整调用关系与历史手机源码高度吻合，不声称已核实原始发行物或真实 Windows 运行。
## 1 证据索引
SOURCE=实际恢复源码；OBSERVED=隔离调用结果；INFERRED=推导；REQUIREMENT=新版必须满足的用户能力；BLOCKED=待实机。
| 输入 | SHA-256（原始用户提供字节） | 证据 |
|---|---|---|
| main.py | de55356275cae3ae0c0e4a1c16878da8791b5b7fb48c17b051ba2b75c5beab81 | Flask routes、配置、全局 lastText |
| TextHelper.py | bbd07478abfd3c816deab634944a46690078a58edc5fcb921ea35166e3aa0877 | pynput、pyperclip、按键与选择算法 |
| config.txt | d62ae53ff98e05e5fb8d4a9d64c801b962135e55c23128ff34be22dbb8fab7b8 | 10 条快捷动作规则（4 搜索、6 应用/目录） |
历史手机 [document-ai.vue](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-ai.vue) L148–173、346–385、443–482、655–680、699–761、791–878、910–945、1038–1057。旧手机默认 http://IP:8088/text/input，GET query 字段匹配 main.py L31–110；桌面 main.py L118–121 绑定 0.0.0.0:8088。由此确认协议配套，不等于有加密/授权配对。旧 /text/check 存在但已见手机健康探测仍使用 /text/input；空请求返回 errno1000 的 JSON，旧手机非 null/truthy 当在线成功。旧 8 位显示器房间号与本 HTTP 接收器无认证关联。
未将原始恢复代码、Windows 个人路径或 exe 复制进仓库；保留摘要、hash、测试用例及证据，原始上传件仍需作为复跑输入。
## 2 历史系统执行链
手机手势+ASR→sendText/600ms候选聚合→GET /text/input→main.input_action→可选删除/前回车→格式构建→快捷动作匹配→append/replace→后回车→普通 JSON done。TextHelper.AddText 实际尝试 pyperclip.copy→Ctrl+V；doEnter 实际按 Enter；删除通过按键/选区/剪贴板，不是文本事务。返回 done 不是实际插入证明。main 启动时尝试打开包含局域网地址的外部网页；不得在新版继承此默认行为。
## 3 功能抽取与验收合同
每项有旧源码位置、用户目标、现代迁移与验收。旧行为缺陷不能成为产品合同，危险分支只在 fake/受控编辑器复现；不打开旧 LAN 服务，不复用明文远程键盘/命令能力。
| ID | 旧功能（SOURCE） | 用户能力 / 阶段一验收（REQUIREMENT） |
|---|---|---|
| LF01 | 启动、显示 IP、8088 LAN，main L7–28/118–121 | 独立 desktop-receiver 应用，自动识别可用 LAN 地址，真实手机发现/手工配对，独立于 ASR；认证 TLS，不上传 IP |
| LF02 | GET /text/input 无参报错，GET /text/check 返回 config ok，L49–51/113–115；手机 L699–761 | 专用可信健康，端口可达≠授权≠应用成功；错误码与手机 UI 一致 |
| LF03 | 历史手机保存/扫描 baseUrl，L346–385/731–761 | 记住已授权电脑、优先历史地址、DHCP同身份、手工连接、不自动改投；双电脑验收 |
| LF04 | 普通追加，main L92–96；TextHelper L12–18 | 一次语音最终段立即进入用户明确绑定且受支持的桌面编辑位置；连续3段逐段输入、无手工复制（受控编辑器真实事务）；中文/英文/emoji原样 |
| LF05 | origin+append，main L93–94 | 识别修订不重复输入、不丢相同词；手机最终段冻结，重复回调/同 ID 去重，两段同文不同 ID 均插入 |
| LF06 | replace，main L97–100；TextHelper L94–99 | 识别修订在手机段内完成；若已插入后用户主动修订，只对同文档代/范围/版本的旧段条件替换，冲突拒绝 |
| LF07 | 前/后回车、双回车，main L60–64/102–108 | 纯文本 LF/CRLF 与结构段落，绝不把远端换行映射成提交按键；单/双换行、标题前后验收 |
| LF08 | H1/H2/H3/H4、列表、待办、引用（手机 L930–945）+prefix/postfix（main L66–75） | 手机生成最终 Markdown，前后缀原样与结构空段合法；覆盖全部已确认手势，不重复格式化 |
| LF09 | wrapper 与标点，main L76–78 | 加粗等 Markdown 由手机确定性格式化；保留标点与组合，除用户确认规则外不改正文 |
| LF10 | doDelete=1，main L53–58；TextHelper L38–91 | 恢复“上滑删除”效率，但新版默认撤销上一条已确认段（含实际分隔符），不是猜测标点；当前有语音取消本段；可信静音才撤销；无锚点拒绝 |
| LF11 | doDelete>1 按字符数退格，main L58；TextHelper L94–99 | 仅受控编辑器中明确范围/版本的本地删除或替换；不开放远端任意按键/字符删除 |
| LF12 | reSendMd 传 reSend=1（手机 L469–471/833），main L36–46不读取 reSend | 用户显式发送完整文稿，新的 deliveryId；同一网络请求重试原 ID；全文默认插入，不覆盖既有文档 |
| LF13 | config 规则4种搜索，main L10–12/80–90，config L1–4 | 恢复可配置语音快捷搜索：单独动作意图、显式确认/桌面白名单、受控 HTTPS 模板+URL编码；普通文字永不触发动作；fake launcher验证 |
| LF14 | config 规则6种启动应用/目录，main L80–90，config L5–10 | 恢复快捷打开用户选择的应用/目录；只允许本机配置固定 capability ID、桌面明确授权及必要确认；无任意 URL/路径/命令参数；fake launcher验证，实际启动后续经授权实测 |
| LF15 | TextHelper.AddText clipboard→Ctrl+V，L12–18 | 支持快速自动输入到绑定编辑器；优先直接事务适配器；手动复制降级；不覆盖用户新剪贴板，不能证明效果不标 APPLIED |
| LF16 | TextHelper.delTextArray L21–30、delStrByAll L102–133 未见 route 调用 | 内部遗留非已证用户功能；不机械迁移，若需批量撤销另行设计；.length bug 不继承 |
| LF17 | 手机有声草稿上滑清空；L796–802 | 取消当前/撤销上一段明确区分，与现有 ASR-STATE-MACHINE §2 一致 |
| LF18 | 原服务缺身份/持久化/去重，main L14–17/31–110 | 新版必须补可信授权、持久 inbox/outbox、ACK、顺序、故障恢复、UNKNOWN；原功能不能以弱安全实现通过 |
LF13/14 阶段一先恢复需求、配置与受控测试能力，真实外部打开只在用户明确选择本地规则后验证；不以普通语音隐式触发，不与文本接收混用。未使用的 LF16 不列入必做。阶段一结束必须有真实手机+桌面实际插入路径，不接受只做收件箱冒充旧能力恢复。
## 4 两端差异与缺陷（必须改正）
| ID | 确认问题 | 证据及反向验收 |
|---|---|---|
| LB01 | 无认证明文 HTTP + 全网卡监听 + CORS；同网任何客户端可尝试触发 | main L15–17/31–32/121；生产禁旧接口公网/LAN暴露 |
| LB02 | 无参 errno1000 仍在线；缺 action 有 text 返回 done 但不粘贴 | L01/L09；新版严格 schema、可信状态 |
| LB03 | Python str.replace 全替换 vs JS 首匹配 | main L94、手机 L852；L06 甲乙甲→乙，手机参考 H03 为甲乙甲；最终段不按相同词去重 |
| LB04 | replace 按原始 lastText 长度退格，忽略实际包装/锚点，replace 分支忽略 wrapper | L07；新版受控范围+revision+hash，不盲删 |
| LB05 | wrapper 覆盖 prefix/postfix；桌面后缀在 Enter 前而手机在换行后；空 H1 与 H2+不同 | L10–L14；格式唯一真相手机端，R1.22产品规则优先 |
| LB06 | reSend 未解析；全局 lastText、并发/重启/多手机可能串扰 | L08；持久身份/序列/唯一ID；重试同操作 |
| LB07 | 文本前缀正则命中即 webbrowser.open；lstrip(name) 按字符集合剥除，搜索关键词可能被吃掉；先执行删除/前回车，命中后提前返回不做后回车/lastText | L16；字面配置、准确 removeprefix 语义、URL编码、独立动作意图/确认，不接受任意执行参数 |
| LB08 | 键盘/焦点/剪贴板竞争；clause 以100次选择+复制+标点推断，无文档/范围保证 | TextHelper L12–18/L38–91；L18仅 scripted clipboard；条件逆操作或拒绝 |
| LB09 | 非法数值 ValueError、负删除无效果仍 done、未限制循环/内容、配置行格式未验证、.length bug | L17/19/20；schema/限额、启动校验、删除未用 helper |
| LB10 | 请求/原文/剪贴板/目标打印、启动外部网页附 IP、无 durable ACK | main L36–47/119–121、TextHelper L75–85；隐私默认、只本机存储 |
## 5 实际检查结果与证据限制
两 Python AST parse 成功；当前沙箱没有 Flask、Flask-CORS、pynput，因此未启动真实服务。实际执行恢复源码 main.py（非 __main__，路由装饰器/Response 替身）和真实 TextHelper.py（keyboard/clipboard/browser 替身），config.txt 原样加载，未连接网络或实际桌面。20/20 断言吻合旧行为（含缺陷），详见 tests/desktop-receiver-r2/legacy-observations.json 与 README。不是旧产品真实运行或新实现通过。
下一轮按 LF01–LF18 逐项建 traceability（需求→接口→实现→测试→实际证据），按 LB01–LB10 反向验证缺陷不继承。R1 参考23项与本轮20项属不同层级，不相加冒充生产覆盖。

## 6 2026-12-04 源码归档与新增需求索引

本文件的原始 LF/LB 编号与历史隔离测试结论不变。此次已核查正式仓库中存在公开的 `apps/aiphone-legacy/` 与 `apps/aiphone/` 源码；不再仅依赖本文件摘要。关键代码、完整历史配置、手机链路摘要、现有 Go 动作合同统一提取到 [LEGACY-VOICE-COMMAND-SOURCE.zh-CN.md](../desktop-receiver/LEGACY-VOICE-COMMAND-SOURCE.zh-CN.md)。新增 AI 协同候选需求见 [VOICE-COMMAND-PRD.zh-CN.md](../desktop-receiver/VOICE-COMMAND-PRD.zh-CN.md)。不代表 LF13/LF14 已生产实测，也不改变旧缺陷或复跑门禁。

