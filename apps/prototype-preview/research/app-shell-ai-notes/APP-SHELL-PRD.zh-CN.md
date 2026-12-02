# 标准手机 App Shell

## 产品入口
启动不登录、不先选文档。恢复 lastActiveDocId（有效且未删除）或原 local-draft；不恢复上次打开的抽屉、弹窗或网页页面。左上菜单替代“更多”中的全局设置入口。右侧电脑 rail 位置和语义沿用正式原型；设置是抽屉内独立入口，现有录音、下一段格式等保留为语音页局部动作。不得在两个菜单重复显示同一全局功能。

抽屉：语音输入、我的文档、最近、收藏、回收站；最多 3 条最近文档；底部设置。列表搜索/操作不放进抽屉。点最近文档进入编辑，编辑页“继续语音”明确切换当前文档；首屏不增加阻塞。
 
## 宽度与动效
W=实际可用内容宽（扣安全区），D=min(round(W×0.74),320dp)。下表为不计边框的理论 dp，均同样使用320上限；95%只做比较，不推荐发布。

| W | 60% | 74% | 80% | 95% |
|---:|---:|---:|---:|---:|
|320|192|237|256|304|
|360|216|266|288|320|
|390|234|289|312|320|
|430|258|318|320|320|
|480|288|320|320|320|

60% 窄屏长标题拥挤；80% 留给背景的可见空间少；95% 弱化抽屉语义。74% 在 390dp 保留约101dp 可辨认背景。覆盖式 front，主页面坐标不动，遮罩32%；220ms ease-out 打开/180ms ease-in 关闭，不弹跳，不全屏边缘滑开。Reduced Motion 立即关闭/打开；长列表独立滚动、44dp 最小命中、SafeArea Insets、返回键/Esc只关顶层、遮罩关闭、焦点回归、屏幕阅读器隔离底层。

## 技术比较与决策
- React Navigation Drawer：成熟路由、front、drawerStyle、swipeEnabled；新增导航依赖与屏幕生命周期改造，可能重建现有语音树。适合将来复杂页面栈；本轮不引入。
- react-native-drawer-layout：受控 open/onOpen/onClose，可不更换路由；仍需依赖兼容与手势/动画验证。若手写可访问性成本超标，可独立 POC。
- 已有 RN Modal + Animated：优先，复用 Modal 与焦点、SafeArea、返回处理；透明 Modal 独立 host，Animated translateX/opacity，不改变 Main/Controller/Store 实例，不使用 pan handler。网页端使用现有 web pointer 限制。缺点：自负焦点/Back/读屏/动画取消测试。

官方 API 参考（2026-12-03 核对）：https://reactnavigation.org/docs/drawer-navigator/ 、https://reactnavigation.org/docs/drawer-layout/ 。最终依赖与 Expo 版本兼容在生产 POC 核验；未安装新依赖。

## 层级和门禁
主页面（语音区及本地文稿）→ 右设备 rail（沿用原层级、录音中禁止点击）→ 单一 OverlayCoordinator（drawer OR settings OR devices OR format OR pending-review），不同时存在多个可交互遮罩。设置从抽屉进入时替换抽屉；关闭回触发位置或菜单。实时字幕/手势视觉层沿用原合同。

CAPTURING/STARTING/FINALIZING 或 pointer/lease 未释放：锁导航、设备、切文档；关闭弹窗不自动开始录音。松手、capture lease 已释放且后续异步任务身份固定后，可导航到其他文档；后台处理不因路由卸载。正式控制器仍单 active 时先保留更严格 busy 门禁，不宣称已支持连续并行；不得靠清空 busy 绕过。文档切换先 flush 本地编辑，失败停留并提示；不取消未决段，不重置目标设备，不触发发送。冻结视图回调只更新所属文档。

验收：5 宽度、短屏、横屏、字体放大、屏幕阅读器、返回/ESC、遮罩、快速反复开关、录音交错、主页面坐标/设备位置无变化。正式集成需保留现有 R2.4/R2.5 证据并复测。

