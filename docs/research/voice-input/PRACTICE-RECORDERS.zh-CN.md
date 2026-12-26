# 口语练习能否连续录过 60 秒？电脑、平板与浏览器的外部证据

**查阅日为 2026 年 12 月 26 日，适用于下文全部链接。** 本页只核对厂商手册、产品说明和平台规范。未采音、安装、接触个人资料或传送文件。没有目标设备实测，也没有验证语后已经能导入、转写或同步。配对、面板收文和光标直写的既有结果与这些能力分开。

**可以找到不用每分钟操作的现成录音工具。** Windows 11 录音机和 Pixel Tablet 直接给出单次时长。Audacity 3.7 明确说明磁盘约束，且可将整场导出到电脑。若要先验证一次练习能否从头听到尾，优先试本地整场文件。需要换应用看讲稿、息屏或拿到带时间的文字时，设备选择会不同。

| 任务 | 首先验证的路径（产品建议） | 影响选择的证据与缺口 |
| --- | --- | --- |
| 电脑前讲一场，做可重复的回听对照 | 有 Audacity 3.7 时，单轨普通录音 → 停止 → 本机导出整场 WAV → 选择文件 | [手册的录音时长和空间](https://manual.audacityteam.org/man/faq_recording_how_to_s.html)与[整场导出](https://manual.audacityteam.org/man/file_export_dialog.html)都有明文。先验未剪文件，避免把工程、选区或漏录当整场 |
| 用 Windows 已有工具边看稿边讲 | Windows 11 录音机与讲稿并排 → 停止 → 找到本地文件 | [每文件最长 3 小时](https://support.microsoft.com/zh-cn/windows/apps/sound-recorder-app-for-windows-faq)。文件能否直接选取、文档目录是否同步要先查 |
| 放下平板，息屏后继续讲 | Google Pixel Tablet 的 Recorder → 暂停 → 保存 → 分享为音频文件 | [单次最长 18 小时，屏幕休眠时继续](https://support.google.com/googlepixeltablet/answer/13587843?hl=en)。仍需本机接收方或可选文件。不可外推至其他 Android 设备 |
| 手边只有 Mac、iPad 或 Galaxy 平板 | Mac 先试 QuickTime 本地保存，iPad 先试语音备忘录导出到「文件」，Galaxy 先核型号与可见目录 | 有保存或分享入口。所查对应手册未明确保证跨 60 秒连续采集。iPad 上的有声幻灯片可能中止录音 |

**读表方法。** 「明文」指链接中的厂商说明。「推断」指根据操作流程提出的候选能力。「未知」包括未明示的时限、静音自动停止、锁屏、离线或版本差异，需按末节实测。单次录音时长、息屏续录、保存成功、文件可选、完整解码、转写时限、可导出时间戳逐项判断。仅列出系统或手册版本时，具体应用构建号未知。

## 1. 桌面和移动设备上的现成录音工具

### 1.1 采音、暂停、后台与空间

| 平台与版本范围 | 官方明文 | 推断与未知 |
| --- | --- | --- |
| macOS Tahoe 26 · QuickTime Player 10.5 手册 | [新建音频录制](https://support.apple.com/zh-cn/guide/quicktime-player/qtpf25d6f827/10.5/mac/26)可选麦克风，开始后手动停止，Option 点按暂停、再点继续。可修剪、分割和重排。「高」为 44.1 kHz AAC，「最佳」为 44.1 kHz 24 位未压缩 AIFF-C，占用更大 | 推断可前台一次录完并本机保存。未列单次上限、静音阈值、断网保证或切窗、锁屏、合盖行为。不能据采样率断定 AAC 文件大小 |
| macOS Tahoe 26 · 语音备忘录 3.2 手册 | [可暂停、继续、完成](https://support.apple.com/zh-cn/guide/voice-memos/vmaa4b813415/3.2/mac/26)，[可追加、替换、修剪，保存可覆盖原件](https://support.apple.com/zh-cn/guide/voice-memos/vmac7e39c22e/3.2/mac/26)。[质量有压缩和无损两档](https://support.apple.com/zh-cn/guide/voice-memos/vm0ba246ff3e/3.2/mac/26) | 前台长录、离线录存是候选。未列时限、空间下限、后台与锁屏保证。续写后的单个文件可能跨多次开录 |
| Windows 11 · Sound Recorder | [FAQ](https://support.microsoft.com/en-us/windows/apps/sound-recorder-app-for-windows-faq)明示单文件可录至 3 小时，可与其他应用并排，暂停后继续同一笔，停止保存。[隐私声明的 Sound Recorder app 段](https://www.microsoft.com/en-us/privacy/privacystatement)列出标记、修剪、回放 | 可跨 60 秒。并排不保证最小化、锁屏或睡眠时续录。未见静音停止规则、空间阈值或明确离线承诺。先测断网录存 |
| Windows、Mac 等桌面 · [Audacity 3.7 手册](https://manual.audacityteam.org/) | 录音 FAQ 说明可用磁盘限制录音时长，默认立体声约 1.2 GB/小时，编辑、导出另需空间。可暂停继续。[录音设置](https://manual.audacityteam.org/man/recording_preferences.html)中的声控模式会在低于阈值时暂停，默认漏录检测可补零并加 Dropouts 标签。[3 代隐私说明](https://www.audacityteam.org/legal/archive/privacy-notice-audacity-3/)列联网功能为可选，须留意更新检查和错误报告 | 支持普通模式离线长录。先关闭声控、取消定时停止，检查是否有漏录标签。后台、锁屏、睡眠和具体磁盘吞吐仍待验。录到足够长也可能有补零 |
| iPadOS 26 · 语音备忘录 | [录音与切换应用](https://support.apple.com/guide/ipad/make-a-recording-ipadf455678zz/26/ipados/26)说明可暂停、继续、拖动回听和选择单声道或立体声。可切至其他应用，**其他应用一旦播放音频，录音停止**。支持[编辑录音](https://support.apple.com/zh-cn/guide/ipad/ipadcba66e18/26/ipados/26) | 可试静态讲稿。不能承诺边播放示范音边录。连续时长、容量阈值、锁屏及断网全程未知 |
| Google Pixel Tablet · Recorder，部分步骤需 Android 14+ | [平板专页](https://support.google.com/googlepixeltablet/answer/13587843?hl=en)明确单次可录 18 小时、息屏继续、有录音通知、暂停后保存。可按音轨或文字裁剪另存副本。可不用账号，本机转写 | 离线候选证据较强。首次语言资源、可用空间、暂停再续、主动锁屏、省电、切换其他占麦应用和实际时长另验。18 小时是采集上限，转写覆盖时长未知 |
| 三星 Galaxy Tab S9 Wi-Fi，菲律宾 SM-X710NZAEXTC | [该型号 Transcript Assist 脚注](https://www.samsung.com/ph/business/tablets/galaxy-tab-s/galaxy-tab-s9-wi-fi-graphite-256gb-sm-x710nzaextc/)列 One UI 6.1、Voice Recorder 21.5.xx 或以上等适用条件。**小于 3 小时**仅指待处理的音频文件。[三星应用说明](https://play.google.com/store/apps/details?hl=en&id=com.sec.android.app.voicenote)列平板录音、书签、编辑和分享，功能依机型而异 | 普通模式长录是候选。未核到该型号的采集上限、暂停续录、息屏、后台或断网录存保证。不能用 AI 的处理限制推算录音时长，也不能套用 Pixel 的能力 |

### 1.2 取出文件、转写与同步

表中描述厂商提供的出口。选择器能否看到文件、目标能否解码、时间位置能否复用，均待按设备和版本复查。只看到分享菜单时，还需要能接收音频的本地应用，或先另存到可浏览的位置。

| 来源 | 文件出口与隐私边界 | 转写与时间证据 |
| --- | --- | --- |
| QuickTime Player | 「文件 → 保存」选择本地非同步目录，记录实际扩展名、容器与编码。[影片的「仅音频」导出](https://support.apple.com/guide/quicktime-player/export-movies-qtp20e395859/10.5/mac/26)另有 MPEG-4/AAC 说明，不能据此推定新录音每档保存格式 | 所查录音页未说明内置转写或文本时间戳。先按只有音频处理 |
| Mac 语音备忘录 | [拖到访达指定文件夹](https://support.apple.com/zh-cn/guide/voice-memos/vm05f9fa82d4/3.2/mac/26)，导出编码及后缀待核。允许位置命名时文件名可能泄露地点 | [Apple 芯片 Mac、macOS 15+，依地区](https://support.apple.com/zh-cn/guide/voice-memos/vm4a03609f0d/3.2/mac/26)。录中或录后可看，选词定位波形、复制文字。未证实离线转写或带时码导出 |
| iPad 语音备忘录 | [共享 → 保存到「文件」](https://support.apple.com/zh-cn/guide/ipad/ipad117b485b/26/ipados/26)，优先选「我的 iPad」。默认 .m4a 会合并音层、把空间音频转成立体声。「可编辑」另用 QuickTime 音频，可保留效果并选择分层。Mac 和 iPad 都先核[同账号的语音备忘录 iCloud 同步](https://support.apple.com/zh-cn/guide/voice-memos/vma6cc4d0571/3.2/mac/26)，导出到本机无法撤销先前同步 | [iPadOS 18+ 支持机型和地区](https://support.apple.com/zh-cn/guide/ipad/ipad282bee5e/26/ipados/26)列简繁中文、英语等。可实时看、拷贝和选词定位。未证实断网全程或文件携带对齐时间 |
| Windows 11 录音机 | **两份官方说明有差异。** 上述 FAQ 写应用内保存、可分享，卸载会删除。隐私声明写自动存到「文档」。先核版本、资源管理器实际路径及[OneDrive 文档备份](https://support.microsoft.com/en-us/onedrive/back-up-your-folders-with-onedrive)。若只在应用内可见且无本地接收方，文件导入仍受阻 | [2022 年 5 月 10 日 Insider 预览](https://blogs.windows.com/windows-insider/2022/05/10/reimagining-the-apps-included-with-windows-11/)写明格式可选，现装格式列表未知。标记是回看位置，未见录音机本身自动转写或导出时码的保证 |
| Audacity 3.7 | [保存工程与导出音频分开](https://manual.audacityteam.org/man/audacity_projects.html)。从零点录制单轨，保留未剪版本。Export Audio → 本机 → Entire Project，检查音轨未静音，别勾选裁掉开头空白。工程 .aup3 留在本地，勿选云端分享。优先 WAV PCM，另测 FLAC。[普通 WAV/AIFF 有 4 GB 限制，部分播放器约 2 GB](https://manual.audacityteam.org/man/export_formats_supported_by_audacity.html) | [标签另存文本](https://manual.audacityteam.org/man/importing_and_exporting_labels.html)有起秒、止秒、文字，点标签两时刻相同。可人工标注。自动转写需另配兼容的 OpenVINO 插件，见下文 |
| Google Pixel Tablet | [长按该笔 → Share → File → Audio 或 Transcript](https://support.google.com/googlepixeltablet/answer/13587843?hl=en)，再选接收应用。导出编码及通用「另存本地」未知。不开备份、不分享时可只留在设备。备份会离机，账号私有仍有云副本。链接或 Google Docs 属于另一条路径 | 同页说明转写交给设备内服务，音频在该处理过程中不离机，可查词或声音出现的确切时间。语言、地区有限。文本文件是否附带逐词起止时间未知 |
| 三星 Galaxy Tab S9 | 三星应用说明列可分选音频和文本分享。[日本 Galaxy 通用说明](https://www.samsung.com/jp/support/mobile-devices/please-tell-me-how-to-use-the-voice-recorder-of-galaxy/)给出「我的文件 → 内部存储 → Recordings → Voice Recorder」，列质量与占用、回放跳过静音。该路径只作排查线索，菲律宾版实机的路径、格式、备份开关与时码导出未知 | 该型号脚注要求联网、Samsung 账户，并提及预装 Phone 应用录制的文件。Wi-Fi 平板上哪些来源能处理仍有疑问。不能承诺任意导入文件可转写，联网条件只适用于该页的 Transcript Assist |

**另核 Audacity 4。** [4.0.0 发布说明](https://github.com/audacity/audacity/releases/tag/Audacity-4.0.0)列出 .aup4 新工程格式，插件支持清单未列 OpenVINO。[4 代手册](https://www.audacityteam.org/manual/getting-started/export-your-audio/)可选 Export full project audio 和目标文件夹。已有 4 代先试本地整场导出，不据 3.7 手册承诺时长、录音设置或插件转写。

**两个可复查的接口边界**

- [Audacity 在 Windows 介绍的本机插件](https://www.audacityteam.org/blog/openvino-ai-effects/)可把 Whisper 转写写入标签轨，[Mac 支持从 3.7.4 开始](https://www.audacityteam.org/blog/openvino-mac/)，需已有匹配插件与模型。[插件页](https://www.audacityteam.org/download/openvino/)提示与其所称的最新版尚不兼容，未列具体版本号。可把同一零点的整场音频和标签文本配对验证。标签范围的粒度、是否漏词及偏移需回听，不能直接当作逐词对齐。无需插件也能先测音频和人工标签。
- [Android 4.4+ 存储访问框架](https://developer.android.com/training/data-storage/shared/documents-files)允许原生应用让用户挑一份可见文档。来源可能是本机或云服务，拿到 URI 后须能实际打开。Android 11+ 对 Android/data 和 Android/obb 有限制。系统选择器无法替用户从录音应用的私有库提取录音。

## 2. 桌面与手机 Web 的两个入口

| 环节 | 平台明文 | 对这次练习的判断（规划，待验） |
| --- | --- | --- |
| 浏览器直接采音 | [W3C 采集规范，2026-12-10 候选草案](https://www.w3.org/TR/2026/CRD-mediacapture-streams-20261210/)要求安全上下文、麦克风权限和允许采集的文档策略。[Chrome 桌面及 Android 版](https://developer.chrome.com/blog/mediarecorder)从 49 起支持音频录制。[Safari 18.4](https://webkit.org/blog/16574/)增加 WebM/Opus 录制 | 在允许的 HTTPS 页面用 `getUserMedia()` 获取音轨，再用 `MediaRecorder` 录制。前台持续采音可跨识别请求，未查到通用 60 秒截止或最长保证。页面与所需资源本机可用时可试断网。运行时测 `MediaRecorder.isTypeSupported()`，记录实际 MIME 并回放，浏览器代际和内嵌网页分验 |
| 分块、暂停和保存 | [W3C MediaStream Recording，2026-03-16 工作草案 §2、§6](https://www.w3.org/TR/2026/WD-mediastream-recording-20260316/)说明 `timeslice` 约束分块的最短间隔，支持暂停和继续。静音轨可能录入无声数据。单块未必可独立播放，应在正常结束时合并包括末块在内的全部数据 | 分块、录音总长与识别时间窗独立。按序保存、校验连续性，再从可解码的音频分窗。单看内存里的 Blob 或页面计时不能证明文件已落盘。没有自动编辑、转写或词级时码。导出文件和保存在站点内须分开测 |
| 后台、锁屏和空间 | [Chrome 页面生命周期](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)列出隐藏、冻结和丢弃等状态。[WHATWG Storage §6–7](https://storage.spec.whatwg.org/)说明站点存储有估算配额和清理机制 | 不能承诺换应用、锁屏或合盖期间采样完整。须分别记音轨状态、分块回调、磁盘写入及解码结果。回调晚到本身不能证明丢音。不能承诺用完设备剩余空间。无专门的保存、恢复和重开回听证据前，手机网页优先导入 |
| 选择已有文件 | [HTML 文件选择与 accept](https://html.spec.whatwg.org/multipage/input.html#attr-input-accept)允许给出 `audio/*`、MIME 类型和扩展名提示，选择界面由浏览器和系统决定，也可能提供现场录音 | 用独立「选择音频」入口，无需另取麦克风权限。`accept` 仅供筛选，不校验内容。文件选择器仅返回所选项。核对本地可读、大小、真实封装、编码、声道、时长和解码能力，兼测云端占位、误扩展名和零字节。未核到通用文件大小上限。网页取得文件后可能上传，单机方案须验证无外发 |

## 3. 如何选择和推翻首选路径

本节保留外部工具研究时的验证顺序，适用于已经拿到录音的情境。后续[产品决策](PRACTICE-DECISION.zh-CN.md)将手机前台整场练习和就地复盘已有文件分开，不要求先导出或换设备。

**先验证本机文件，再决定是否造录音入口。** 对一镜到底的演讲、汇报和朗读，若一次录下跨分钟的过渡和静默，可免去中途松手再启动，还能先断网回听。代价是录后取文件、可能多存一份，首次转写反馈可能更晚。若只练短句、要逐段纠正、主动留出不录的讨论，或手机本身已经能完成同等连续录音和本地复盘，换到电脑或平板没有明确净收益。外部设备强制同步、取不出文件、丢失关键过渡或无法留在保密边界内时，优先同机采集或用户可控的手动录段。

**建议的接入顺序。** 选择一份未剪音频 → 本机解码和回听 → 可选同源标签或本机转写 → 按文件时间跳回原句。第 60 秒切识别请求时继续保留整场音频，重叠与重试不增加录音时长。只有文本时保留文本，只有音频时提供回听，时间未对齐就不提供逐词跳转。外部文件只能确认其媒体时长，未记载的暂停、剪辑、跳过静音或真实墙钟历时标未知。用户明确选择前不建档、不同步、不发给电脑或第三方。

### 真机验证清单（全项待验）

后续另获授权后用隔离设备和自拟或获准的非敏感样例。每项记机型、系统、应用或浏览器构建、语言、输入设备、同步状态、可用空间、操作次数和结果。先测已有 Audacity 3.7 的电脑和 Pixel Tablet，再测用户手头的系统录音工具。没有该型号就保留缺证。

| 分项 | 做法与通过条件 |
| --- | --- |
| 整场与静默 | 同一 185 秒样例在 59/61、119/121、179/181 秒及首尾留可辨标记，起停之间零操作。另做含超过 60 秒安静段的对照。导出后逐一听到边界两侧和尾音，核对间隔、波形和漏录日志。再跑实际目标场长，短测结论只覆盖实测时长 |
| 翻稿和中断 | 分轮试前台、并排或分屏、切应用、息屏、主动锁屏、系统睡眠和有声幻灯片。逐轮记录中止、静音、回调迟到及可恢复范围。另验手动暂停、剪辑副本和跳过静音回放。每个状态独立给结论 |
| 取件和离线 | 断网分别测录、存、选、解码、回听、转写。走本机文件选择器或本地接收方，冷启动后重开导出件，核字节数、编码、声道、解码时长与首尾。用隔离配额测空间不足，保留可恢复部分并提示缺段。核录音库、导出目录、备份和网络记录，任一需要外发则该路径不通过单机条件 |
| 时码和价值 | 拿同一段音频比较有无标签，在跨分钟处查词回放。核标签零点、起止偏差和漏词，断网重试后不重计。与手机手动分段比较中途操作、漏音、从停止到首次定位的时间、额外存储和耗电。若既未多保留关键过渡也未减少操作，或取件成本抵消收益，下调外部导入优先级 |
