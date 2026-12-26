"""Offline replay of the 2026-12-05 Qwen evidence, with historical scope preserved."""

import json
import re
import runpy
from hashlib import sha256
from pathlib import Path
from statistics import median
from subprocess import CalledProcessError
from urllib.parse import urlsplit
from zipfile import BadZipFile, ZipFile

from contract import required_cases, supplemental_cases
from readbacks import (
    Contradiction, MissingEvidence, apply_edits, changed_field, need, numeric,
    protected_text, receipt_for, require, utf16_length, zero,
)

EVIDENCE = Path('apps/voice-input-mobile/evidence')
QWEN = EVIDENCE / 'qwen-final-2026-12-05'
EARLIER = EVIDENCE / 'web-voice-quality-latency-2026-12-04'
SUMMARY = QWEN / 'acceptance.zh-CN.md'
LINKED = QWEN / 'linked'
DELIVERY_PLATFORMS = ('expo-web', 'android', 'mac4g')
RECEIVER = '/v1/voice-input/segments'
CAPTURE = '/v1/focused-input/invocations'
BUILDS = (
    ('final', 18868, '02cca2ed80eee6e4093c3c8f869d3ed6f80cc54114d36a189b1c32bfc7501d2e', 32, 48, 34),
    ('ego-final', 18672, 'db038a8628d6f9393c39e372c1f0dfcb3a1908260f3816e5150ebef5b840cddc', 32, 48, 34),
    ('origin-18672', 18672, '8440863f6f016cb6c8e3fad56cb93addc6aa7471fada397be726cbabf21f7f11', 2, 6, 1),
)
WAV_BATCHES = (
    ('mac24-direct-ar01-build', 0, (1,)), ('mac24-ar01-four', 3, (1,)),
    ('mac24-ar01-hold-repeat', 1, ()), ('mac24-direct-current', 3, (4,)),
    ('current', 4, ()), ('literal', 1, ()),
)
DIRECT_BUNDLES = {
    'mac24-direct-ar01-build': BUILDS[1][2], 'mac24-ar01-four': BUILDS[1][2],
    'mac24-ar01-hold-repeat': BUILDS[1][2], 'mac24-direct-current': BUILDS[2][2],
}


class Archive:
    def __init__(self, root):
        self.root = root
        self.checks = []
        self.stats = {}
        self.artifacts = {}

    def evidence(self, path, locator=None):
        path = Path(path)
        if path not in self.artifacts:
            digest = sha256()
            try:
                with (self.root / path).open('rb') as source:
                    for chunk in iter(lambda: source.read(1024 * 1024), b''):
                        digest.update(chunk)
                fingerprint = digest.hexdigest()
            except OSError:
                fingerprint = None
            self.artifacts[path] = {'path': path.as_posix(), 'sha256': fingerprint}
        result = dict(self.artifacts[path])
        if locator:
            result['locator'] = locator
        return result

    def raw(self, path):
        return (self.root / path).read_text(encoding='utf-8')

    def parsed(self, path):
        return json.loads(self.raw(path))

    def add(self, case, title, expected, actual, status, evidence):
        self.checks.append(dict(id=case, title=title, expected=expected, actual=actual,
                                status=status, evidence=evidence))

    def run(self, case, title, expected, attachments, evaluate):
        evidence = [self.evidence(*item) if isinstance(item, tuple) else self.evidence(item) for item in attachments]
        try:
            actual, stats = evaluate()
            self.stats[case] = stats
            missing = [item['path'] for item in evidence if item['sha256'] is None]
            need(not missing, '缺少归档附件 ' + ', '.join(missing))
            status = 'pass'
        except Contradiction as error:
            actual, status = str(error), 'fail'
        except (MissingEvidence, OSError, KeyError, IndexError, TypeError, ValueError, BadZipFile) as error:
            actual, status = f'待补齐或无法解读原证据（{error}）', 'pending'
        self.add(case, title, expected, actual, status, evidence)


def unique(rows, predicate, message):
    matches = [row for row in rows if predicate(row)]
    need(bool(matches), message)
    require(len(matches) == 1, '证据重复：' + message)
    return matches[0]


