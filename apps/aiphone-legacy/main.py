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


@app.route("/", methods=["GET"])
@cross_origin(supports_credentials=True)
def hello_world_action():
    appDesc = (
        "注意：app和电脑需要在同一个局域网内，连接同一个wifi网络。AI麦克风pc端已启动；"
        "\n 在手机的AI麦克风App中填写电脑地址%s，连接成功会app有金币音效。"
    ) % myaddr
    config = {appDesc: appDesc}
    return "AI麦克风pc端已启动；\n 在手机的AI麦克风App中填写电脑地址%s" % myaddr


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


@app.route("/text/check")
def check_action():
    return Response(json.dumps({"errno": 0, "data": "config ok"}, ensure_ascii=False), mimetype="application/json")


if __name__ == "__main__":
    print("当前电脑：", myname, myaddr)
    webbrowser.open("http://ai.todo8.cn?ip=%s:%s" % (myaddr, 8088))
    app.run(host="0.0.0.0", port=8088)
