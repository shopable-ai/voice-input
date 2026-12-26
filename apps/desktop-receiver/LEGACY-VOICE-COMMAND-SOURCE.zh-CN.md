# Voice Input · 旧版语音快捷指令源码提取与迁移参考

> 2026-12-04｜SOURCE / CANDIDATE，非新的生产实现或实机验收。固定证据基线 `6a404c7f1fe6a5fd68319d43241c165f3f67f4c6`。本文件只提取已经存在于公开 voice-input 仓库的源码；Todo User 私有仓库仅记录来源链接和行为摘要，不复制其私有源码。原文件仍为唯一代码事实来源，以下片段不可直接当作新接收器运行入口。

## 1. 原始功能与需求对应

用户通过手机说话，在电脑输入文本；当识别文字以预设短语开头时，旧接收器执行搜索、打开应用或目录，而不是将该句作为正文粘贴。配置可扩展。这是 LF13（搜索）、LF14（应用/目录）的来源；AI 软件任务投递是 2026-12-04 新灵感，并非旧版已有能力。

已有需求及证据：[历史功能恢复 LF/LB](../prototype-preview/LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md)、[旧版恢复说明](../aiphone-legacy/README.md)、[Python 恢复版](../aiphone/README.md)、[新版指令需求](VOICE-COMMAND-PRD.zh-CN.md)。旧审计记载当时未将原始上传件入库；本次基线中已经存在公开的恢复版源码，不等于重新核验原始 exe。

## 2. 旧配置：十条规则原样归档

全角冒号分隔指令名与目标。搜索使用 `%s`；固定路径来自历史 Windows 配置，可能不存在，不能直接部署。历史配置中 4 条搜索、3 条应用、3 条项目目录。

[apps/aiphone-legacy/config.txt](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/aiphone-legacy/config.txt) · Git blob `b90720ec7c3c04cc4be61503a842dbbfa7fdddcf`

```text
百度搜索：https://www.baidu.com/s?ie=UTF-8&wd=%s
谷歌搜索：https://www.google.com/search?ie=UTF-8&q=%s
哔哩哔哩搜索：https://search.bilibili.com/all?keyword=%s
淘宝搜索：https://s.taobao.com/search?q=%s
打开讯飞语记：C:\Program Files (x86)\voicenote\讯飞语记.exe
打开QQ："C:\Program Files (x86)\Tencent\QQ\Bin\QQScLauncher.exe"
打开语音文档："C:\Program Files\Typora\Typora.exe"
打开麦克风手机版：D:\workspace\aiPhone_h5
打开麦克风电脑版：D:\workspace_python\aiPhone
打开麦克风APP：D:\workspace_app\aiPhone_app
```

## 3. 旧 Python 接收器：原始实现

下列源码为 aiPhone.exe Python 3.7 字节码恢复版本；历史说明记载重新编译比对及替身测试。本轮仅核对仓库源码，不重新运行 exe。保留完整配置读取和输入 handler，便于理解语音命令和 Markdown、回车、删除、追加/替换的顺序。