def matrix(report, folder, port, build, count, checkpoints, writes):
    directory = QWEN / 'recovery' / folder
    log = directory / 'browser.log'
    records = sorted(path.relative_to(report.root) for path in (report.root / directory).glob('*.json'))
    attachments = [log]
    for record in records:
        attachments.extend((record, record.with_name(record.stem + '-app.png'),
                            record.with_name(record.stem + '-fields.png')))
    case = f'history-browser-{folder}'
    group = 'AR05 专项' if count == 2 else 'AR03–AR06'

    def evaluate():
        text = report.raw(log)
        pattern = r'^✔ (AR0[3-6] .+) \([0-9.]+ms\)$'
        cases = re.findall(pattern, text, re.M)
        summary = dict(re.findall(r'^(?:ℹ|#) (tests|pass|fail|cancelled|skipped|todo) (\d+)$', text, re.M))
        need(len(summary) == 6, '缺浏览器原始测试汇总')
        require(summary == dict(tests=str(count), **{'pass': str(count), 'fail': '0'},
                                cancelled='0', skipped='0', todo='0'), '浏览器测试汇总与通过数不符')
        require(len(cases) == len(set(cases)) == count, '逐项测试成功行或独立测试名称数量不符')
        require({line[:4] for line in cases} == ({'AR05'} if count == 2 else {'AR03', 'AR04', 'AR05', 'AR06'}),
                '浏览器测试场景范围与登记不符')
        need(len(records) >= checkpoints, f'仅找到 {len(records)}/{checkpoints} 份原检查点')
        require(len(records) == checkpoints, '原检查点数量与历史登记不符')
        applications = {}
        for record in records:
            row = report.parsed(record)
            source = urlsplit(row['build']['url'])
            require(row['origin'] == f'http://127.0.0.1:{port}' and source.scheme == 'http' and
                    source.netloc == f'127.0.0.1:{port}' and row['build']['sha256'] == build,
                    f'{record.name} 实际加载构建或源不符')
            zero(row, 'inferenceCount')
            fields = row['fields']
            require(fields['alternate']['text'] == row['alternateField'] and
                    fields['control']['text'] == row['controlField'], f'{record.name} 旁写对照或其他字段')
            changes = [entry for entry in fields['changes'] if entry['kind'] == 'segment']
            require(len({entry['deliveryId'] for entry in changes}) == len(changes), f'{record.name} 语音 ID 重复落字')
            observed_writes = [entry for entry in row['writes'] if entry['wire']['kind'] == 'segment']
            require(len(observed_writes) == len(changes), f'{record.name} 写入日志和 DOM 实写数不一致')
            for change in changes:
                delivery = change['deliveryId']
                entry = unique(observed_writes, lambda w: w['wire']['deliveryId'] == delivery, '缺对应 DOM 实写的协议写入')
                wire = entry['wire']
                receipt_for(entry['receipt'], wire)
                unique(row['posts'], lambda p: p == wire, '缺原投递')
                unique(row['captures'], lambda c: c['id'] == wire['invocationId'], '缺起录租约')
                require(change['field'] == 'original' and change['value'] == wire['payload'], '有错字段或错字串实写')
                previous = applications.setdefault(delivery, entry)
                require(previous == entry, '同投递跨检查点的实写或回执不一致')
        require(len(applications) == writes, f'独立语音实写 {len(applications)}，预期 {writes}')

        waits = {}
        for suffix, trigger in (('', 'pagehide'), ('-blur', 'blur')):
            row = report.parsed(directory / f'ar05-background-idle{suffix}.json')
            require(row['trigger'] == trigger and row['restoredCaption'] == row['idleCaption'] == '已保存到本地文稿',
                    '回前台的保存提示或触发方式不符')
            require(not row['posts'] and not row['writes'] and not row['fields']['changes'], '中断段出现落字')
            require(row['fields']['original']['text'] == row['originalField'] and
                    row['draft'] == '请用马克当格式', '回前台时原框或保存文稿不符')
            late = unique(row['events'], lambda e: e['event'] == 'model-late-release', '缺中断段晚包时间')
            elapsed = numeric(row['observedAtMs']) - numeric(late['ms'])
            require(elapsed >= 2400, '中断段晚包的继续观察不足 2400 ms')
            waits[trigger] = round(elapsed, 3)
        resumed = report.parsed(directory / 'ar05-resumed.json')
        require(resumed['afterLateReply'] == '下一' and resumed['restoredCaption'] == '已保存到本地文稿',
                '中断段旧回包覆盖新段字幕')
        require(len(resumed['posts']) == len(resumed['writes']) == 1 and
                resumed['posts'][0]['segmentId'] != resumed['interruptedId'], '旧段投递或新段重复投递')
        require(resumed['fields']['original']['text'] == '前A下一段请用Markdown格式B\n后', '新段的独立字段全文不符')
        return (f'{len(cases)}/{count}，{len(records)} 个检查点实收 {build}。{writes} 笔独立 DOM 实写，'
                '错字段 0，重复实写 0，真实推理 0。',
                dict(testCount=count, passed=len(cases), checkpoints=len(records), browserBuildSha256=build,
                     browser=resumed['browser'], scope='browser-fixture', inferenceCount=0,
                     uniqueDomWrites=len(applications), lateObservationMs=waits, testNames=cases))

    report.run(case, f'{port} {group} 浏览器夹具',
               f'原测试日志逐项 {count}/{count}，同一实际加载构建，原 DOM 字段、晚包与同笔回执对应。',
               attachments, evaluate)


def field_snapshot(fields):
    target = fields['original']
    return dict(fieldId='original', target=target['text'], selection=[target['start'], target['end']],
                alternate=fields['alternate'], control=fields['control'])


def duration(end, start):
    value = numeric(end) - numeric(start)
    require(value >= 0, '同一单调时钟的事件顺序错误')
    return value


def wait_statistics(values):
    return dict(n=len(values), medianMs=round(median(values), 3) if values else None,
                minMs=round(min(values), 3) if values else None,
                maxMs=round(max(values), 3) if values else None)


def dom_take(row):
    trace, wire, receipt = row['trace'], row['wire'], row['receipt']
    zero(row['during'], 'model', 'writes')
    during, fields = row['during']['fields'], row['fields']
    prior, observed = during['changes'], fields['changes']
    require(observed[:len(prior)] == prior, '实写历史在本段运行中变化')
    changes = observed[len(prior):]
    require(row['writes'] == len(changes) == 1, '本段存在重复写入或缺少独立读回')
    require(during['focus'] == 'original' and wire['kind'] == 'segment', '起录字段或投递类型不符')
    before, after = field_snapshot(during), field_snapshot(fields)
    change = changes[0]
    changed_field(before, after, {**change, 'fieldId': change['field']}, wire)
    require(change['before'] == before['target'] and change['after'] == after['target'], '实写事件与字段日志不一致')
    receipt_for(receipt, wire)
    require(len(trace['receiver']) == 2 and len(trace['model']) == 1, '缺少捕获、交付或同段唯一模型请求')
    capture = unique(trace['receiver'], lambda e: e['route'] == CAPTURE, '缺开麦前焦点租约')
    delivery = unique(trace['receiver'], lambda e: e['route'] == RECEIVER, '缺交付时标')
    require(capture['lease'] == wire['invocationId'] and delivery['bodyId'] == wire['deliveryId'] and
            delivery['receipt'] == receipt, '原租约、投递或回执身份不符')
    pcm = unique(trace['media'], lambda e: e['kind'] == 'pcm', '缺首个 PCM 时标')
    require(capture['end'] <= pcm['at'], '焦点租约在 PCM 之后取得')
    model = trace['model'][0]
    identity, data = model['query']['identity'], model['query']['data']
    require(model['status'] == 200 and model['reply']['identity'] == identity and
            identity['segmentId'] == wire['segmentId'], '模型回包与原段身份不符')
    require(data['rawText'] == data['inputText'] == row['raw'] and data['context'] == data['userHint'] == ''
            and not data['terms'], '模型请求与本段原文不符或带入额外文本')
    edits = model['reply']['edits']
    require(apply_edits(row['raw'], edits) == wire['payload'], 'UTF-16 编辑复算与实际投递文字不符')
    spans = []
    if row['id'] == 'S2':
        for word, kind in (('不要', 'negation'), ('三份', 'number')):
            need(word in row['raw'], f'S2 原稿缺保护字段 {word}')
            require(word in wire['payload'], f'S2 投递丢失保护字段 {word}')
            size = utf16_length(word)
            old = utf16_length(row['raw'].split(word, 1)[0])
            new = utf16_length(wire['payload'].split(word, 1)[0])
            spans.append(dict(kind=kind, raw=[old, old + size], result=[new, new + size]))
        protected_text(row['raw'], wire['payload'], spans, edits)
    begin, end = row['modelStart'], row['modelEnd']
    require(begin['run'] == end['run'] and end['seq'] - begin['seq'] == end['calls'] - begin['calls'] == 1,
            '原网关没有记录本段唯一实际推理')
    final = unique(trace['asr'], lambda e: e['final'] and e['attempt'] == identity['attemptId'], '缺同一识别尝试的终帧')
    require(all(e['attempt'] == identity['attemptId'] for e in trace['asr']) and
            ''.join(e['text'] for e in trace['asr']) == row['raw'], 'ASR 帧重组与原始终稿不符')
    gesture = 'pointerup' if row['gesture'] == 'hold' else 'click'
    stop = unique(trace['stop'], lambda e: e['event'] == gesture, '缺正常结束事件')['at']
    require(stop == row['stopMs'], '登记的停录起点不等于实际松手或点停止时标')
    final_time = numeric(final['at'])
    start = max(numeric(stop), final_time)
    require(start <= model['start'] <= model['end'] <= delivery['start'] <= delivery['end'], '同段最终请求、投递及证明时序错误')
    result = dict(sample=row['id'], stopMode=row['gesture'], deliveryId=wire['deliveryId'],
                  receiptId=receipt['receiptId'], attemptId=identity['attemptId'],
                  stopMs=stop, asrFinalFrameMs=final_time, postStartMs=model['start'],
                  postResponseMs=model['end'], deliveryStartMs=delivery['start'], proofMs=delivery['end'],
                  stopToAsrMs=round(final_time - stop, 3),
                  modelRoundTripMs=round(duration(model['end'], model['start']), 3),
                  stopToProofMs=round(duration(delivery['end'], stop), 3),
                  finalFrameOrStopToDeliveryMs=round(duration(delivery['start'], start), 3),
                  decisionMs=None, budgetMs=None, editCount=len(edits), protectedRanges=spans)
    return result


