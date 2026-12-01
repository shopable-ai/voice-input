# AI 麦克风恢复版

电脑运行本目录的接收服务，手机通过网页输入或使用系统键盘听写。电脑端可以把文字追加到当前窗口、替换刚发送的一段、删除上一句、回车，也支持 Markdown 加粗和语音快捷指令。

2020 年备份恢复了 Windows 接收端的 Python 代码和指令配置。原手机 App、网页和识别实现未随备份提供。本目录依据[恢复记录](../aiphone-legacy/README.md)重建手机控制页和电脑接收端，语音转写使用手机系统输入法的听写功能。

## 安装和预览

在仓库根目录执行。推荐 Python 3.12。

**macOS 或 Linux**

~~~sh
python3 -m venv apps/aiphone/.venv
apps/aiphone/.venv/bin/python -m pip install -r apps/aiphone/requirements.txt
apps/aiphone/.venv/bin/python -m apps.aiphone
~~~

**Windows PowerShell**

~~~powershell
py -3.12 -m venv apps/aiphone/.venv
.\apps\aiphone\.venv\Scripts\python.exe -m pip install -r apps/aiphone/requirements.txt
.\apps\aiphone\.venv\Scripts\python.exe -m apps.aiphone
~~~

用浏览器打开终端显示的地址，默认是 `http://127.0.0.1:8088/`。填入连接码并发送一段文字，在「输出预览」中查看结果。预览内容保存在进程内，重启后清空。按 Ctrl+C 停止服务，也可用 `--port` 选择其他端口。

## 手机向电脑投递文字

1. 将手机和电脑连接到同一个可信 Wi-Fi，查到电脑在该网络上的 IPv4 地址。
2. 给上面的启动命令加上 `--desktop --host 192.168.1.23`，将示例 IP 换为电脑的实际地址。macOS 需要在「系统设置 → 隐私与安全性 → 辅助功能」中允许启动服务的终端或 Python，随后重启接收端。Windows 如有防火墙提示，允许在专用网络上访问。
3. 电脑打开记事本或其他编辑器，将光标放到目标位置。手机打开终端显示的地址并填入连接码，在文字框用系统键盘听写，再点击「追加」或「替换」。替换会先核对光标前的原文。回车或删除会结束上一段的替换状态。

每次启动都会生成新连接码。局域网连接使用 HTTP，文字和连接码以明文传输。桌面投递支持 macOS 和 Windows，发送期间请保持目标窗口聚焦。目标应用需要支持粘贴和复制。编辑器自动调整格式或换行后，替换时可能无法核对原文。桌面输入会使用系统剪贴板，完成后尝试恢复原有纯文本，图片等格式可能丢失。

## 接口和指令配置

| 接口 | 用途 |
| --- | --- |
| `GET /` | 手机控制页 |
| `GET /text/check` | `errno: 0`、`data: "config ok"` 和 `mode` |
| `POST /text/input` | 使用 JSON 发送文字或编辑参数 |
| `GET /text/input` | 接受旧版查询参数，便于迁移旧脚本 |

两种输入接口都需要 `Authorization: Bearer <连接码>`。旧手机 App 若无法添加该请求头，请改用恢复版网页。成功返回 `errno: 0` 和 `data: "done"` 或 `"open ok"`，预览模式另外返回 `preview`。参数错误返回 HTTP 400 和 `errno: 1000`，其他错误返回相应 HTTP 状态及 `errmsg`。

| 参数 | 行为 |
| --- | --- |
| `text` | 要发送的文字，最多 4000 个 Unicode 字符 |
| `action` | `append` 默认追加，`replace` 替换紧邻光标的上一段 |
| `origin` | 和上一段原文一致且新文字以其开头时，追加会把该段更新为完整新文字。替换时可用于校验上一段原文 |
| `prefix`、`postfix`、`wrapper` | 前缀、后缀和两侧包裹符。包裹符优先，Markdown 加粗会将句末中文标点移到标记外 |
| `doDelete` | `1` 删除上一句，`2` 到 `100` 表示退格次数 |
| `preEnter`、`doEnter` | 各允许 0 到 20 次回车。空文本插入列表或标题前缀时保留光标位置 |

默认的 [config.txt](config.txt) 保留四条网页搜索指令。用 `--config <路径>` 可载入 UTF-8 自定义文件，每行以全角冒号分隔指令名和 HTTPS 地址或本机绝对路径。搜索地址的查询参数可包含 `%s`，程序会对指令后的搜索词进行 URL 编码。旧的 Windows 本机路径需要按现有电脑的安装位置配置。预览模式只确认识别到的指令。

## 回归验证

在仓库根目录用虚拟环境的 Python 执行 `-m unittest discover -s apps/aiphone/tests`。测试覆盖连接码、跨源请求、格式和文本编辑、快捷指令、旧版 GET 请求以及错误输入。