[apps/aiphone-legacy/main.py L1–18](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/aiphone-legacy/main.py#L1-L18) · Git blob `dcbeb374084857839cc2934fc77f504d71bf5c29`

```python
# Reconstructed from the Python 3.7 bytecode in aiPhone.exe.
from flask import Flask, request, Response, jsonify, g, render_template
from flask_cors import CORS, cross_origin
from TextHelper import TextHelper
import re, json, time, socket, webbrowser

myname = socket.getfqdn(socket.gethostname())
myaddr = socket.gethostbyname(socket.gethostname())

fr = open("config.txt", "r", encoding="utf-8")
configStr = fr.read().strip()
configList = [line.split("：") for line in configStr.split("\n")]

lastText = ""
app = Flask(__name__, template_folder="templates")
CORS(app)
CORS(app, supports_credentials=True)

```

[apps/aiphone-legacy/main.py L31–110](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/aiphone-legacy/main.py#L31-L110) · Git blob `dcbeb374084857839cc2934fc77f504d71bf5c29`

```python
@app.route("/text/input", methods=["GET"])
@cross_origin(supports_credentials=True)
def input_action():
    global lastText

    print(request)
    data = request.args
    text = data.get("text")
    origin = data.get("origin")
    action = data.get("action")
    doDelete = data.get("doDelete")
    preEnter = data.get("preEnter")
    doEnter = data.get("doEnter")
    prefix = data.get("prefix")
    postfix = data.get("postfix")
    wrapper = data.get("wrapper")
    print("-------received", request, data, text, doEnter, doDelete, "prefix", prefix, "postfix", postfix, wrapper)

    if (text == None or len(text) == 0) and preEnter == None and doDelete == None and doEnter == None and prefix == None and postfix == None:
        print("缺少参数")
        return Response(json.dumps({"errno": 1000, "errmsg": "缺少参数"}, ensure_ascii=False), mimetype="application/json")

    if doDelete:
        doDelete = int(doDelete)
        if doDelete == 1:
            TextHelper.delLastAword()
        else:
            TextHelper.delStrByLen(doDelete)

    if preEnter:
        preEnter = int(preEnter)
        while preEnter > 0:
            TextHelper.doEnter()
            preEnter = preEnter - 1

    if prefix == None:
        prefix = ""
    if postfix == None:
        postfix = ""
    if text == None:
        text = ""

    resultText = text
    if len(prefix) > 0 or len(postfix) > 0:
        resultText = "%s%s%s" % (prefix, text, postfix)
    if wrapper != None and text != None:
        resultText = "%s%s%s" % (wrapper, text, wrapper)
        resultText = re.sub("(，|。|？|！)\\*\\*$", "**\\1", resultText)

    if resultText:
        for item in configList:
            name, link = item
            if re.search("^%s" % name, text):
                if re.search("%s", link):
                    linkNew = link % text.lstrip(name).rstrip("。")
                else:
                    linkNew = link
                print(">>>>>>>>>>open link", name, link, linkNew)
                webbrowser.open(linkNew)
                return Response(json.dumps({"errno": 0, "data": "open ok"}, ensure_ascii=False), mimetype="application/json")

        if action == "append":
            if lastText == origin:
                TextHelper.AddText(resultText.replace(lastText, ""))
            else:
                TextHelper.AddText(resultText)
        if action == "replace":
            TextHelper.delStrByLen(len(lastText))
            TextHelper.AddText("%s%s%s" % (prefix, text, postfix))
        lastText = text

    if doEnter:
        doEnter = int(doEnter)
        if text == "" and (prefix == "- " or re.search("##", prefix) != None):
            doEnter = 0
        while doEnter > 0:
            TextHelper.doEnter()
            doEnter = doEnter - 1

    return Response(json.dumps({"errno": 0, "data": "done"}, ensure_ascii=False), mimetype="application/json")
```

### 键盘与剪贴板依赖

以下旧实现包含粘贴、回车、退格以及标点边界删除。保留源码作为证据，不恢复无目标绑定的全局键盘控制；旧 `doEnter` 是按键，不等于 AI 任务提交成功。

[apps/aiphone-legacy/TextHelper.py](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/aiphone-legacy/TextHelper.py) · Git blob `8dd808e600279cffce0ecb5a3d77bd7c71020d81`

```python
# Reconstructed from the Python 3.7 bytecode in aiPhone.exe.
import os, sys, time
from pynput.keyboard import Key, Controller
import re, json, time, pyperclip
textArray = []
keyboard = Controller()


class TextHelper:

    @staticmethod
    def AddText(text):
        if text:
            pyperclip.copy(text)
            keyboard.press(Key.ctrl)
            keyboard.type("v")
            keyboard.release(Key.ctrl)
            textArray.append(text)

    @staticmethod
    def delTextArray():
        temp = textArray.pop()
        if temp:
            delStr = temp
        else:
            delStr = "1"
        if delStr:
            for i in range(delStr.length):
                keyboard.press(Key.delete)
                keyboard.release(Key.delete)

    @staticmethod
    def doEnter():
        keyboard.press(Key.enter)
        keyboard.release(Key.enter)

    @staticmethod
    def delLastAword():
        findLetter = None
        lastLen = None
        select = ""
        count = 0
        doBack = 1
        while findLetter == None and count < 100:
            keyboard.press(Key.shift)
            keyboard.press(Key.left)
            keyboard.release(Key.left)
            keyboard.release(Key.shift)
            keyboard.press(Key.ctrl)
            keyboard.type("c")
            keyboard.release(Key.ctrl)
            time.sleep(0.02)
            select = pyperclip.paste()
            if select:
                findLetter = re.search("，|。|？|！|\n|\r", select[:-1])
                if findLetter != None:
                    if re.search("，|。|？|！", select[:-1]):
                        keyboard.press(Key.shift)
                        keyboard.press(Key.right)
                        keyboard.release(Key.right)
                        keyboard.release(Key.shift)
                        select = select[1:len(select)]
                    if re.search("\r\n", select[:-1]):
                        keyboard.press(Key.shift)
                        keyboard.press(Key.right)
                        keyboard.release(Key.right)
                        keyboard.release(Key.shift)
                        select = select[4:len(select)]
                    if re.search("\r|\n", select[:-1]):
                        keyboard.press(Key.shift)
                        keyboard.press(Key.right)
                        keyboard.release(Key.right)
                        keyboard.release(Key.shift)
                        select = select[2:len(select)]
                    print("will right:", len(select), len(select.lstrip()), len(select) - len(select.lstrip()) - 1)
                    for i in range(len(select) - len(select.lstrip()) - 1):
                        keyboard.press(Key.shift)
                        keyboard.press(Key.right)
                        keyboard.release(Key.right)
                        keyboard.release(Key.shift)
                        print("press right,for i:", i)

                elif findLetter == None and lastLen == len(select):
                    findLetter = 1
                print("select", findLetter != None, count, select, "lastLen", lastLen, "len(select)", len(select), select.lstrip(), len(select.lstrip()))
                lastLen = len(select)
            count = count + 1

        if findLetter != None:
            keyboard.press(Key.backspace)
            keyboard.release(Key.backspace)

    @staticmethod
    def delStrByLen(count):
        if count == None or count == 0:
            return
        for i in range(count):
            keyboard.press(Key.backspace)
            keyboard.release(Key.backspace)

    @staticmethod
    def delStrByAll():
        findLetter = None
        count = 0
        keyboard.press(Key.shift)
        for i in range(100):
            keyboard.press(Key.left)
            keyboard.release(Key.left)

        keyboard.release(Key.shift)
        keyboard.press(Key.ctrl)
        keyboard.type("c")
        keyboard.release(Key.ctrl)
        select = pyperclip.paste()
        keyboard.press(Key.shift)
        for i in range(100):
            keyboard.press(Key.right)
            keyboard.release(Key.right)

        keyboard.release(Key.shift)
        findLetter = re.search("，|。", select[:-1])
        if findLetter:
            index1 = select[:-1].rfind("，")
            index2 = select[:-1].rfind("。")
            index = max(index1, index2)
            keyboard.press(Key.shift)
            for i in range(100 - index + 1):
                keyboard.press(Key.left)
                keyboard.release(Key.left)

            keyboard.release(Key.shift)
            keyboard.press(Key.delete)
            keyboard.release(Key.delete)
```

## 4. Todo User 手机侧关联

已读取私有仓库 [document-ai.vue 固定版本](https://github.com/shopable-ai/todo-user/blob/4edb7d0b59f008684c43f6c6213cf46d8d6e548b/src/modules/todo/views/document-ai.vue)。L172–173 组装 `/text/input`，L791–827 `sendText` 传入 text/origin/action/preEnter/doEnter/doDelete/prefix/postfix/wrapper，L912–928 聚合约 600ms，L930–945 映射手势格式；旧接收器以识别结果 text 开头匹配，不是手机 Markdown prefix 字段。旧配对/健康探测不是现代授权。

```mermaid
flowchart TD
 A[手机语音识别及手势] --> B[sendText / 旧 HTTP GET]
 B --> C[旧接收器 input_action]
 C --> D[可选删除 / 前回车 / 格式构建]
 D --> E{文字开头匹配 config.txt?}
 E -->|命中| F[打开搜索网址或本地目标]
 E -->|未命中| G[追加或替换文本 / 后回车]
 F --> H[open ok]
 G --> I[done]
```

历史 `open ok` / `done` 仅为程序返回值，不是外部应用实际执行证明。旧顺序还可能在命令匹配前先改变编辑器内容。

## 5. Python 恢复版：可直接借鉴的现代化实现

恢复版保留四条默认搜索规则，配置解析已具备全角冒号分隔、重复校验、HTTPS/绝对路径校验、最长前缀优先、精确切片和 URL 编码。启动目标使用 Windows `os.startfile` 或 macOS `/usr/bin/open` 的参数数组。仍然存在从普通正文隐式触发、HTTP 明文和预览回执非真实执行的边界，不作为生产 Go 接收器的通信或授权依赖。

[apps/aiphone/config.txt](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/aiphone/config.txt) · Git blob `36ab4718f28135267be4a90fdb6824c805d20219`

```text
# 单行格式为 指令名：HTTPS 地址，或本机绝对路径
# 搜索地址的查询参数可用 %s 接收指令后的文字。
百度搜索：https://www.baidu.com/s?ie=UTF-8&wd=%s
谷歌搜索：https://www.google.com/search?ie=UTF-8&q=%s
哔哩哔哩搜索：https://search.bilibili.com/all?keyword=%s
淘宝搜索：https://s.taobao.com/search?q=%s
```

[apps/aiphone/shortcuts.py](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/aiphone/shortcuts.py) · Git blob `3d42d800c3e302008d1310f5d3359d0286c4706a`

```python
import os
import subprocess
import sys
import webbrowser
from dataclasses import dataclass
from pathlib import Path, PureWindowsPath
from urllib.parse import quote_plus, urlsplit


class ShortcutError(ValueError):
    pass


@dataclass(frozen=True)
class Shortcut:
    phrase: str
    target: str
    is_url: bool

    def destination(self, text: str) -> str:
        query = text[len(self.phrase):].strip().removesuffix("。").rstrip()
        return self.target.replace("%s", quote_plus(query))


def read_shortcuts(path: Path) -> tuple[Shortcut, ...]:
    shortcuts = {}
    for number, line in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        phrase, separator, target = (part.strip() for part in line.partition("："))
        target = target.removeprefix('"').removesuffix('"')
        if not phrase or not separator or not target or phrase in shortcuts:
            raise ShortcutError(f"{path}:{number} 的指令格式错误或重复")

        is_url = target.startswith("https://")
        if is_url:
            try:
                url = urlsplit(target)
                valid = (
                    url.hostname and not url.username and not url.password
                    and target.count("%s") == url.query.count("%s")
                    and not any(character.isspace() or character == "\\" for character in target)
                )
            except ValueError:
                valid = False
        else:
            windows_path = PureWindowsPath(target)
            valid = (
                "%s" not in target and (
                    (windows_path.is_absolute() and len(windows_path.drive) == 2)
                    or (target.startswith("/") and not target.startswith("//"))
                )
            )
        if not valid:
            raise ShortcutError(f"{path}:{number} 需要 HTTPS 地址或本机绝对路径")
        shortcuts[phrase] = Shortcut(phrase, target, is_url)
    return tuple(sorted(shortcuts.values(), key=lambda shortcut: len(shortcut.phrase), reverse=True))


def open_shortcut(shortcut: Shortcut, text: str) -> None:
    target = shortcut.destination(text)
    if shortcut.is_url:
        if not webbrowser.open(target):
            raise ShortcutError("无法打开浏览器")
        return
    path = Path(target)
    if not path.is_absolute() or not path.exists():
        raise ShortcutError("快捷指令指向的本机路径不存在")
    if sys.platform == "win32":
        os.startfile(path)
    elif sys.platform == "darwin":
        subprocess.run(["/usr/bin/open", str(path)], check=True, timeout=5, capture_output=True)
    else:
        raise ShortcutError("当前系统不支持打开本机快捷指令")
```

[apps/aiphone/main.py L79–116](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/aiphone/main.py#L79-L116) · Git blob `ded71fb19a02877c1d67c6cd52aaa8338a7483e0`

```python
        if request.method == "HEAD":
            raise MethodNotAllowed(valid_methods=["GET", "POST", "OPTIONS"])
        origin = request.headers.get("Origin")
        if origin is not None and origin != request.host_url.rstrip("/"):
            return error(403, "请在当前服务提供的页面中发送文字")
        scheme, _, value = request.headers.get("Authorization", "").partition(" ")
        if scheme.lower() != "bearer" or not hmac.compare_digest(value.encode("utf-8"), token_bytes):
            response, status = error(401, "请输入电脑终端显示的连接码")
            response.headers["WWW-Authenticate"] = 'Bearer realm="AIPhone"'
            return response, status

        payload = request.args if request.method == "GET" else request.get_json()
        if request.method == "GET" and any(len(values) != 1 for _, values in request.args.lists()):
            return error(400, "编辑参数不能重复", errno=1000)
        try:
            if request.method == "POST" and not isinstance(payload, dict):
                raise InvalidEdit("请求必须是 JSON 对象")
            edit = Edit.parse(payload)
        except InvalidEdit as exception:
            return error(400, str(exception), errno=1000)

        shortcut = next((item for item in shortcuts if edit.text.startswith(item.phrase)), None)
        with lock:
            try:
                if shortcut is None:
                    editor.apply(edit)
                elif preview is None:
                    open_shortcut(shortcut, edit.text)
            except (DesktopError, EditConflict, ShortcutError) as exception:
                return error(409, str(exception))
            except (OSError, subprocess.SubprocessError) as exception:
                app.logger.warning("Input target operation failed (%s)", type(exception).__name__)
                return error(503, "电脑暂时无法执行该操作")

            result = {"errno": 0, "data": "open ok" if shortcut is not None else "done"}
            if preview is not None:
                result["preview"] = preview.text
            return jsonify(result)
```

## 6. 正式 Go 接收器：已经存在的动作合同

`actions.go` 自述 local-only 合同原型。现有 PlanAction 校验 explicit intent、operation ID、目标设备/配对 epoch、桌面授权和查询长度；按 ID 查本机规则、限定 HTTPS 查询或固定绝对路径。它不包含实际 launcher、HTTP 动作路由或 Codex 任务提交，也没有持久化动作账本/跨副作用恢复。`actions_test.go` 仅 fake。后续按差量扩展，不另造同名核心。

[apps/desktop-receiver/internal/receiver/actions.go](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/desktop-receiver/internal/receiver/actions.go) · Git blob `031df989d138325e18fdc870c0d342bf6294974a`

```go
package receiver

// Local-only contract prototype. No HTTP route, native launcher, or automatic
// action matching is registered. A future UI must supply explicit local approval.
import (
	"errors"
	"net/url"
	"path/filepath"
	"strings"
)

type ActionIntent struct {
	OperationID, ActionID, TypedQuery, TargetDeviceID, PairingEpoch string
	ExplicitUserIntent                                              bool
}
type ActionRule struct{ ID, Kind, SearchURL, QueryParam, LocalTarget string }
type ActionPlan struct{ OperationID, Kind, Target string }

func PlanAction(i ActionIntent, rules []ActionRule, device, epoch string, locallyApproved bool) (ActionPlan, error) {
	deny := errors.New("action not locally authorized or invalid")
	if !locallyApproved || !i.ExplicitUserIntent || !uuidRE.MatchString(i.OperationID) || !uuidRE.MatchString(device) || !uuidRE.MatchString(epoch) || i.TargetDeviceID != device || i.PairingEpoch != epoch || len(i.TypedQuery) > 2048 || strings.ContainsRune(i.TypedQuery, 0) {
		return ActionPlan{}, deny
	}
	var rule *ActionRule
	for j := range rules {
		if rules[j].ID == i.ActionID {
			if rule != nil {
				return ActionPlan{}, deny
			}
			rule = &rules[j]
		}
	}
	if rule == nil || rule.ID == "" {
		return ActionPlan{}, deny
	}
	p := ActionPlan{OperationID: i.OperationID, Kind: rule.Kind}
	switch rule.Kind {
	case "search":
		u, e := url.Parse(rule.SearchURL)
		if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || rule.QueryParam == "" || i.TypedQuery == "" {
			return ActionPlan{}, deny
		}
		q := u.Query()
		q.Set(rule.QueryParam, i.TypedQuery)
		u.RawQuery = q.Encode()
		p.Target = u.String()
	case "open_application", "open_directory":
		if i.TypedQuery != "" || !filepath.IsAbs(rule.LocalTarget) {
			return ActionPlan{}, deny
		}
		p.Target = rule.LocalTarget
	default:
		return ActionPlan{}, deny
	}
	return p, nil
}
```

[apps/desktop-receiver/internal/receiver/actions_test.go](https://github.com/shopable-ai/voice-input/blob/6a404c7f1fe6a5fd68319d43241c165f3f67f4c6/apps/desktop-receiver/internal/receiver/actions_test.go) · Git blob `efc87fcc2c1dc832448a8ff97c5cfb698c61a088`

```go
package receiver

import (
	"net/url"
	"testing"
)

func TestActionPlanFakeOnly(t *testing.T) {
	device, epoch := UUID(), UUID()
	i := ActionIntent{OperationID: UUID(), ActionID: "search", TypedQuery: "中文 & x=1", TargetDeviceID: device, PairingEpoch: epoch, ExplicitUserIntent: true}
	rules := []ActionRule{{ID: "search", Kind: "search", SearchURL: "https://example.com/search?lang=zh", QueryParam: "q"}, {ID: "dir", Kind: "open_directory", LocalTarget: "/tmp/approved"}}
	var fake []ActionPlan
	run := func(i ActionIntent, approved bool) error {
		p, e := PlanAction(i, rules, device, epoch, approved)
		if e == nil {
			fake = append(fake, p)
		}
		return e
	}
	if run(i, false) == nil || len(fake) != 0 {
		t.Fatal("unapproved execution")
	}
	if e := run(i, true); e != nil {
		t.Fatal(e)
	}
	u, e := url.Parse(fake[0].Target)
	if e != nil || u.Host != "example.com" || u.Query().Get("q") != i.TypedQuery || u.Query().Get("lang") != "zh" {
		t.Fatal("query injection or loss")
	}
	i.ActionID = "dir"
	i.TypedQuery = "/etc"
	if run(i, true) == nil {
		t.Fatal("remote path accepted")
	}
	i.TypedQuery = ""
	if e := run(i, true); e != nil || fake[1].Target != "/tmp/approved" {
		t.Fatal("fixed local rule failed", e)
	}
	i.ExplicitUserIntent = false
	if run(i, true) == nil {
		t.Fatal("ordinary text activated action")
	}
}
```

## 7. 应保留和禁止照搬的行为

| 历史能力 | 新版复用方式 |
|---|---|
| 可配置短语、参数和目标 | 字面前缀匹配，分隔/最长匹配规则、前缀冲突检测；本机固定 actionId |
| 搜索 | 保留 HTTPS 白名单模板，编码查询参数，不允许手机提交任意 URL |
| 打开应用/目录 | 本机选择应用或目录，固定目标，最小平台 launcher；不接受远程路径或 shell |
| Markdown、回车、删除、追加/替换 | 仍由已存在的普通文本输入契约处理；动作分支不得先删除、换行或粘贴 |
| `lstrip(name)` / 正则拼接 | 不复用：字符集合剥离会截掉参数，正则元字符改变匹配 |
| 明文 GET、无授权、全局按键、返回 open ok | 不复用：走现有配对和权限链路；提交状态需要证据，未知不重放 |
| AI 任务 | 新需求：固定应用/项目目标、草稿/明确提交、任务回执；依赖 AI 工具和授权，不等于远程万能控制 |

## 8. 状态与验证边界

本次只读源码并归档，未运行 Python/Go、未操作桌面或 Codex；历史 fake 证据见 [原审计](../prototype-preview/LEGACY-DESKTOP-RECEIVER-FUNCTIONS.zh-CN.md) 与 [夹具](../prototype-preview/tests/desktop-receiver-r2/README.md)。代码事实与候选需求分开。当前生产实施仍以 [NEXT](NEXT.md) 基础工作包为先。后续研究从 [语音指令专项 PRD](VOICE-COMMAND-PRD.zh-CN.md) 进入，不重复旧审计。