def wav_replay(report, name, proved, failed_numbers):
    directory = LINKED / name
    log = directory / 'linked.json'
    attachments = [log]
    for take in range(1, proved + len(failed_numbers) + 1):
        outcome = 'unfinished' if take in failed_numbers else 'result'
        attachments.extend(directory / f'take-{take}-{suffix}.png' for suffix in ('recording', outcome, 'fields'))
    audio = {sample: EARLIER / f'samples/{sample}.wav' for sample in ('S2', 'S4', 'S7')}
    audio['TS'] = LINKED / 'literal-ts.wav'
    samples = ('TS',) if name == 'literal' else ('S7',) if proved + len(failed_numbers) == 1 else ('S2', 'S4', 'S7')
    attachments.extend(audio[sample] for sample in samples)

    def evaluate():
        raw = report.parsed(log)
        # The fixture uses macos_ax in its protocol envelope. The source role is established by this archive's provenance.
        require(raw['scope'] == 'fixed WAV → production Expo/ASR/model → isolated browser fields and receiver fixture',
                '原日志不属于此固定 WAV 与隔离 DOM 接收器批次')
        if name in DIRECT_BUNDLES:
            require(raw['webBundle']['sha256'] == DIRECT_BUNDLES[name], '直连本机 ASR 批次加载的构建不符')
        need(len(raw['rows']) >= proved, '缺历史成功段原始轨迹')
        failed = raw.get('failedTakes', [])
        if 'unfinished' in raw:
            failed = [*failed, {**raw['unfinished'], 'take': len(raw['rows']) + 1, 'status': raw['lastBody']}]
        need(len(failed) >= len(failed_numbers), '缺历史失败段原始轨迹')
        require(len(raw['rows']) == proved and tuple(r['take'] for r in failed) == failed_numbers,
                '原始批次成功数或超时段序号与登记不符')
        for row in [*raw['rows'], *failed]:
            require(row['id'] in samples, '原日志音源样本与批次登记不符')
            checksum = report.evidence(audio[row['id']])['sha256']
            need(checksum is not None, '固定 WAV 原文件缺失')
            require(checksum == row['wavSha256'], '固定 WAV 实际哈希和采集记录不符')
        rows = [dom_take(row) for row in raw['rows']]
        for index, row in enumerate(rows):
            row['source'] = f'{log.as_posix()}#/rows/{index}'
        require(len({row['deliveryId'] for row in rows}) == len(rows), '批次中多个录音共用原投递 ID')
        for row in failed:
            require('识别超时，请重说' in row['status'], 'ASR 未完成段的产品状态不符')
            zero(row, 'writes')
            zero(row['during'], 'model', 'writes')
            require(row['initial'] == row['fields'] and not row['trace']['model'] and
                    all(r['route'] != RECEIVER for r in row['trace']['receiver']), 'ASR 超时段改稿或产生 model POST / 投递')
            require(not any(event['final'] for event in row['trace']['asr']), '已登记超时的段有有效 ASR 终帧')
        return (f'{len(rows)}/{proved + len(failed_numbers)} 笔取得隔离 DOM 同笔证明，'
                f'{len(failed_numbers)} 笔 ASR 超时且零模型 POST、零电脑投递。',
                dict(audio='digital-wav', target='isolated-dom', source=log.as_posix(),
                     actualBundleSha256=raw.get('webBundle', {}).get('sha256'), attempts=proved + len(failed_numbers),
                     asrTimeouts=len(failed_numbers), rows=rows,
                     stopToAsr=wait_statistics([r['stopToAsrMs'] for r in rows]),
                     modelRoundTrip=wait_statistics([r['modelRoundTripMs'] for r in rows]),
                     stopToProof=wait_statistics([r['stopToProofMs'] for r in rows])))

    report.run(f'history-wav-{name}', f'固定 WAV 批次 {name}',
               '分开对账隔离字段成功段与 ASR 超时段。成功段复算原文、UTF-16 编辑、三字段、原投递、回执和停录至证明。',
               attachments, evaluate)


