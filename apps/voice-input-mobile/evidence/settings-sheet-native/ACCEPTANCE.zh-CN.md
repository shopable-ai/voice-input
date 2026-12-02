# 原生设置浮层验收

2026-12-02，中国标准时间。USB Pixel 5，Android 13（API 33），1080 × 2340 px，密度 2.75，系统手势导航。通过隔离包 `com.shopable.voiceinput.mobile.settingsqa`（0.1.0）实测。两次都使用 Gradle 构建内置 JS bundle 的 arm64 APK，修复包通过签名校验和安装。地址保存用例使用保留域名 `example.invalid`，使用 Gboard 英文键盘输入。

## Android 真机

| 验收条件 | 实测结果 | 截图 |
| --- | --- | --- |
| 白色面板贴底，内容避开手势区，折叠时随内容收拢 | 通过。面板底边为 y=2340，手势区从 y=2274 起。相同已配置状态下，末项到底边从 226 px 减到 99 px，剩 33 px（12 dp）内容内边距和 66 px（24 dp）手势区。 | [修复前](01-before-collapsed.png) · [修复后](02-after-collapsed.png) |
| 展开后末项可达，滚动时标题和关闭按钮固定 | 通过。「偏好设置」可展开和收起。「语音纠错与处理」展开后可滚到末项「授权并试运行」，末项完整显示。滚动前后标题和关闭按钮的屏幕坐标一致。 | [展开顶部](03-after-expanded-top.png) · [滚到底部](04-after-expanded-bottom.png) |
| 键盘弹出后仍可输入并应用地址 | 通过。键盘从 y=1364 起，输入框及「应用地址」完整可见。保持键盘打开时输入并点击应用，已保存的地址立即更新。 | [修复前遮挡](00-before-keyboard.png) · [修复后输入](06-after-keyboard.png) · [保存结果](07-after-keyboard-back.png) |
| 齿轮和更多菜单可打开，关闭按钮、遮罩和系统返回可关闭 | 通过。键盘打开时第一次侧滑返回收起键盘，第二次侧滑返回关闭浮层。重新打开后可点击遮罩关闭。 | [更多菜单](05-more-menu.png) · [第一次返回](07-after-keyboard-back.png) · [第二次返回](08-after-sheet-back.png) |

以上图片均用真机截图逐张打开核对。屏幕坐标来自 ADB 界面树和系统窗口内边距。[真机日志](android-ui.log)

修复包 SHA-256 为 `48ee2d292bf6aa84929196f1bdec8be500a19ba23c0808a66440d304e011c309`。iPhone 11 当前不可连接，Xcode 本机没有 iOS 模拟器运行时，iOS 设置浮层仍待实测。

## Web 和代码回归

Chrome 158.0.8127.91 下 `npm run test:ui:i18n` 通过 27/27 项。首次完整运行遇到 Metro 首次页面加载超时，页面预热后整套通过。`npm test`、`npm run verify:legacy` 和 `npm run typecheck` 通过。[Chrome 日志](web/chrome-regression.log) · [布局测量](web/geometry.json)

逐张复核 Web 截图。[手机折叠](web/390x844-collapsed.png) · [短视口滚动前](web/844x390-collapsed-top.png) · [滚动后](web/844x390-collapsed-scrolled.png) · [展开滚到底部](web/844x390-expanded-scrolled.png) · [地址校验](web/844x390-address-validation.png) · [桌面折叠](web/1280x1000-collapsed.png)
