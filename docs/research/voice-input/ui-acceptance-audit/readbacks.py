"""Checks on independent field, request and geometry readbacks."""

import json
import subprocess
from hashlib import sha256
from math import isfinite
from pathlib import Path


GESTURE = Path(__file__).resolve().parents[4] / 'packages/voice-input-core/gesture.js'


class MissingEvidence(ValueError):
    """A measurement or observation was not supplied."""


class Contradiction(ValueError):
    """A supplied measurement violates the contract."""


def require(condition, message):
    if not condition:
        raise Contradiction(message)


def need(condition, message):
    if not condition:
        raise MissingEvidence(message)


def numeric(value):
    need(value is not None, "缺数值或原时标")
    require(type(value) in (int, float) and isfinite(value), "数值读回无效")
    return value


def count(value):
    need(value is not None, "缺计数读回")
    require(type(value) is int and value >= 0, "计数须为非负整数")
    return value


def zero(record, *keys):
    for key in keys:
        require(count(record[key]) == 0, f"{key} 有非零增量")


def short_geometry(row):
    left, top, bottom, white_end, last_end, safe_left, safe_top, safe_bottom = map(numeric, (
        row['left'], row['top'], row['bottom'], row['whiteEnd'], row['lastEnd'],
        row['safeLeft'], row['safeTop'], row['safeBottom'],
    ))
    require(top < last_end <= white_end <= bottom and safe_top < safe_bottom, "短态边界顺序无效")
    require(left == safe_left and abs(top - safe_top) <= 1 and abs(bottom - safe_bottom) <= 1,
            "短态外框未贴安全区左、上、下三边，上下容差各 1")
    require(white_end - last_end <= 14, "短态末项后的白面尾距超过 14")
    require(abs(numeric(row['width']) - min(numeric(row['availableWidth']) * 0.8, 400)) <= 1,
            "侧栏宽度超出可见宽度 80% 及 400 上限")
    require(row['leftTapOpen'] is True and row['rightTapClosed'] is True, "左下或右侧点击命中错误")


def long_geometry(row):
    start, end, max_scroll, under_before, under_after, returned = map(numeric, (
        row['startScroll'], row['endScroll'], row['maxScroll'], row['underBefore'], row['underAfter'], row['afterSwitch'],
    ))
    require(start == returned == 0 and end > start and abs(end - max_scroll) <= 1, "内滚未到末端或切页未复位")
    require(under_before == under_after, "底层文稿滚动值变化")
    require(0 <= numeric(row['whiteEnd']) - numeric(row['lastEnd']) <= 14, "滚动到末项后白面尾距超过 14")
    for key in ('header', 'close'):
        before, after = row[key + 'Before'], row[key + 'After']
        need(len(before) == len(after) == 4, f"缺少 {key} 布局盒")
        require(all(abs(numeric(a) - numeric(b)) <= 1 for a, b in zip(before, after)), f"{key} 滚动时移动")


def sheet_geometry(row):
    for state in ('unpaired', 'online', 'offline'):
        sample = row[state]
        gap = numeric(sample['safeBottom']) - numeric(sample['lastEnd'])
        require(11 <= gap <= 13, f"独立底部浮层 {state} 尾距不在 12±1")
    zero(row, 'deliveryCount')
    require(row['pairingBefore'] == row['pairingAfterCancel'], "取消后配对变化")


def utf16_length(text):
    return len(text.encode('utf-16-le')) // 2


def parts(text, start, end):
    require(type(start) is type(end) is int and 0 <= start <= end <= utf16_length(text), "UTF-16 范围越界")
    raw = text.encode('utf-16-le')
    try:
        return tuple(part.decode('utf-16-le') for part in (raw[:2 * start], raw[2 * start:2 * end], raw[2 * end:]))
    except UnicodeDecodeError as error:
        raise Contradiction("UTF-16 范围切开代理对") from error


def apply_edits(raw, edits):
    output = ''
    last_end = 0
    for edit in edits:
        start, end = edit['start'], edit['end']
        require(start >= last_end, "正文编辑范围重叠或乱序")
        _, gap, _ = parts(raw, last_end, start)
        _, replaced, remains = parts(raw, start, end)
        require(replaced == edit['from'], "模型编辑 from 与原终稿该范围不一致")
        output += gap + edit['to']
        last_end = end
    return output + (remains if edits else raw)