def pixel(report):
    native = QWEN / 'native'
    provenance, field = native / 'candidate-provenance.json', native / 'field-readback.json'
    apk = native / 'pixel5-grouped-ar01.apk'
    screenshots = [native / f'installed-{name}.png' for name in ('model-options', 'model-end', 'computer-redacted')]

    def evaluate():
        record, installed = report.parsed(provenance), report.parsed(field)
        candidate, baseline = record['candidateAPK'], record['baselineAPK']
        observed = report.evidence(apk)['sha256']
        need(observed is not None, '候选 APK 文件缺失')
        require(observed == candidate, '候选 APK 实物与登记 SHA-256 不符')
        candidate_bundle = 'assets/index.android.bundle'
        with ZipFile(report.root / apk) as archive:
            require(sha256(archive.read(candidate_bundle)).hexdigest() == record['candidateJS'],
                    '候选实际内嵌 Hermes 与登记 SHA-256 不符')
        readback = record['physicalDevicePackageReadback']
        require(installed['installedApkSha256AtFinalRead'] == baseline == readback['packageSHA256'] != candidate,
                '已装留样与候选 APK 的身份或差异不符')
        require(installed['user'] == readback['user'] == 0 and
                installed['initialPackage'] == readback['foregroundPackage'] == record['package'], 'Android 用户或包名不符')
        require(record['identityCheck']['sameFullSignerVerificationOutput'] is True and
                re.fullmatch(r'[0-9a-f]{64}', record['certificateSHA256']), '签名比对记录不符')
        require(record['installed'] is False and record['runOnPhone']['installed'] is False, '候选未安装的历史记录不一致')
        for item in [field, *screenshots]:
            checksum = report.evidence(item)['sha256']
            need(checksum is not None, f'缺少历史已装版本附件 {item.name}')
            require(checksum == record['archivedDeviceEvidenceUnchanged'][item.name], f'历史附件 {item.name} 哈希不符')
        return (f'主机记录为同签名。设备用户 0 实际读回 {baseline}，候选文件实算 {candidate}，候选未实装。',
                dict(installedApkSha256=baseline, candidateApkSha256=candidate, candidateBundleSha256=record['candidateJS'],
                     archivedSignerCertificateSha256=record['certificateSHA256'], installedReadAt=readback['at'],
                     candidateInstalled=False, package=record['package'], versionName=record['versionName'],
                     versionCode=record['versionCode'], scopedTo='host-candidate-and-old-device-readback'))

    report.run('history-pixel-build', 'Pixel 5 原安装与同签候选',
               '核对实际 APK 与 Hermes 字节、历史同签核验及用户 0 已装包身份。候选与已装哈希分别取证。',
               [SUMMARY, (provenance, '/physicalDevicePackageReadback'), (provenance, '/identityCheck'),
                apk, (field, '/installedApkSha256AtFinalRead'), *screenshots], evaluate)


def mac_panel(report):
    host = QWEN / 'web/host-readback.json'
    notes = EVIDENCE / 'notes-direct-input-2026-12-05/acceptance.zh-CN.md'

    def evaluate():
        raw = report.parsed(host)['mac4g']
        panel = raw['panel']
        receipt = panel['historicReceipt']
        require((receipt['state'], receipt['applyStatus'], receipt['targetKind']) == ('APPLIED', 'PROVED', 'opendesk-panel'),
                '历史回执状态或路由与 OpenDesk 面板登记不符')
        require(bool(receipt['delivery'] and receipt['receipt'] and receipt['documentPrefix']) and
                receipt['invocationPresent'] is False, '缺少面板锚定或历史租约形态不符')
        zero(raw, 'newCaptureRequestsFromThisProbe', 'newDeliveryRequestsFromThisProbe')
        installed = report.parsed(QWEN / 'native/field-readback.json')['receiver']
        require(installed['port'] == panel['port'] and installed['bundleVersionAtExecutable'] == panel['runtime'],
                '手机现场路由与 Mac4g 原面板版本不符')
        require(all(installed[k] is None for k in ('newFocusLease', 'newDeliveryId', 'newAppliedProved')),
                '本次现场探针出现未登记的新投递')
        return (f'OpenDesk {panel["runtime"]}，端口 {panel["port"]}，原投递 {receipt["delivery"]}、原回执 '
                f'{receipt["receipt"]}，面板文稿 {receipt["documentPrefix"]}；本轮新捕获与投递均为 0。',
                dict(receiverSha256=panel['exeSha256'], receiverVersion=panel['runtime'],
                     historicReceipt=receipt, newDeliveryCount=0, newExternalFieldProofs=0))

    report.run('history-mac4g-panel', 'Mac4g 原配对 OpenDesk 面板锚定',
               '按真实目标和回执范围归档 48448 面板原笔及现场无新投递。',
               [(host, '/mac4g/panel/historicReceipt'), notes, (QWEN / 'native/field-readback.json', '/receiver')], evaluate)


def silence(report):
    web = QWEN / 'web'
    paths = [web / f'physical-silence{suffix}.json' for suffix in ('', '-second', '-third', '-cue-off')]
    rows, failures, missing = [], [], []
    for path in paths:
        try:
            raw = report.parsed(path)
            live, stopped = raw['live'], raw['after']
            track = unique(live['tracks'], lambda track: '(Built-in)' in track['label'], '缺内置麦音轨')
            require(live['native'] and not live['ownOverride'] and live['permission'] == 'granted' and
                    track['readyState'] == 'live' and not track['muted'], '采集源与实体麦登记不符')
            require(any(t['label'] == track['label'] and t['readyState'] == 'ended' for t in stopped['tracks']),
                    '停录后实体麦轨道未释放')
            zero(raw['counters'], 'models', 'deliveries')
            trace = raw['trace']
            stop = unique(trace['gestures'], lambda e: e['type'] == 'pointerup' and e['trusted'], '缺可信松手事件')['at']
            finals = [e for e in trace['events'] if e['event'] == 'asr-response' and e['final']]
            end = finals[0] if finals else unique(trace['events'], lambda e: e['event'] == 'asr-close', '缺 ASR 关闭事件')
            before, after = raw.get('draftLengthBefore'), raw.get('draftLengthAfter')
            if before is not None and isinstance(raw.get('beforeDoc'), str):
                require(utf16_length(raw['beforeDoc']) == before, '文本与草稿起始长度不一致')
            if after is not None and isinstance(raw.get('afterDoc'), str):
                require(utf16_length(raw['afterDoc']) == after, '文本与草稿结束长度不一致')
            if before is None or after is None:
                missing.append(path.name + ' 缺末值独立读回')
            elif before != after or raw['matchesDraft'] is False:
                failures.append(f'{path.name} 文稿 UTF-16 {before}→{after}')
            rows.append(dict(source=path.as_posix(), status=raw.get('status'), stopToAsrFinalOrCloseMs=round(duration(end['at'], stop), 3),
                             nonemptyFinal=bool(finals and finals[0]['textLength']),
                             draftBeforeUnits=before, draftAfterUnits=after, pcmBytes=trace['pcmBytes'], pcmPeak=trace['pcmPeak'],
                             modelPosts=raw['counters']['models'], deliveries=raw['counters']['deliveries']))
        except Contradiction as error:
            failures.append(f'{path.name} {error}')
        except (MissingEvidence, OSError, KeyError, TypeError, ValueError) as error:
            missing.append(f'{path.name} {error}')
    evidence = [report.evidence(path) for path in paths + [web / 'acceptance.zh-CN.md',
                web / 'physical-silence-second.png', web / 'physical-silence-cue-off.png']]
    report.stats['history-physical-silence'] = dict(audio='physical-silence', recorded=len(rows), rows=rows,
                                                   nonemptyFinals=sum(r['nonemptyFinal'] for r in rows))
    actual = (f'归档 {len(rows)} 笔，{sum(r["nonemptyFinal"] for r in rows)} 笔非空终帧，'
              f'{sum(r["status"] == "识别超时，请重说" for r in rows)} 笔超时')
    report.add('history-physical-silence', 'Web 历史实体麦静默', '无主动口述时原草稿不变，模型与电脑投递零，停录后轨道释放。',
               '；'.join([actual, *failures, *missing]), 'fail' if failures else 'pending' if missing else 'pass', evidence)


