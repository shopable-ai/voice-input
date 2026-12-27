# 2026 年 12 月 27 日实时听写 P0 回归

源码基线 1bc8b58 加本轮工作区。正式 Expo Web 在本机回环，接收端为隔离浏览器字段。真机无本轮候选实测。用例适用 [P8、P10](../../../../docs/voice-input-ui-acceptance.md#按住麦克风即时识别) 和 [C11](../../../../docs/voice-input-ui-acceptance.md#c11-投递入口与原-id-查询)。

类型检查、单元测试与服务发现回归通过，单元测试有 2 项跳过。浏览器聚焦直写完整套件 65/65、投递回归 15/15 通过，独立实时门禁由应用目录下的 `npm run test:ui:streaming` 复跑 5/5 通过。

同一门禁在 Expo 导出的生产 Web 包上再次通过 5/5，JS SHA-256 为 a1afa2b564c2e5cde03ca8cd44ed146c1f4f878a444bba79c65dc4dc3bf38cad。已复核[松手前](exported-web/web-stream-partial.png)、[点停前](exported-web/web-stream-tap-partial.png)、[点停后](exported-web/web-stream-tap-proved.png)及[旧授权被拦截](exported-web/web-legacy-https-held-old-grant.png)原图。两种停录的原字段读回与回执分别见[松手](exported-web/web-stream-proved.json)和[点停](exported-web/web-stream-tap-proved.json)。旧地址无授权、有旧授权两笔均零麦克风、ASR 请求和投递。生产包仍走本机隔离夹具，未部署。

| 条件与预期 | 实测 | 结论和原图 |
| --- | --- | --- |
| 按住说话，松手前在同一处显示两次增量，零提前写入。原会话补尾、一次结束、一个终稿、一次原框写入 | 两次字幕收到时已发 3,840、36,480 字节。总计 44,544 字节，短尾 384 字节。字段从「前A旧B」变为「前A中文 + English 🚀B」，下一行「后」及独立对照不变。同笔 APPLIED / PROVED，无自动窗或遮罩 | 受控通过。[录音中原图](focused/web-stream-partial.png) · [写入原图](focused/web-stream-proved.png) · [回执与请求时间线](focused/web-stream-proved.json) |
| 轻点开始再点「停止」，停前两次字幕，同会话终稿，写入前置条件同上 | 两次字幕收到时已发 17,280、49,920 字节。总计 53,588 字节，短尾 1,748 字节。原字段、对照和同笔回执符合预期，无自动窗或遮罩 | 受控通过。[停止仍可见时的字幕](focused/web-stream-tap-partial.png) · [写入原图](focused/web-stream-tap-proved.png) · [回执与请求时间线](focused/web-stream-tap-proved.json) |
| 已储存旧 HTTPS，分别有旧授权和无授权。尝试开录，提示改配实时服务，零开麦、零请求、零投递 | 两种状态均无新麦克风事件、ASR WebSocket、整段 POST、电脑捕获或写入。可从既有入口编辑地址。旧授权可撤回，不能再开启 | 受控通过。[有旧授权首页](focused/web-legacy-https-held-old-grant.png) · [旧授权维修入口](focused/web-legacy-https-repair-old-grant.png) · [有授权数据](focused/web-legacy-https-held-old-grant.json) · [无授权数据](focused/web-legacy-https-held-no-grant.json) |
| 实际 FunASR 01 用非敏感 S7 数字样音，各测点停及按住松手。停录前显示部分文字，保持同一连接并得到完整终稿 | Paraformer v2.0.4 在两次停录前均返回「请 → 把马 → 克当文」增量，截图可见「请把马克当文」。各一次结束和有效终态。原稿为「请把马克当文档放到首页」。显式开启词库时隔离原框得到「请把Markdown文档放到首页」。对照不变，两笔各自 APPLIED / PROVED | 本机真实模型、数字回放通过。[点停前](routes/S7-original-live.png) · [松手前](routes/S7-dictionary-live.png) · [原字段与对照](routes/S7-dictionary-fields.png) · [12 组记录](routes/results.json) |

FunASR 回放的 JS SHA-256 为 82d4d94ece7b882bbcc90510cb08d6246d5cc55c3bde238d21e285a0fcc04d86。Chrome 159.0.8154.113。停止到隔离字段应用分别约 1,283 ms 与 3,616 ms，第二笔含按住录音、词库和隔离投递。该时间是停止到写入，不能替代 VO-08 的识别终稿时延。样音注入采集边界，没有实体麦克风。讯飞、百炼与豆包在同一报告中走本机模拟上游。

本机普通话单测覆盖已识别前缀验证、短段无覆盖时拒绝、静音、只补尾、坏尾、取消和截断，无原生实麦时间或端侧识别质量结论。Pixel 5 USB 仅盘点，未安装、未修改机主设置。讯飞官网文档核对 V2.0 地址及 AppID、APIKey、APISecret。本机私有文件通过格式及权限预检，没有外发任何语音。云端权益、凭据实际有效性、同批真机两种停录、短句和词界准确率以及原生真实目标写入仍待验。
