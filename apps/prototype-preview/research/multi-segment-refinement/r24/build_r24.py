from pathlib import Path
import argparse
import hashlib

HERE=Path(__file__).resolve().parent
BASE='c9bf6d93ec9307636db9a52e757bc4c595b4905b' # R2.4-A tested device-overlay baseline
def git_blob(data):
    return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()
def build(source,css,js):
    s=source.decode('utf-8')
    if git_blob(source)!=BASE:
        raise ValueError('R2.4 patch requires exact R2.4-A blob; inspect and reconcile a changed main before applying.')
    def replace(old,new):
        nonlocal s
        if s.count(old)!=1: raise ValueError('Expected one occurrence: '+old[:90])
        s=s.replace(old,new,1)
    replace('手机语音输入 R2.3</title>','手机语音输入 R2.4 · 候选</title>')
    replace('</style>',css+'\n</style>')
    replace("(()=>{'use strict';const $=id=>document.getElementById(id);", "(()=>{'use strict';const r24Demo=globalThis.__VOICE_R24_DEMO__===true;const r24Source=r24Demo?'':('<!doctype html>'+document.documentElement.outerHTML);const $=id=>document.getElementById(id);")
    replace("const key='voice-gesture-demo-r2';", "const key=r24Demo?'voice-gesture-demo-r24-isolated':'voice-gesture-demo-r2';")
    replace("let md=typeof saved.md==='string'?saved.md:defaults", "let md=typeof saved.md==='string'?saved.md:(devMode?defaults:'')")
    replace('const save=()=>{try{localStorage.setItem','const save=()=>{if(r24Demo)return;try{localStorage.setItem')
    replace("$('rulePanel').hidden=!c.stages.rules;", "$('rulePanel').hidden=$('pipelineSheet').dataset.r24Mode!=='lex';")
    # The queue implementation remains byte-identical; only its rendering is changed.
    replace('header.append(heading,close);dlg.append(header,sub,body);', 'const backButton=btn("‹",()=>back(),"r24-back");backButton.id="r23Back";backButton.setAttribute("aria-label","返回所有语音段");backButton.hidden=true;const foot=el("div","","r23-foot");header.append(backButton,heading,close);dlg.append(header,sub,body,foot);')
    replace('heading.textContent=selected?"单段修复":fullSuggestion!==null?"全文优化预览":"语音段";', 'heading.textContent=selected?"修复审阅":fullSuggestion!==null?"全文优化":"语音段";backButton.hidden=!selected&&fullSuggestion===null;foot.replaceChildren();')
    replace('body.append(btn("‹ 返回",back),section("当前文稿",fullBase),section("全文优化建议 · 本地模拟",fullSuggestion)', 'body.append(section("当前文稿",fullBase),section("全文优化建议 · 本地模拟",fullSuggestion)')
    replace('body.append(apply);return','foot.append(apply);return')
    replace('body.append(btn("‹ 所有语音段",back),el("p",', 'body.append(el("p",')
    replace('body.append(section("原始转写",s.rawText??(s.state==="asr"?s.partial+"（临时，未确认）":"未获得最终识别")),section("本地纠错",s.localText!==null&&s.localText===s.rawText?"与原文相同":s.localText),section("AI 修复建议",s.suggestionText??(!s.plan.stages.ai&&!s.plan.stages.clean?"未启用 AI":null)));', '''const original=s.rawText??(s.state==="asr"?s.partial+"（临时，未确认）":"未获得最终识别"),visible=s.restoration?s.rawText:s.finalText??s.suggestionText??s.localText??original;
   body.append(section(s.restoration?"当前文稿已恢复原文":s.finalText!==null?"已采用的文字":s.suggestionText!==null?"建议采用的文字":"识别原文",visible));
   const rawDetails=el("details","");rawDetails.className="r24-original";rawDetails.open=!!body.querySelector(".r24-original[open]");rawDetails.append(el("summary","查看原文与中间结果"));if(original!==visible)rawDetails.append(section("原始转写",original));if(s.localText!==null&&s.localText!==original&&s.localText!==visible)rawDetails.append(section("个人词库结果",s.localText));if(s.renderedText!==null&&s.renderedText!==visible)rawDetails.append(section("本段 Markdown",s.renderedText));''')
    replace('body.append(stages);','')
    replace('if(s.state==="asrConfirm")body.append(el("p","整段识别未展示实时字幕时，先确认 ASR 原文，再独立处理 AI 建议。","r23-warning"),btn("确认识别原文",()=>queue.confirmAsr(s.id),"primary"));', 'if(s.state==="asrConfirm"){body.append(el("p","请先确认识别的文字，再决定是否使用 AI 修复。","r23-warning"));foot.append(btn("确认识别原文",()=>queue.confirmAsr(s.id),"primary"));}')
    replace('if(s.finalText!==null)body.append(section("最终采用（冻结）",s.finalText),section("本段 Markdown",s.renderedText));\n   if(s.restoration)body.append(section("文稿已主动恢复",s.restoration.rendered));','if(rawDetails.children.length>1)body.append(rawDetails);body.append(stages);')
    replace('const actions=el("div","","r23-actions");actions.append(btn("采用原文",()=>{queue.choose(s.id,"raw");}),btn("采用词库",()=>queue.choose(s.id,"local")));','const actions=foot;actions.append(btn("采用原文",()=>{queue.choose(s.id,"raw");},s.suggestionText===null?"primary":""));if(s.localText!==null&&s.localText!==s.rawText&&s.localText!==s.suggestionText)body.append(btn("仅采用个人词库",()=>queue.choose(s.id,"local")));')
    replace('body.append(actions);const ed=el("textarea","","r23-edit");','const editDetails=el("details","");editDetails.open=!!range||!!reviewEdit;editDetails.append(el("summary","手动编辑后确认"));const ed=el("textarea","","r23-edit");')
    replace('body.append(ed,btn("确认手动编辑",()=>queue.choose(s.id,"manual",ed.value),"primary"));','editDetails.append(ed,btn("确认手动编辑",()=>queue.choose(s.id,"manual",ed.value),"primary"));body.append(editDetails);')
    replace('if(s.state==="deliveryFailed")body.append(btn("重试原目标"','if(s.state==="deliveryFailed")foot.append(btn("重试原目标"')
    replace('if(s.state==="local"&&s.anchor&&s.rawText!==s.finalText)body.append(btn','if(s.state==="local"&&s.anchor&&s.rawText!==s.finalText)foot.append(btn')
    replace('还没有语音段。返回主界面按住手柄，或在 dev=1 下运行演示。','还没有语音段。返回主界面按住说话，或选择体验示例。')
    replace('HTML 模拟 · 不调用麦克风、模型或电脑','模拟预览 · 不调用真实服务')
    # Preserve explicitly opened original details across rerenders.
    replace('const devWasOpen=!!body.querySelector(".r23-dev[open]"),stageWasOpen=', 'const originalWasOpen=!!body.querySelector(".r24-original[open]"),devWasOpen=!!body.querySelector(".r23-dev[open]"),stageWasOpen=')
    replace('rawDetails.open=!!body.querySelector(".r24-original[open]");','rawDetails.open=originalWasOpen;')
    replace('r23=installR23();r23.queue.pump();',js+'\nr23=installR23();installR24();r23.queue.pump();')
    return s.encode('utf-8')

if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('source',type=Path);a.add_argument('output',type=Path);args=a.parse_args()
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_bytes(build(args.source.read_bytes(),(HERE/'r24.css').read_text(),(HERE/'r24.js').read_text()))
    print('candidate Git blob',git_blob(args.output.read_bytes()))