def protected_text(raw, result, spans, edits):
    kinds = set()
    for item in spans:
        start, end = item['raw']
        mapped_start, mapped_end = item['result']
        _, source, _ = parts(raw, start, end)
        _, observed, _ = parts(result, mapped_start, mapped_end)
        require(source and source == observed, "受保护的 UTF-16 字段发生变化")
        require(not any(e['start'] < end and e['end'] > start for e in edits), "编辑触及保护字段")
        delta = sum(utf16_length(e['to']) - (e['end'] - e['start']) for e in edits if e['end'] <= start)
        require([mapped_start, mapped_end] == [start + delta, end + delta], "受保护字段的结果位置并非同一原始字段")
        kinds.add(item['kind'])
    return kinds


def route(take, receiver, real=False, notes=False):
    if notes:
        require(take['targetApp'] == 'com.apple.Notes' and take['targetRole'] == 'body', "目标并非备忘录正文")
    require(take['targetSource'] == 'external-field', "目标来源为夹具、面板或其他非外部字段")
    require(take['receiverSha256'] == receiver, "接收器指纹与本轮目标不符")
    if real or notes:
        audio = {'human'} if notes else {'digital-wav', 'speaker-replay', 'human'}
        model = {'mac96-qwen', 'disabled'} if notes else {'mac96-qwen'}
        require(take['audio'] in audio and take['asr'] == 'funasr' and take['model'] in model,
                "音源、ASR 或千问来源不符合真实链路")


def receipt_for(receipt, wire, state='APPLIED', status='PROVED'):
    keys = ('deliveryId', 'segmentId', 'targetDeviceId', 'pairingEpoch', 'invocationId', 'payloadHash')
    require(all(wire[key] and receipt[key] == wire[key] for key in keys), "回执与原笔身份不同")
    require((receipt['state'], receipt['applyStatus']) == (state, status) and receipt['receiptId'], "原笔终态或应用证明不匹配")


def changed_field(before, after, write, wire):
    start, end = before['selection']
    prefix, _, suffix = parts(before['target'], start, end)
    payload = wire['payload']
    require(wire['payloadHash'] == sha256(payload.encode('utf-8')).hexdigest(), "投递内容散列与实际文字不符")
    require(before['fieldId'] == write['fieldId'] == after['fieldId'] and write['deliveryId'] == wire['deliveryId'],
            "实写的字段或投递 ID 错误")
    require([write['start'], write['end'], write['value']] == [start, end, payload], "实际修改范围或内容错误")
    cursor = start + utf16_length(payload)
    require(after['target'] == prefix + payload + suffix and after['selection'] == [cursor, cursor], "实际字段全文或光标错误")
    require(all(before[key] == after[key] for key in ('alternate', 'control')), "另一字段或独立对照发生变化")


def single_application(take):
    writes, deliveries = take['writes'], take['deliveries']
    require(len(writes) == len(deliveries) == 1, "该段投递或实际应用次数不是一次")
    wire, before, after = deliveries[0], take['before'], take['after']
    capture = take['capture']
    require(wire['kind'] == 'segment' and before['fieldId'] == capture['fieldId'], "投递目的或起录字段错误")
    keys = ('targetDeviceId', 'pairingEpoch', 'invocationId')
    require(all(capture[key] == wire[key] for key in keys), "投递与开麦前取得的捕获身份不同")
    require(capture['authenticated'] is True and capture['eligibleThroughWrite'] is True, '缺真实认证捕获或写前捕获已失效')
    require(capture['app'] == take['targetApp'] and capture['windowId'] == take['windowId'] and
            capture['selection'] == before['selection'] and capture['targetHash'] == sha256(before['target'].encode()).hexdigest(),
            '开麦时的应用、窗口、全文或选区与实写前读回不同')
    origin = ('targetApp', 'windowId', 'targetRole', 'targetSource')
    require(all(before[key] == after[key] == take[key] for key in origin), '独立字段读回的应用、窗口、角色或来源与原笔不符')
    require(bool(take['windowId']) and len({before[key] for key in ('fieldId', 'alternateFieldId', 'controlFieldId')}) == 3,
            '目标、备用与对照须为独立字段')
    require(all(before[key] == after[key] for key in ('controlFieldId', 'alternateFieldId')), '前后对照字段身份变化')
    require(wire['segmentId'] == take['segmentId'], '投递未绑定原段原终稿')
    zero(take, 'appSubmits', 'commandExecs')
    require(count(take['successMessages']) == 1, '原笔取得证明后应反馈一次成功')
    clock = take['clock']
    need(bool(clock['id']), "本段缺少单调时钟身份")
    require(numeric(clock['captured']) <= numeric(clock['micOpened']) <= numeric(clock['stop']), "起录捕获、开麦与停录时序错误")
    require(numeric(clock['proof']) >= max(clock['stop'], numeric(clock['finalReady'])), "收到同笔证明的时序错误")
    receipt_for(take['receipt'], wire)
    changed_field(before, after, writes[0], wire)
    return wire