def historical_audio_timing(report):
    coverage = QWEN / 'quality/historical.json'
    sources = {'digital-wav': EARLIER / 'digital-release.json', 'speaker-replay': EARLIER / 'acoustic-replay.json',
               'recheck': EARLIER / 'recheck-2026-12-05/live.json', 'fault': EARLIER / 'recheck-2026-12-05/faults.json'}
    probe_paths = [QWEN / f'quality/development-{name}.json' for name in ('prompts', 'current', 'repeat')]

    def sample(row, path, index):
        trace = row['trace']
        event, control = ('pointerup', 'voice-pane') if row['mode'] == 'hold' else ('click', 'hands-free')
        stop = unique(trace['inputs'], lambda e: e['name'] == event and e['id'] == control and e['trusted'],
                      '缺历史停止动作')['at']
        final = unique(trace['asr'], lambda e: e.get('final') is True, '缺历史 ASR 终帧')['at']
        proof = unique(trace['exchanges'], lambda e: e.get('receipt', {}).get('state') == 'APPLIED' and
                       e['receipt']['applyStatus'] == 'PROVED', '缺历史证明响应')['headersAt']
        model = unique(trace['models'], lambda e: e['method'] == 'POST', '缺历史模型请求')
        rtt = duration(model['bodyAt'], model['at']) if model.get('bodyAt') is not None else None
        return dict(source=f'{path.as_posix()}#/{index}', sample=row['id'], case=row.get('label'),
                    stopToAsrMs=round(duration(final, stop), 3), stopToProofMs=round(duration(proof, stop), 3),
                    modelRoundTripMs=None if rtt is None else round(rtt, 3))

    def describe(rows):
        return dict(attempts=len(rows), rows=rows, **{
            key: wait_statistics([row[key] for row in rows if row[key] is not None])
            for key in ('stopToAsrMs', 'stopToProofMs', 'modelRoundTripMs')})

    def evaluate():
        historical = report.parsed(coverage)
        groups = {}
        for cohort, path in sources.items():
            require(report.evidence(path)['sha256'] == historical['inputSha256'][path.relative_to(EARLIER).as_posix()],
                    f'{path.name} 与归档登记哈希不符')
            rows = report.parsed(path)
            if cohort == 'recheck':
                for label, resident in (('cold', False), ('warm', True)):
                    index, record = unique(list(enumerate(rows)), lambda item: item[1]['label'] == label, '缺冷／热模型历史样本')
                    require(bool(record['residentBefore']) == resident, '历史冷／热加载状态与模型驻留不符')
                    groups[label] = describe([sample(record, path, index)])
            else:
                groups[cohort] = describe([sample(row, path, index) for index, row in enumerate(rows)])
        groups['human'] = describe([])
        probes = {'cold-probe': [], 'warm-probe': []}
        for path in probe_paths:
            raw = report.parsed(path)
            for label in probes:
                index, row = unique(list(enumerate(raw['rows'])), lambda item: item[1]['group'] == label and item[1]['arm'] == 'baseline',
                                    '缺单独冷／热文本模型探针')
                require(bool(row['residentBefore']) == (label == 'warm-probe'), '文本探针驻留状态与冷／热分组不符')
                inference = unique(row['inferences'], lambda item: item['completed'], '缺单次模型推理')
                probes[label].append(dict(source=f'{path.as_posix()}#/rows/{index}', postMs=row['postMs'],
                                          textReadyToDecisionMs=row['finalReadyToDecisionMs'], loadMs=inference['loadNs'] / 1e6,
                                          promptMs=inference['promptEvalNs'] / 1e6, generationMs=inference['generationNs'] / 1e6))
        for label, rows in probes.items():
            groups[label] = dict(attempts=len(rows), rows=rows, **{
                key: wait_statistics([row[key] for row in rows])
                for key in ('postMs', 'textReadyToDecisionMs', 'loadMs', 'promptMs', 'generationMs')})
        digital, speaker = groups['digital-wav'], groups['speaker-replay']
        return (f'数字注入 n={digital["attempts"]}、外放回采 n={speaker["attempts"]}，停录至证明中位 '
                f'{digital["stopToProofMs"]["medianMs"]}/{speaker["stopToProofMs"]["medianMs"]} ms；真人口述 n=0。'
                '历史冷、热、故障和文本模型探针分别计量。', groups)

    report.run('history-wait-cohorts', '历史数字注入、外放回采及冷／热／故障等待',
               '从历史逐笔同页时标复算等待。单独复算冷／热文本模型探针；真人口述本归档无样本。',
               [coverage, *sources.values(), *probe_paths], evaluate)


