# 2026 年 12 月 27 日实时听写补验

同一生产 Expo Web 导出用于浏览器回归与本机真实 FunASR 回放。[JS SHA-256](web-build.sha256)一致，Chrome 159.0.8154.113。Android 另用原内测渠道 0.1.20（20）候选，见[签名、APK 和内嵌 JS 指纹](android-candidate.json)。以下证据按入口、识别方式和实际目标分开判定。

| 条件与预期 | 实测 | 结论及证据 |
| --- | --- | --- |
| 设计 HTML 应明确说明模拟。按住和轻点分别显示示例字幕，停后提交示例文字 | 两种手势均用预设例句和计时器，无麦克风及识别服务调用。提示在待机、录音和文稿中可读。Chromium 和 WebKit 共通过 6 项提示、6 项布局、48 次模拟提交 | 原型通过。[预览](../../../../docs/voice-input-visual-design/preview.html) · [窄屏原图](preview/simulation-320-hold.png) · [跨浏览器结果](preview/simulation.json) |
| 按住松手、轻点再点「停止」都应在停录前两次可读，只在原会话收尾后写一次 | 停录前由真实浏览器采集代码向模拟 WSS 发送增量。松手与点停的同一会话分别送出 38,570 与 54,442 字节并补齐尾帧。两笔原框从「前A旧B」更新为「前A中文 + English 🚀B」，下一行「后」、独立对照不变。各一次 APPLIED / PROVED，零新增自动窗 | 受控通过。[松手前](web/web-stream-partial.png)、[原框与回执](web/web-stream-proved.json) · [点停前](web/web-stream-tap-partial.png)、[原框与回执](web/web-stream-tap-proved.json) |
| 已保存旧 HTTPS 地址，有或无旧授权都应拦截 | 两笔均零开麦、零 ASR 请求、零投递。原地址可查看和改配，有旧授权仍可撤回 | 受控通过。[拦截原图](web/web-legacy-https-held-old-grant.png)、[有授权记录](web/web-legacy-https-held-old-grant.json)、[无授权记录](web/web-legacy-https-held-no-grant.json) |
| 只在停录后回首字的在线服务应判实时门禁失败 | 停前发出 32,640 字节，屏上只有「录音中」。模拟上游在原会话结束后才回首字，随后隔离原框写了一次。无新 ASR 连接，无整段上传 | 负例命中，实时项失败。[停录前原图](web/web-stream-final-only-live-failed.png)、[时序与回执](web/web-stream-final-only-proved.json) |
| 本机 Paraformer v2.0.4 用同一段非敏感 S7 数字样音验证实际增量和终稿 | 点停前依次收到「请 → 把马 → 克当文」，松手前另外收到「档放」。每段一个会话、终态和隔离写入。原始终稿均为「请把马克当文档放到首页」。主动启用词库的一笔写成「请把Markdown文档放到首页」。原框全文可读回，两个对照框不变 | 真实本机模型、数字回放通过。[点停前](funasr/S7-original-live.png)、[原框和对照](funasr/S7-original-fields.png) · [松手前](funasr/S7-dictionary-live.png)、[原框和对照](funasr/S7-dictionary-fields.png) · [完整回放报告](funasr/results.json) |
| Android 本机静音前缀、停录后首字不得授权正常定稿。在线到限不得正常提交 | 0.5 秒静音后跟 14.5 秒有声夹具，录中检查点失败，停后模型调用为零。第一条字幕迟到同样拒绝，已有可用字幕与有声覆盖的正例只补余段。模拟在线 60,010 ms 停录时未发正常结束、零文稿变更、零派发 | 隔离回归通过。[控制器探针](sender-probe.tap) · [离线单测](../../tests/offline-mandarin.test.cjs) · [Android 在线测试](../../tests/android-recovery/controller.cjs) |
| 手机以原包与签名保留候选构建 | 原渠道候选通过离线检查。USB 只读预检最终返回 `already-installed`，机主实装 APK 指纹与候选一致，中途出现用户切换。本轮没有执行安装、切换用户、启麦或更改设置 | 包身份核对通过。该二进制的原生表现待实麦验收。[候选摘要](android-candidate.json) |

`npm run typecheck` 与 `npm test` 通过，2 项现有跳过。生产 Web 的 `npm run test:ui:streaming` [8/8 通过](web-regression.tap)，含两个讯飞协议夹具的停录后修订测试。真实 FunASR 测试使用本机数字 PCM，不等同实体麦克风或真人口述。其他服务走本机夹具，未使用真实讯飞凭据或发送云端语音。候选的 Android 实麦、真实讯飞和实际电脑目标保留待验。