def model_request(take, wire, expected_count):
    calls = take['modelRequests']
    need(isinstance(calls, list), "缺少按段捕获的模型请求明细")
    require(len(calls) == expected_count, "模型请求次数不符")
    for call in calls:
        require(call['segmentId'] == wire['segmentId'] and call['attemptId'] == take['attemptId'], "模型请求归属了其他段或其他尝试")
        require(call['raw'] == take['raw'] and call['context'] == '' and call['userHint'] == '' and call['externalContext'] == [],
                "模型输入与本段终稿不一致或带入额外上下文")


def positive(take, receiver, notes=False, mode=None):
    route(take, receiver, real=True, notes=notes)
    wire = single_application(take)
    if mode:
        require(take['stopMode'] in mode, "缺少指定的松手、键盘/读屏或点停方式")
    zero(take['during'], 'modelPosts', 'deliveries', 'writes')
    zero(take['extra'], 'confirm', 'authorize', 'review', 'send', 'hotkey', 'retarget')
    raw, result = take['raw'], accepted_text(take, wire)
    calls = len(take['modelRequests'])
    model_request(take, wire, 1 if result != raw else calls)
    require(calls <= 1 and count(take['inferences']) <= calls, "单段重复模型请求或推理次数异常")
    if result != raw:
        require(take['inferences'] == 1 and take['editValidated'] is True, "正确改字缺一次可归属的合法真实推理")
    elif take['candidateCount'] == 0:
        zero(take, 'inferences')
    if notes:
        require(take['panelBefore'] == take['panelAfter'] and take['phoneBefore'] == take['phoneAfter'], "备忘录测试旁写面板或手机文稿")
    return result != raw


def budget(clock):
    need(bool(clock['id']), "缺少同页单调时钟身份")
    start = max(numeric(clock['stop']), numeric(clock['finalReady']))
    elapsed = numeric(clock['decision']) - start
    require(0 <= elapsed <= 2400, f"整理采用/回退超出 2400 ms 或时序错误，实测 {elapsed:g} ms")
    user_wait = numeric(clock['proof']) - clock['stop']
    require(clock['proof'] >= clock['decision'], "读回证明早于整理决定")
    return elapsed, user_wait


def assert_unchanged(before, after):
    require(all(before[key] == after[key] for key in ('target', 'alternate', 'control')), "原框、另一字段或对照意外变化")


def lf_then_undo(take, receiver):
    route(take, receiver)
    a, b, c, d = (take[key] for key in ('before', 'afterVoice', 'afterLf', 'afterUndo'))
    voice, newline = take['voice'], take['newline']
    require(voice['kind'] == 'segment' and newline['kind'] == 'newline' and newline['payload'] == '\n', "独立换行的投递须恰含一个 LF")
    require(voice['deliveryId'] != newline['deliveryId'], "语音与独立 LF 共用了投递 ID")
    require(len(take['writes']) == 3, "须取得语音、LF 和撤销各一次实际字段变更")
    first, second, undo = take['writes']
    changed_field(a, b, first, voice)
    changed_field(b, c, second, newline)
    start, end = a['selection']
    _, original, _ = parts(a['target'], start, end)
    inserted_end = start + utf16_length(voice['payload'])
    left, applied, right = parts(c['target'], start, inserted_end)
    require(applied == voice['payload'] and start == undo['start'] and inserted_end == undo['end'] and undo['value'] == original,
            "撤销触及上一笔语音之外的范围")
    require(a['fieldId'] == undo['fieldId'] == d['fieldId'] and undo['deliveryId'] == voice['deliveryId'], "撤销未绑定原字段和原语音 ID")
    require(d['target'] == left + original + right and d['selection'] == [start, end], "撤销全文、保留 LF 或选区读回错误")
    require(all(a[key] == d[key] for key in ('alternate', 'control')), "撤销旁写其他字段")
    receipt_for(take['voiceReceipt'], voice)
    receipt_for(take['lfReceipt'], newline)
    receipt_for(take['undoReceipt'], voice, 'UNDONE', 'UNDONE')