def refinement_budget(report):
    paths = [QWEN / f'recovery/{folder}/ar04-no-response.json' for folder in ('final', 'ego-final')]
    expected = '用同一单调钟按 max(正常结束、有效终稿就绪) 至采用或确定回退计算。停录至原证明单列。'

    def evaluate():
        rows = []
        for path in paths:
            row = report.parsed(path)
            events = row['events']
            stop = unique(events, lambda e: e['event'] == 'click' and e['name'] == '停止', '缺正常点停时标')['ms']
            ready = unique(events, lambda e: e['event'] == 'client-final-ready', '缺客户端终稿就绪时标')['ms']
            start = max(numeric(stop), numeric(ready))
            wire = unique(row['posts'], lambda p: p['kind'] == 'segment', '缺回退原笔')
            id = wire['deliveryId']
            segment = wire['segmentId']
            posted = unique(events, lambda e: e['event'] == 'model-post-start' and e['segmentId'] == segment, '缺本段模型请求')['ms']
            aborted = unique(events, lambda e: e['event'] == 'model-abort' and e['segmentId'] == segment, '缺同笔中止记录')['ms']
            proof = unique(events, lambda e: e['event'] == 'exchange-response' and e.get('deliveryId') == id and
                           (e.get('state'), e.get('applyStatus')) == ('APPLIED', 'PROVED'), '缺同笔应用证明时标')['ms']
            require(start <= posted <= aborted <= proof, '模型故障段单调时序错误')
            rows.append(dict(source=f'{path.as_posix()}#/events', deliveryId=id, stopMs=stop, finalReadyMs=ready,
                             startMs=start, modelAbortMs=aborted, proofMs=proof, decisionMs=None,
                             budgetMs=None, readyOrStopToAbortMs=round(duration(aborted, start), 3),
                             stopToProofMs=round(duration(proof, stop), 3)))
        report.stats['history-refinement-budget'] = dict(scope='browser-fixture', faultAttempts=len(rows),
                                                          measuredDecisions=0, rows=rows)
        raise MissingEvidence('历史原迹有终帧、POST、中止和原证明时标。缺整理采用或确定回退的事件。'
                              '固定 WAV 原迹还缺客户端终稿就绪时标。')

    report.run('history-refinement-budget', '2400 ms 整理预算', expected,
               [*((path, '/events') for path in paths), (LINKED / 'mac24-ar01-four/linked.json', '/rows')], evaluate)


def frozen_fidelity(report):
    quality = QWEN / 'quality'
    scorer = quality / 'score-quality.py'
    corpus = quality / 'holdout.json'
    capture = quality / 'holdout-results.json'
    evidence = [scorer, (corpus, '/13'), *((capture, f'/rows/{index}') for index in range(52, 56)),
                quality / 'freeze-supplement.json', quality / 'proposal-lock.json',
                'apps/voice-input-mobile/src/refinement/engine.js']
    case = 'history-ar03-frozen-fidelity'

    def evaluate():
        # The archived scorer validates the frozen inputs and projects each UTF-16 range.
        # Its entry point writes reports, so call only the two read-only functions.
        try:
            scorer_module = runpy.run_path(str(report.root / scorer))
            scored, _ = scorer_module['score_rows'](*scorer_module['load_inputs']())
        except CalledProcessError as error:
            raise MissingEvidence('冻结词法保护范围的 Node 复算未完成') from error
        held = [row for row in scored if row['cohort'] == 'H']
        require(len(held) == 25, '冻结 H 组样本数不符')
        h14 = unique(held, lambda row: row['id'] == 'H14', '缺 H14 取证')
        routes = {}
        for arm in ('baseline', 'candidate', 'deployed', 'comparison'):
            guards = [row['routes'][arm]['protection'] for row in held]
            damaged = [dict(sample=row['id'], **span) for row in held
                       for span in row['routes'][arm]['protection']['damaged']]
            route = h14['routes'][arm]
            routes[arm] = dict(eligibleRanges=sum(guard['eligibleRanges'] for guard in guards),
                               damaged=damaged, h14Choice=route['choice'],
                               h14Edits=route['appliedEdits'], h14Final=route['final'])
        stats = dict(scope='synthetic-final-real-model', samples=len(held), h14Raw=h14['raw'],
                     h14Reference=h14['reference'], routes=routes, actualTargetProofs=0)
        report.stats[case] = stats
        names = {'baseline': '共享树基线', 'candidate': '锁定候选', 'deployed': '部署源码复刻', 'comparison': '全文提示对照'}
        results = '、'.join(f'{names[key]} {len(result["damaged"])}/{result["eligibleRanges"]}'
                           for key, result in routes.items())
        actual = f'冻结 H 组 {len(held)} 段。保护范围损伤 {results}。范围为合成终稿、真实模型及客户端编辑采用，实际电脑目标证明 0。'
        if any(route['damaged'] for route in routes.values()):
            baseline = routes['baseline']
            if any(span['sample'] == 'H14' and span['text'] == '嗯' for span in baseline['damaged']):
                actual += (f' H14 的有意应答在共享树基线被采纳的编辑删除。'
                           f'原文「{h14["raw"]}」，结果「{baseline["h14Final"]}」。')
            raise Contradiction(actual)
        return actual, stats

    report.run(case, 'AR03 历史冻结留出保真', '真实模型对冻结合成终稿的合法编辑应保留原语义，保护范围零损伤。', evidence, evaluate)


