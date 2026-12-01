"""Reproducer for extracted legacy observations; no real keyboard/network/launch.
Usage: python legacy_probe.py /path/to/directory/with/three/original/files
Only run with the reviewed reconstructed sources and hash-match.
"""
import ast, contextlib, hashlib, io, json, os, runpy, sys, types
from pathlib import Path
from unittest.mock import patch

def main():
    root = Path(sys.argv[1]).resolve()
    expected = {"main.py":"de55356275cae3ae0c0e4a1c16878da8791b5b7fb48c17b051ba2b75c5beab81","TextHelper.py":"bbd07478abfd3c816deab634944a46690078a58edc5fcb921ea35166e3aa0877","config.txt":"d62ae53ff98e05e5fb8d4a9d64c801b962135e55c23128ff34be22dbb8fab7b8"}
    for n,h in expected.items():
        b=(root/n).read_bytes()
        if hashlib.sha256(b).hexdigest()!=h: raise ValueError("source hash mismatch: "+n)
        if n.endswith(".py"): ast.parse(b.decode("utf-8-sig"))
    cases=json.loads((Path(__file__).resolve().parent/"legacy-observations.json").read_text(encoding="utf-8"))["observations"]
    events=[]; clip={"text":""}
    class Flask:
        def __init__(self,*a,**k): pass
        def route(self,*a,**k): return lambda f:f
    class Response:
        def __init__(self,data,mimetype=None): self.data=json.loads(data)
    class Key:
        ctrl="ctrl";shift="shift";left="left";right="right";enter="enter";backspace="backspace";delete="delete"
    class Controller:
        def press(self,k):events.append(("press",k))
        def release(self,k):events.append(("release",k))
        def type(self,s):events.append(("type",s))
    def copy(s):events.append(("copy",s));clip["text"]=s
    def mod(name,**attrs):
        m=types.ModuleType(name);m.__dict__.update(attrs);return m
    req=types.SimpleNamespace(args={})
    fake={"flask":mod("flask",Flask=Flask,Response=Response,request=req,jsonify=None,g=None,render_template=None),"flask_cors":mod("flask_cors",CORS=lambda *a,**k:None,cross_origin=lambda *a,**k:lambda f:f),"pynput":mod("pynput"),"pynput.keyboard":mod("pynput.keyboard",Key=Key,Controller=Controller),"pyperclip":mod("pyperclip",copy=copy,paste=lambda:clip["text"]),"webbrowser":mod("webbrowser",open=lambda s:events.append(("open",s)))}
    cwd=os.getcwd(); output=[]
    try:
        os.chdir(root)
        with patch.dict(sys.modules,fake),patch.object(sys,"path",[str(root)]+sys.path),patch("time.sleep",lambda _:None),contextlib.redirect_stdout(io.StringIO()):
            sys.modules.pop("TextHelper",None)
            ns=runpy.run_path(str(root/"main.py"),run_name="_legacy_probe")
            entry=ns["input_action"]; scope=entry.__globals__; helper=scope["TextHelper"]
            for case in cases:
                id=case["id"];events.clear();scope["lastText"]=case["previousLastText"]; req.args=case["query"] or {};actual={}
                try:
                    if id=="L02":actual["response"]=ns["check_action"]().data
                    elif id=="L18":clip["text"]="前句。后句。";helper.delLastAword()
                    elif id=="L19":helper.delTextArray()
                    else:actual["response"]=entry().data
                except Exception as e:actual["exception"]=type(e).__name__
                actual.update(copies=[v for op,v in events if op=="copy"],enters=events.count(("press","enter")),backspaces=events.count(("press","backspace")),lastText=scope["lastText"],captured_open=[v for op,v in events if op=="open"])
                expected={k:v for k,v in case["observed"].items() if k!="note"}
                ok=all(actual.get(k)==v for k,v in expected.items())
                output.append((id,ok,actual))
    finally:os.chdir(cwd)
    for id,ok,actual in output:print(id,"PASS" if ok else "FAIL",json.dumps(actual,ensure_ascii=False))
    if not all(ok for _,ok,_ in output):raise SystemExit(1)

if __name__=="__main__":main()