def grant_readback(row):
    actions = row['actions']
    for name in ('save', 'verify', 'cancelEnable', 'enable', 'reopen', 'disable', 'disableColdStart', 'switchDeployment'):
        action = actions[name]
        zero(action, 'modelPosts', 'draftWrites', 'computerWrites')
        expected = name in ('enable', 'reopen')
        require(action['enabled'] is expected, f"{name} 步骤的开关读回不符")
        if expected:
            require(bool(action['deployment']) and action['grant'] == action['deployment'], "持久授权与部署身份不符")
        else:
            require(action['grant'] is None, f"{name} 步骤仍保有自动授权")
    trial = row['trial']
    require(trial['modelPosts'] == trial['inferences'] == 1 and trial['http'] == 200, "缺一次真实且成功的独立试运行")
    zero(trial, 'deliveries', 'computerWrites', 'automaticPosts')
    require(trial['draftBefore'] == trial['draftAfter'] and trial['targetBefore'] == trial['targetAfter'], "试运行造成正文或目标变化")
    zero(row['inFlight'], 'oldAdoptions', 'oldResultWrites', 'newPostsToOldDeployment')


def accepted_text(take, wire):
    raw, edits = take['raw'], take['acceptedEdits']
    require(take['savedAsr'] == raw and raw.strip(), "原始 ASR 未保留或终稿为空")
    result = apply_edits(raw, edits)
    require(result == take['expectedText'], "整理结果与预先标注结果不同")
    require(wire['payload'] == take['expectedPayload'], "实际投递与冻结的格式和内容不一致")
    rendered = result
    if take['formatIntent'] != 'plain':
        program = "const [format,text]=JSON.parse(require('node:fs').readFileSync(0,'utf8')); process.stdout.write(JSON.stringify(require(process.argv[1]).renderAppend('',format,text)));"
        try:
            evaluation = subprocess.run(['node', '-e', program, str(GESTURE)],
                                        input=json.dumps([take['formatIntent'], result]),
                                        text=True, capture_output=True, timeout=5, check=False)
        except (FileNotFoundError, subprocess.TimeoutExpired) as error:
            raise MissingEvidence("无法用项目的格式渲染器核对实际投递") from error
        require(evaluation.returncode == 0, "锁定手势格式无法按项目规则渲染")
        rendered = json.loads(evaluation.stdout)
    require(rendered == wire['payload'], "实写未保留锁定手势格式或整理结果")
    return result


def fidelity_readback(row, receiver):
    for name in ('keep', 'term', 'self-correction', 'mixed-language', 'ambiguous', 'number', 'negation', 'code', 'path', 'format'):
        take = row[name]
        route(take, receiver)
        wire = single_application(take)
        result = accepted_text(take, wire)
        model_request(take, wire, len(take['modelRequests']))
        raw, edits, spans = take['raw'], take['acceptedEdits'], take['protected']
        checked_kinds = protected_text(raw, result, spans, edits)
        if name in ('number', 'negation', 'code', 'path', 'format'):
            require(name in checked_kinds and take['decision'] == 'rejected' and result == raw,
                    f"{name} 缺保护字段或非法整包未回原文")
        else:
            require((result != raw) == (name in ('term', 'self-correction')), f"{name} 的修正或保留与用例不符")


def fallback_readback(row, receiver):
    for name in ('disabled', 'model-down', 'model-network', 'gateway-error', 'invalid-reply', 'timeout', 'late', 'revoked', 'switch-deployment'):
        take = row[name]
        route(take, receiver)
        wire = single_application(take)
        require(accepted_text(take, wire) == take['raw'], "模型故障段未回到原终稿")
        model_request(take, wire, 0 if name == 'disabled' else len(take['modelRequests']))
        require(len(take['modelRequests']) <= 1, "故障段有额外模型重试")
        require(take['receiverReachable'] is True and take['targetValid'] is True, "故障试验未隔离模型链路")
        zero(take, 'lateAdoptions', 'lateWrites')
        if name in {'revoked', 'switch-deployment'}:
            zero(take, 'newRequestsToOldDeployment')
            require(take['oldGrantAfter'] is None and numeric(take['invalidatedMs']) <= numeric(take['clock']['decision']),
                    '撤权／更换部署尚未撤掉旧授权或回退判定过早')
        budget(take['clock'])
    for kind, resident in (('cold', False), ('warm', True)):
        sample = row[kind]
        require(sample['residentBefore'] is resident, "开录前未确认对应冷／热驻留状态")
        budget(sample['clock'])
    keys = ('appSha256', 'modelDigest', 'audioSha256', 'fieldId', 'loadProfile')
    need(all(row['cold'][key] and row['warm'][key] for key in keys), "缺少同条件冷／热身份")
    require(all(row['cold'][key] == row['warm'][key] for key in keys), "冷／热的版本、音源、目标或负载不相同")