def settings_history(report):
    web = QWEN / 'web'
    trial, refresh, switches = (web / f'{name}.json' for name in ('final-trial', 'refresh-document', 'refresh-settings-switch'))
    build = '5a033dbe941abf74e2a2513ab98277cd2bffd2578765a8fa9332c654e8549e2c'
    origin = 'http://127.0.0.1:18672'

    def web_build(row, loads):
        main = [entry for entry in row['bundles'] if urlsplit(entry['url']).path == '/index.ts.bundle']
        need(len(main) >= loads, '缺浏览器实际加载主 JS')
        require(len(main) == loads and row['origin'] == origin and
                all(entry['url'].startswith(origin + '/') and entry['sha256'] == build for entry in main),
                '设置实际加载版本或来源不符')
        require(row['initialSources'] == row['finalSources'], '设置取证前后源码摘要发生变化')

    def trial_data():
        row = report.parsed(trial)
        web_build(row, 1)
        before, after, consent = row['before'], row['after'], row['preConsent']
        zero(consent, 'posts', 'writes')
        require(before == consent['stats'] and before['run'] == after['run'], '授权前网关计数变化或模型实例已切换')
        for key in ('requests', 'modelDispatched', 'modelCompleted', 'modelEdits'):
            require(after[key] - before[key] == 1, f'试运行网关 {key} 增量不为一次')
        model = unique(row['model'], lambda entry: entry['purpose'] == 'settings trial', '缺独立试运行模型请求')
        require(len(row['model']) == len(model['edits']) == 1 and model['http'] == model['gateway'] == after['recent']['status'] == 200,
                '试运行请求、单处编辑或成功状态不符')
        require(model['input'] == row['sample'] and row['beforeDoc'] == row['afterDoc'] and not row['writes'],
                '试运行入模原文、文稿读回或电脑投递不符')
        preview = apply_edits(row['sample'], model['edits'])
        for field, value in (('details', row['sample']), ('preview', preview)):
            lines = row[field].splitlines()
            require(preview != row['sample'] and lines[lines.index('最终文字预览') + 1] == value,
                    '编辑重放与采用前后试运行预览不符')
        return ('授权前模型请求 0，授权后 1 POST、1 次推理、1 处编辑且只改预览。重开编辑器文稿全文相同，电脑投递 0。',
                dict(buildSha256=build, requestDelta=1, inferenceDelta=1, finalPreview=preview, modelEdits=model['edits'],
                     gatewaySequence=after['recent']['seq'], archivedPostMs=model['postMs'],
                     storageSnapshotCompared=False, draftEqual=True, deliveryCount=0))

    report.run('history-ar01-web-trial', 'AR01 正式 Web 独立模型试运行',
               '单独授权前零请求；授权后一次成功模型请求，采用只改预览，重开编辑器的文稿和电脑投递无变化。',
               [(trial, '/model/0'), (trial, '/beforeDoc'), (trial, '/afterDoc'),
                *(web / f'final-trial-{name}.png' for name in ('consent', 'result', 'preview'))], trial_data)

    def refresh_data():
        row, readback = report.parsed(refresh), report.parsed(switches)
        web_build(row, 3)
        zero(row, 'modelPosts', 'customBPosts', 'writes')
        require(row['before'] == row['after'] and readback['origin'] == origin, '保存和刷新后文稿或页面来源不符')
        expected = (
            ('A saved', False, False), ('automatic grant cancelled', False, False), ('A authorized', True, False),
            ('save equivalent A', True, False), ('close unsaved edits', True, False),
            ('save none', False, True), ('none after reload', False, True),
            ('restore A without reauthorization', False, False), ('A explicitly reauthorized', True, False),
            ('save custom B', False, True), ('custom B after reload', False, True),
        )
        need(len(readback['rows']) >= len(expected), '缺保存、取消、授权或重开读回')
        require(len(readback['rows']) == len(expected), '设置读回步骤数量不符')
        for step, (action, checked, disabled) in zip(readback['rows'], expected):
            zero(step, 'posts', 'writes')
            require((step['action'], step['checked'], step['disabled']) == (action, str(checked).lower(), disabled),
                    f'{action} 的开关或禁用读回不符')
        return ('11 个开关状态读回通过。等价保存或退出未保存编辑保留 A 授权。保存「暂不配置」或未核验 B 后关闭，刷新仍关闭。'
                '文稿全文相同，正式模型、B 和电脑投递均为 0。',
                dict(buildSha256=build, browserLoads=3, states=readback['rows'], draftEqual=True))

    report.run('history-ar01-web-refresh', 'AR01 正式 Web 保存、刷新和开关读回',
               '保存与取消免 POST。更换部署撤回旧授权，刷新后保持关闭。',
               [(refresh, '/bundles'), (switches, '/rows'), *(web / f'refresh-{name}.png' for name in
                 ('grant-A', 'save-none', 'none-reload', 'save-B', 'B-reload'))], refresh_data)

    report.add('history-ar01-persistent-state', 'AR01 试运行持久态与实际冷启',
               '试运行前后逐项读回持久设置、授权、文稿、待查队列及配对，完全退出后再从正式入口冷启。',
               '原档可证重开编辑器的文稿全文与刷新后的开关状态。缺试运行前后独立的持久化集合、待查队列和配对对账，以及待交付构建的完全退出与冷启。',
               'pending', [report.evidence(trial, '/afterDoc'), report.evidence(switches, '/rows')])


def settings_deployment(report, folder, bundle):
    directory = QWEN / 'deployment' / folder
    source = directory / 'segments.json'

    def evaluate():
        row = report.parsed(source)
        require(row['origin'] == 'http://127.0.0.1:18672', '受控 AR01 入口不符')
        need(len(row['builds']) >= 5 and len(row['cases']) >= 13 and len(row['saves']) >= 9, '缺受控 AR01 构建、逐段或保存档案')
        require(len(row['builds']) == 5 and all(b['sha256'] == bundle for b in row['builds']), '首开与四次刷新加载的构建不符')
        require(len(row['saves']) == 9 and len(row['cases']) == 13, '保存和逐段档案数不符')
        zero(row, 'cancelPosts')
        for item in row['saves']:
            zero(item, 'posts')
        require([(item['failed'], item['checked']) for item in row['saves']] ==
                [(False, False), (False, True), (True, True)] + [(False, False)] * 6,
                '保存回滚或授权重新读回的状态不符')
        calls = {1: 'A', 2: 'A', 3: 'A', 4: 'A', 9: 'B', 11: 'A'}
        raw, edited = '请用马克当格式', '请用Markdown格式'
        claims = []
        deliveries, receipts = set(), set()
        prefix = '前A'
        suffix = 'B' + chr(10) + '后'
        for index, take in enumerate(row['cases'], 1):
            planned = calls.get(index)
            require(take['posts'] == ([planned] if planned else []), f'{take["name"]} 的模型 POST 与授权期望不符')
            payload = edited if planned and index != 11 else raw
            prefix += payload
            require(take['payload'] == payload and take['target'] == prefix + suffix and
                    take['alternate'] == '另一个输入框 🟢' and take['control'] == '对照字段 🟣' + chr(10),
                    f'{take["name"]} 的投递内容、目标全文或对照不符')
            need(bool(take['deliveryId'] and take['receiptId']), '缺原投递或回执识别符')
            require(take['deliveryId'] not in deliveries and take['receiptId'] not in receipts and take['writes'] == index and
                    (take['state'], take['applyStatus']) == ('APPLIED', 'PROVED'), '同 ID 重放、累计写入或证明状态不符')
            deliveries.add(take['deliveryId'])
            receipts.add(take['receiptId'])
            if planned:
                claims.append((take['deliveryId'], planned, raw))
        requests = [(item['identity']['segmentId'], item['id'], item['raw']) for item in row['requests']]
        require(requests == claims and len({item['identity']['attemptId'] for item in row['requests']}) == len(claims),
                '实际请求和段、尝试或授权部署对不上')
        pending = row['cases'][10]
        require(pending['name'] == 'A reply held during save B' and pending['postStartMs'] <= pending['saveClickMs'], '在途撤权事件顺序不符')
        since_save = round(duration(pending['abortMs'], pending['saveClickMs']), 3)
        since_post = round(duration(pending['abortMs'], pending['postStartMs']), 3)
        return (f'首次加载和四次刷新对应同一构建。9 次保存及取消编辑各 0 POST，6 笔受控文字 POST，'
                f'13 个原 ID 各一次 APPLIED / PROVED。保存 B 后 {since_save} ms 中止在途 A；该段只落原文，随后刷新无旧授权。',
                dict(scope='browser-fixture', browser=row['browser'], buildSha256=bundle, browserLoads=len(row['builds']),
                     saves=len(row['saves']), modelPosts=len(requests), uniqueDomWrites=len(deliveries),
                     saveToAbortMs=since_save, postToAbortMs=since_post))

    report.run(f'history-ar01-{folder}', f'AR01 正式源加载 {folder} 受控保存、刷新与撤权',
               '保存或取消免 POST，失败保存回滚。核验或切换后按授权发送请求。旧包在途撤回后只落原文。',
               [(source, '/builds'), (source, '/cases/10'), (source, '/requests'), directory / 'browser.log',
                *(directory / name for name in ('save-rolled-back.png', 'changed-with-reply-pending.png', 'segment-13-fields.png'))],
               evaluate)