def interrupt_readback(row):
    for name in ('swipe', 'background'):
        take = row[name]
        zero(take, 'deliveries', 'writes')
        assert_unchanged(take['before'], take['after'])
        if name == 'background':
            require(take['statusAfterOldReply'] == '已保存到本地文稿' and take['rawSaved'] is True,
                    "前台恢复状态与原稿保存不符")
    zero(row, 'oldAdoptions', 'oldWrites', 'newCaptionCorruption')


def sequence_readback(row, receiver):
    takes = row['takes']
    need(len(takes) >= 2, "缺少两段刻意同文的连录")
    wires = []
    for take in takes:
        route(take, receiver)
        wires.append(single_application(take))
    require(len({take['raw'] for take in takes}) == 1 and bool(takes[0]['raw'].strip()), "连录对照须为相同有效原文")
    for key in ('segmentId', 'deliveryId', 'invocationId'):
        require(len({wire[key] for wire in wires}) == len(wires), f"不同录音复用了 {key}")
    require(len({take['attemptId'] for take in takes}) == len(takes), "不同段复用了识别尝试 ID")
    sequences = [count(wire['sequence']) for wire in wires]
    require(sequences == sorted(set(sequences)), "实写次序不符或有重复")
    zero(row, 'replayAdoptions', 'replayDeliveries', 'replayWrites')


def limit_readback(row):
    require(numeric(row['heldMs']) >= 60000, "未在实体 Android 按住到采集上限")
    require(row['micReleased'] is True and row['audioRecoverable'] is True, "到限后须释放麦克风并保留可恢复原音")
    zero(row, 'automaticFinals', 'modelPosts', 'deliveries', 'writes')


def invalid_readback(row):
    for name in ('focus', 'caret', 'read-only', 'disconnected', 'restart'):
        take = row[name]
        assert_unchanged(take['afterFault'], take['after'])
        zero(take, 'writes', 'successMessages', 'newDeliveriesAfterRecovery')
        require(take['raw'] == take['copyableRaw'], "原目标失效后未保住可复制原文")
    lost = row['lost-proof']
    zero(lost, 'retryPosts', 'reroutes')
    need(bool(lost['queries']), "缺原投递 ID 的对账请求")
    require(all(q['deliveryId'] == lost['deliveryId'] and q['targetDeviceId'] == lost['targetDeviceId'] and q['method'] == 'GET'
                for q in lost['queries']), "恢复时没有只读查询原电脑的原 ID")
    require(lost['successBeforeProof'] is False, "未取得同笔证明就显示成功")
    wire = lost['wire']
    require(wire['deliveryId'] == lost['deliveryId'] and wire['targetDeviceId'] == lost['targetDeviceId'], '失证前的原笔与查询不匹配')
    if lost['receipt']:
        terminal = lost['receipt']
        require((terminal['state'], terminal['applyStatus']) in {('APPLIED', 'PROVED'), ('NOT_APPLIED', 'REJECTED')},
                '原 ID 查询终态缺可信应用或明确零写证明')
        receipt_for(terminal, wire, terminal['state'], terminal['applyStatus'])
    else:
        require(lost['pendingAfterQuery'] is True, '缺可信原证据时未保留待查')


def race_readback(row):
    for operation in ('voice', 'newline', 'undo'):
        for cause in ('focus', 'caret', 'content'):
            take = row[operation][cause]
            verify, change, dispatch = map(numeric, (take['lastVerifyMs'], take['changedMs'], take['dispatchMs']))
            require(verify < change < dispatch, "竞态注入没有落在最后核对和实际派发之间")
            assert_unchanged(take['afterFault'], take['after'])
            zero(take, 'writes', 'submits', 'successMessages')


def silence_readback(row):
    need(len(row['takes']) > 0, "缺少实体麦静默段")
    for take in row['takes']:
        require(take['microphone'] == 'physical' and take['micReleased'] is True, "缺实体麦或实际释放读回")
        require(take['draftBefore'] == take['draftAfter'], "无主动口述时正文发生变化")
        zero(take, 'modelPosts', 'deliveries', 'writes')