def formal_gaps(report):
    base = QWEN / 'recovery'
    native = QWEN / 'native/field-readback.json'
    host = QWEN / 'web/host-readback.json'
    mac_log = EVIDENCE / 'mac4g-cross-app-focused-input-2026-12-05/acceptance.zh-CN.md'
    route = QWEN / 'linked/mac24-ar01-four/linked.json'
    history = {
        'ar01': ('有正式 Web 设置试运行及受控切换归档。需同批待交付构建的各状态和持久化证据。',
                 QWEN / 'web/final-trial.json', QWEN / 'deployment/ego-18672/segments.json'),
        'ar02-hold': ('固定 WAV 取得隔离 DOM 证明。需正式配对的原外部字段及连续录屏。', route, host),
        'ar02-accessible': ('历史点停只在隔离 DOM 成功。需实际键盘或读屏的启停、真实目标与原回执。', route, host),
        'ar03': ('浏览器保护项和模型编辑的范围见历史归档。需同批真实目标、保护映射及同笔原回执。', base / 'ego-final/browser.log'),
        'ar04': ('归档记录终帧、POST、回包、投递及证明，缺采用／确定回退的同钟事件。', base / 'timings.json'),
        'ar05-interrupt': ('Web 注入生命周期已复核。需实际 App 切后台、取消与恢复下一段。', base / 'ego-final/ar05-resumed.json'),
        'ar05-order': ('只取得夹具的队列读回。需正式目标的各段写入序、请求及回执。', base / 'ego-final/ar05-queue-expired.json'),
        'ar06-target': ('原 ID 查询与三字段为浏览器夹具，需本批实际接收器异常与恢复捕获。', base / 'ego-final/ar06-offline-reconciled.json'),
        'ar06-lf-undo': ('夹具有独立 LF 和原范围撤销记录，待正式外部目标和原回执。', base / 'ego-final/ar06-undo.json'),
        'c12-notes': ('原配对回执只锚定 OpenDesk 面板。待备忘录真实正文实写及对照字段读回。', host, native),
        'mac4g-dispatch-race': ('现有现场为面板及历史竞态诊断。需待交付 helper 的最后派发边界及真实外部目标读回。', host, mac_log),
        'mic-silence': ('历史 Web 实体麦已有改动草稿的反例。待本批构建实麦复跑、音源观察和同段草稿读回。',
                        QWEN / 'web/physical-silence-third.json'),
    }
    report.stats['platformApplicability'] = dict(applicable=list(DELIVERY_PLATFORMS), iosNativeApplicable=False,
        reason='本次交付范围为 Expo Web、Android 和 Mac4g。原生 iOS 纳入交付后另签；适用的 iOS Safari 用例仍属 Web 门禁。')
    for platform in DELIVERY_PLATFORMS:
        cases = required_cases(platform)
        try:
            cases = cases | supplemental_cases(report.root, platform)
        except OSError as error:
            report.add(f'{platform}/contract-inventory', '适用合同清单', '可读取两份正式合同的适用用例。',
                       f'合同缺失或无法读取（{error}）', 'pending', [])
        for case, (title, kind, criteria) in cases.items():
            default = ('归档无本平台待交付同批资料。需实际加载身份、适用原始截图及相应事件和读回。',)
            if platform == 'android' and (case.startswith(('settings', 'sidebar')) or case == 'computer-sheet'):
                default = ('原图来自历史 APK。候选 APK 未实装，需候选冷启状态、短长态、实际键盘或读屏的现场原件。', native)
            if kind == 'supplement' and (case.startswith(('ui/C01', 'ui/C10', 'ui/C11')) or case == 'ui/pairing'):
                default = ('历史 AR06 查询与现场面板路由见留档。需同批接收器和手机的配对、认证、原 ID 及实写核对。', host, native)
            note, *source = history.get(case, default)
            contract = ('docs/mobile-settings-overlay-acceptance.zh-CN.md'
                        if case.startswith(('settings', 'sidebar', 'computer-sheet', 'shared-overlay'))
                        else 'docs/voice-input-ui-acceptance.md')
            report.add(f'{platform}/{case}', f'{platform} {title}', criteria.replace('|', '；'), note, 'pending',
                       [report.evidence(contract), *(report.evidence(path) for path in source)])


def replay(root: Path) -> dict:
    """Read existing repository evidence without device, browser, or network actions."""
    report = Archive(root)
    for registration in BUILDS:
        matrix(report, *registration)
    for registration in WAV_BATCHES:
        wav_replay(report, *registration)
    pixel(report)
    mac_panel(report)
    silence(report)
    historical_audio_timing(report)
    refinement_budget(report)
    frozen_fidelity(report)
    settings_history(report)
    settings_deployment(report, 'ego-18672', BUILDS[1][2])
    settings_deployment(report, 'origin-18672-build', BUILDS[2][2])
    formal_gaps(report)
    return {'checks': report.checks, 'stats': report.stats}
