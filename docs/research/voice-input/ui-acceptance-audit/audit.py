#!/usr/bin/env python3
"""Offline evidence audit for the settings and focused-input contracts."""

import argparse
import hashlib
import json
import re
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median
from zipfile import BadZipFile, ZipFile

sys.dont_write_bytecode = True

from contract import CASES, SCENARIOS, evidence_roles, required_cases, supplemental_cases
from readbacks import Contradiction, MissingEvidence, need, numeric, require
from verify import assess

ROOT = Path(__file__).resolve().parents[4]
PLATFORMS = ('expo-web', 'android', 'mac4g', 'ios')
REQUIRED = PLATFORMS[:3]
ORIGINS = {'expo-web': 'formal-web', 'android': 'android-device', 'ios': 'ios-device', 'mac4g': 'mac4g-device'}
STATUS = {'pass': '通过', 'fail': '失败', 'pending': '待验'}


def result(id, title, expected, actual, status, evidence=()):
    return dict(id=id, title=title, expected=expected, actual=actual, status=status, evidence=list(evidence))


class Evidence:
    def __init__(self, root, entries, synthetic):
        self.synthetic = synthetic
        self.root = root.resolve()
        self.entries = entries
        self.opened = {}
        self.cache = {}
        self.media = {}

    def file(self, name, media=None):
        need(isinstance(name, str) and name in self.entries, f'缺证据登记 {name}')
        entry = self.entries[name]
        path = (self.root / entry['path']).resolve()
        require(path.is_relative_to(self.root), f'证据路径越出档案目录 {name}')
        need(path.is_file(), f'缺原文件 {entry["path"]}')
        need(bool(entry.get('sha256')), f'缺原文件 SHA-256 {name}')
        if path not in self.cache:
            digest = hashlib.sha256()
            with path.open('rb') as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                    digest.update(chunk)
            self.cache[path] = digest.hexdigest()
        digest = self.cache[path]
        self.opened[name] = dict(path=entry['path'], sha256=digest)
        require(digest == entry['sha256'], f'原文件 SHA-256 不一致 {name}')
        need(path.stat().st_size > 0, f'空证据文件 {name}')
        if media:
            self.check_media(path, media)
        return path, digest

    def check_media(self, path, media):
        if (path, media) in self.media:
            return
        with path.open('rb') as stream:
            head = stream.read(32)
            if media == 'image':
                png = head.startswith(bytes.fromhex('89504e470d0a1a0a')) and head[12:16] == b'IHDR' and all(
                    int.from_bytes(head[i:i + 4], 'big') > 0 for i in (16, 20))
                jpeg = head.startswith(bytes.fromhex('ffd8ff'))
                require(png or jpeg, f'截图格式无效 {path.name}')
                stream.seek(-12 if png else -2, 2)
                tail = stream.read()
                require(tail[4:8] == b'IEND' if png else tail == bytes.fromhex('ffd9'), f'截图文件不完整 {path.name}')
            if media == 'recording':
                require(head[4:8] == b'ftyp' or head.startswith(bytes.fromhex('1a45dfa3')),
                        f'缺 MP4/MOV/WebM 原录屏 {path.name}')
        self.media[path, media] = True

    def data(self, name):
        path, _ = self.file(name)
        return json.loads(path.read_text(encoding='utf-8'))

    def readbacks(self, value, field=None):
        if isinstance(value, dict) and '$read' in value:
            require(field in SNAPSHOT_FIELDS | RECEIPT_FIELDS | JSON_READS, '只允许通过指针读取字段、原回执或原始时标')
            name = value['$read']
            self.extracted_fields[field].add(name)
            source = self.data(name)
            selector = value.get('pointer', '')
            if selector:
                require(selector.startswith('/'), 'JSON Pointer 须从 / 开始')
                for part in selector[1:].split('/'):
                    key = part.replace('~1', '/').replace('~0', '~')
                    if isinstance(source, list):
                        require(key.isascii() and key.isdecimal(), 'JSON Pointer 列表索引无效')
                        source = source[int(key)]
                    else:
                        source = source[key]
            if field in SNAPSHOT_FIELDS | RECEIPT_FIELDS:
                require(isinstance(source, dict), f'{field} 须指向原字段或回执对象')
            return source
        if isinstance(value, dict):
            for key, item in value.items():
                need(key not in RECEIPT_FIELDS or item is None or isinstance(item, dict) and '$read' in item,
                     f'{key} 缺单独归档的接收端原回执')
                if not self.synthetic and field == 'clock' and key == 'events':
                    need(isinstance(item, dict) and '$read' in item, '计时须指向独立的同段原事件日志')
                if key in SNAPSHOT_FIELDS and isinstance(item, dict) and 'target' in item:
                    raise MissingEvidence(f'{key} 缺独立全文和选区读回原件')
            return {key: self.readbacks(item, key) for key, item in value.items()}
        if isinstance(value, list):
            return [self.readbacks(item) for item in value]
        return value


JSON_READS = {'events', 'actual', 'takes'}
RECEIPT_FIELDS = {'receipt', 'voiceReceipt', 'lfReceipt', 'undoReceipt'}
SNAPSHOT_FIELDS = {'before', 'after', 'afterVoice', 'afterLf', 'afterUndo', 'afterFault'}


def build_identity(evidence, run, platform, synthetic):
    need(isinstance(run, dict) and bool(run), '缺待交付构建和实际加载记录')
    expected = 'synthetic' if synthetic else ORIGINS[platform]
    require(run['origin'] == expected, '现场来源与平台范围不符（夹具、原型或替代设备不能申报正式现场）')
    need(all(run.get(key) for key in ('sessionId', 'device', 'platformVersion', 'buildVersion')), '缺会话、设备、系统或版本登记')
    _, release = evidence.file(run['candidate'])
    loaded_path, actual = evidence.file(run['loaded'])
    _, receiver = evidence.file(run['receiverCandidate'])
    _, running_receiver = evidence.file(run['receiverLoaded'])
    require(receiver == running_receiver, '运行中的接收器与待交付构建 SHA-256 不同')
    require(release == actual, '实际加载与待交付构建 SHA-256 不同')
    identity = evidence.data(run['identity'])
    keys = ('origin', 'sessionId', 'device', 'platformVersion', 'buildVersion')
    require(all(run[key] == identity[key] for key in keys) and (actual, receiver) ==
            (identity['loadedSha256'], identity['receiverSha256']), '运行身份、加载摘要与证据登记不一致')
    if not synthetic:
        need(identity.get('loadSource') and identity.get('receiverProcess'), '缺设备加载来源或运行接收器进程')
        require(len({evidence.file(identity[name])[0] for name in ('loadSource', 'receiverProcess')} |
                    {evidence.file(run['identity'])[0]}) == 3, '加载探针、接收器进程与清单登记须为独立原记录')
        load = evidence.data(identity['loadSource'])
        process = evidence.data(identity['receiverProcess'])
        probes = {'android': 'android-installed-runtime', 'expo-web': 'web-bundle-response',
                  'ios': 'ios-installed-runtime', 'mac4g': 'macos-running-editor'}
        require(load['kind'] == probes[platform] and load['loadedSha256'] == actual and
                all(load[key] == identity[key] for key in keys), '实际加载探针的平台、会话、版本或摘要不匹配')
        require(process['kind'] == 'receiver-process' and process['running'] is True and
                process['sessionId'] == identity['sessionId'] and process['binarySha256'] == receiver,
                '接收器实际运行进程探针不符')
        need(process.get('pid') and process.get('executablePath') and process.get('version'), '运行探针缺 PID、路径或版本')
        if platform == 'android':
            need(type(identity.get('userId')) is int and
                 all(identity.get(name) for name in ('package', 'signingSha256', 'embeddedBundleSha256')),
                 '缺实装包名、用户、签名或内嵌构建摘要')
            fields = ('package', 'userId', 'signingSha256', 'embeddedBundleSha256')
            require(all(load[key] == identity[key] for key in fields) and
                    re.fullmatch(r'com[.]shopable[.]voiceinput[.]mobile(?:[.][a-zA-Z0-9_]+)*', load['package']) and
                    re.fullmatch(r'[0-9a-f]{64}', load['signingSha256']) and load['foregroundPackage'] == load['package'],
                    '运行探针的包名、前台、用户或签名与登记不符')
            need(load.get('installedApkPath') and load.get('launcher'), '实际加载探针缺实装 APK 和冷启来源')
            try:
                with ZipFile(loaded_path) as apk:
                    bundle = apk.read('assets/index.android.bundle')
                    require('AndroidManifest.xml' in apk.namelist(), '实装档案缺 AndroidManifest.xml')
            except BadZipFile as error:
                raise Contradiction('实装字节不是 APK') from error
            require(hashlib.sha256(bundle).hexdigest() == identity['embeddedBundleSha256'], '实装 APK 内嵌构建摘要不符')
    return actual, receiver


def scenario_sources(evidence, trace, cases, roles, identity, run, synthetic):
    scenarios = trace['scenarios']
    require(set(scenarios).issubset(cases), '包含未知子场景')
    locations = set()
    for name in cases:
        step = scenarios[name]
        require(step['sessionId'] == run['sessionId'] and step['appSha256'] == identity[0] and
                step['receiverSha256'] == identity[1], f'{name} 的实际加载或会话不匹配')
        require(step['origin'] == run['origin'], f'{name} 的现场来源不符')
        need(bool(step.get('locator')), f'{name} 缺同段日志的段 ID、事件号或录屏区间')
        require(step['locator'] not in locations, f'{name} 复用了其他子场景的原定位')
        locations.add(step['locator'])
        for role in roles:
            media = 'recording' if role == 'recording' else 'image' if role.endswith(('_before', '_after')) else None
            evidence.file(step['sources'][role], media)
        raw = evidence.data(step['sources']['trace'])
        evidence.opened[step['sources']['trace']]['locator'] = step['locator']
        require(all(raw[key] == step[key] for key in ('sessionId', 'origin', 'appSha256', 'receiverSha256', 'locator')) and
                raw['case'] == trace['case'] and raw['scenario'] == name, f'{name} 原日志与档案的来源、构建或定位不对应')
        need(bool(raw.get('events')), f'{name} 缺场景事件或原读回定位')
        report = evidence.data(step['review'])
        require(report['scenario'] == name and report['locator'] == step['locator'] and
                report['sessionId'] == run['sessionId'], f'{name} 的人工审阅未绑定原片及会话')
        need(report.get('reviewer') and report.get('reviewedAt') and report.get('observed'), f'{name} 缺人工审阅人、日期或实际观察')
        require(report['status'] in STATUS, f'{name} 人工结论无效')
        require(report['status'] != 'fail', f'{name} 人工观察偏离通过线：{report["observed"]}')
        need(report['status'] == 'pass', f'{name} 人工尚未核对：{report["observed"]}')
        # Synthetic media only exercise the checks and can never enter release verification.
        if not synthetic:
            image_roles = [key for key in roles if key.endswith(('_before', '_after'))]
            need(set(step['sources'][key] for key in image_roles).issubset(report['opened']), f'{name} 缺打开原图的记录')
            if 'recording' in roles:
                recording = step['sources']['recording']
                need(report.get('clip') and recording in report['opened'], f'{name} 缺录屏或实际朗读片段审阅')
                duration, audio = recording_info(evidence, recording)
                start, end = map(numeric, report['clip'])
                require(0 <= start < end <= duration, f'{name} 审阅区间越出可读录屏时长')
                if trace['case'] == 'settings-reading-order':
                    require(audio, f'{name} 读屏录屏没有可核对的音轨')



def recording_info(evidence, name):
    path, _ = evidence.file(name, 'recording')
    key = path, 'streams'
    if key not in evidence.media:
        try:
            proc = subprocess.run(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_format',
                                   '-show_streams', '-of', 'json', str(path)], capture_output=True, text=True, timeout=15)
        except (FileNotFoundError, subprocess.TimeoutExpired) as error:
            raise MissingEvidence('无法运行离线 ffprobe 核对原始录屏') from error
        require(proc.returncode == 0, f'录屏无法打开 {path.name}')
        data = json.loads(proc.stdout)
        streams = {item['codec_type'] for item in data['streams']}
        require('video' in streams, f'录屏没有视频流 {path.name}')
        evidence.media[key] = numeric(float(data['format']['duration'])), 'audio' in streams
    return evidence.media[key]


def bind_silence(trace):
    source = trace['scenarios']['silence']['sources']['trace']
    reference = trace['data']['takes']
    need(isinstance(reference, dict) and reference.get('$read') == source and reference.get('pointer') == '/takes',
         '静默正文前后值须直接读取静默场景的原日志 /takes')
    return source


def run_case(evidence, id, spec, run, identity, synthetic, platform):
    title, kind, expected = spec
    try:
        entry = run['cases'][id]
        trace = evidence.data(entry['trace'])
        require(trace['case'] == id and trace['sessionId'] == run['sessionId'], '档案用例或会话不匹配')
        evidence.extracted_fields = defaultdict(set)
        if kind == 'silence':
            bind_silence(trace)
        elif isinstance(trace['data'].get('takes'), dict) and '$read' in trace['data']['takes']:
            raise Contradiction('逐段写入信息不得绕开独立字段和回执读回')
        data = evidence.readbacks(trace['data'])

        def source_paths(fields):
            return {evidence.file(name)[0] for key in fields for name in evidence.extracted_fields[key]}

        readback_files = source_paths(SNAPSHOT_FIELDS)
        receipt_files = source_paths(RECEIPT_FIELDS)
        require(not {evidence.cache[path] for path in readback_files} & {evidence.cache[path] for path in receipt_files}, '字段读回和原回执引用了相同内容的副本')
        require(not (readback_files & receipt_files or evidence.file(entry['trace'])[0] in readback_files | receipt_files),
                '原回执、字段读回和用例日志须保留独立归档')
        if not synthetic:
            clock_files = source_paths({'events'})
            require(not clock_files & (readback_files | receipt_files | {evidence.file(entry['trace'])[0]}),
                    '计时须指向独立的同段原事件日志')
        observations, timings = assess(id, kind, data, identity, platform)
        scenarios = tuple(SCENARIOS[id].split('|')) if id in SCENARIOS else ('contract',)
        if not synthetic and kind == 'supplement':
            need(evidence.extracted_fields['actual'], '合同补充项缺指向原始读回的数值或文字')
        scenario_sources(evidence, trace, scenarios, evidence_roles(kind), identity, run, synthetic)
        check = result(id, title, expected, observations, 'pass', evidence.opened.values())
        return check, timings, json.loads(observations)
    except Contradiction as error:
        return result(id, title, expected, str(error), 'fail', evidence.opened.values()), [], {}
    except (MissingEvidence, KeyError, OSError, ValueError, TypeError, AttributeError, IndexError) as error:
        return result(id, title, expected, f'缺项或无法独立复核：{error}', 'pending', evidence.opened.values()), [], {}


def stats_for(samples):
    def describe(numbers):
        if not numbers:
            return {'n': 0}
        numbers = sorted(numbers)
        stats = dict(n=len(numbers), min_ms=numbers[0], median_ms=median(numbers), max_ms=numbers[-1])
        if len(numbers) >= 20:
            stats['p95_ms'] = numbers[(95 * len(numbers) + 99) // 100 - 1]
        return stats

    out = []
    for audio in ('digital-wav', 'speaker-replay', 'human'):
        for phase in ('cold', 'warm', 'fault', 'unclassified'):
            group = [row for row in samples if (row['audio'], row['phase']) == (audio, phase)]
            out.append(dict(audio=audio, phase=phase, attempts=len(group), unproved=sum('proof_ms' not in x for x in group),
                            budget=describe([x['budget_ms'] for x in group if 'budget_ms' in x]),
                            stop_to_proof=describe([x['proof_ms'] for x in group if 'proof_ms' in x])))
    return out


def verify(path, synthetic_case=None):
    source = json.loads(path.read_text(encoding='utf-8'))
    synthetic = synthetic_case is not None
    require(source['schema'] == 1, '不支持的清单版本')
    require(source['scope'] == ('synthetic' if synthetic else 'delivery'), '档案范围与复算入口不符')
    required_platforms = set(REQUIRED)
    if source.get('iosInDelivery') is True:
        required_platforms.add('ios')
    require(set(source['runs']) <= (set(PLATFORMS) if synthetic else required_platforms), '有未登记的交付平台')
    platforms = source['runs'] if synthetic else [p for p in PLATFORMS if p in required_platforms]
    checks, stats = [], {}
    for platform in platforms:
        run = source['runs'].get(platform)
        specs = required_cases(platform) | supplemental_cases(ROOT, platform)
        if synthetic:
            specs = {synthetic_case: (CASES | specs)[synthetic_case]}
        stages, samples = [], []
        evidence = Evidence(path.parent, source['artifacts'], synthetic)
        try:
            identity = build_identity(evidence, run, platform, synthetic)
        except (MissingEvidence, KeyError, OSError, ValueError, TypeError, AttributeError) as error:
            grade = 'fail' if isinstance(error, Contradiction) else 'pending'
            stages.append(result('build', '实际加载构建', '实际运行字节及会话匹配候选', str(error), grade, evidence.opened.values()))
            stages.extend(result(id, spec[0], spec[2], '构建或现场身份未核实', 'pending') for id, spec in specs.items())
        else:
            stages.append(result('build', '实际加载构建', '实际运行字节及会话匹配候选', ' / '.join(identity), 'pass', evidence.opened.values()))
            unknown = set(run['cases']) - set(specs)
            require(not unknown, f'{platform} 有未知或不适用的用例 {sorted(unknown)}')
            ar02 = []
            for id, spec in specs.items():
                evidence.opened.clear()
                check, timings, observations = run_case(evidence, id, spec, run, identity, synthetic, platform)
                stages.append(check)
                samples.extend(timings)
                if id in {'ar02-hold', 'ar02-accessible'} and check['status'] == 'pass':
                    ar02.append(observations['legal_edits'])
            if not synthetic and len(ar02) == 2:
                stages.append(result('ar02-legally-edited', 'AR02 合法改字', '同批至少一笔合法实改',
                                     f'同批合法实改 {sum(ar02)} 笔', 'pass' if sum(ar02) else 'fail'))
        unique = {}
        for row in samples:
            key = row['segment'], row['attempt']
            if key in unique and unique[key] != row:
                stages.append(result('timing-identity', '同段统计对账', '同段同尝试复用时标完全一致',
                                     f'{key[0]} / {key[1]} 的时标或音源分组互相矛盾', 'fail'))
            unique[key] = row
        stats[platform] = stats_for(unique.values())
        checks.extend(dict(platform=platform, **check) for check in stages)
    require(bool(checks), '无可审核平台')
    if synthetic and all(row['id'] != synthetic_case for row in checks):
        raise MissingEvidence('无可审核合成用例')
    return dict(scope='synthetic' if synthetic else 'delivery', checks=checks, stats=stats)


def print_report(report):
    print(f'范围 {report["scope"]}')
    for check in report['checks']:
        print(f'[{STATUS[check["status"]]}] {check.get("platform", "")} {check["id"]} {check["title"]}')
        print(f'  预期 {check["expected"]}\n  实测 {check["actual"]}')
        for source in check['evidence']:
            if isinstance(source, dict):
                locator = f'  原定位 {source["locator"]}' if 'locator' in source else ''
                print(f'  原证据 {source["path"]}  SHA-256 {source.get("sha256") or "待验"}{locator}')
            else:
                print(f'  原证据 {source}')
    print('统计', json.dumps(report.get('stats', {}), ensure_ascii=False, sort_keys=True))
    print('分项', ' / '.join(f'{STATUS[key]} {report["counts"].get(key, 0)}' for key in STATUS))
    print(f'退出码 {report["exit_code"]}')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--json', action='store_true', help='输出可机读 JSON')
    modes = parser.add_subparsers(dest='mode', required=True)
    modes.add_parser('archive', help='复算 2026-12-05 原归档及待交付缺口')
    modes.add_parser('inventory', help='列当前合同的逐平台适用用例')
    modes.add_parser('verify', help='签核待交付档案').add_argument('manifest', type=Path)
    test = modes.add_parser('selftest', help='隔离复算单个合成用例')
    test.add_argument('manifest', type=Path)
    test.add_argument('case', choices=(*CASES, 'ui/C11.1'))
    args = parser.parse_args(argv)
    try:
        if args.mode == 'inventory':
            print(json.dumps({p: required_cases(p) | supplemental_cases(ROOT, p) for p in PLATFORMS}, ensure_ascii=False, indent=2))
            return 0
        if args.mode == 'archive':
            from archive import replay
            report = replay(ROOT)
            report['scope'] = 'archive'
        else:
            report = verify(args.manifest, args.case if args.mode == 'selftest' else None)
    except (KeyError, OSError, ValueError, TypeError, AttributeError) as error:
        print(f'档案或参数错误：{error}', file=sys.stderr)
        return 3
    counts = Counter(row['status'] for row in report['checks'])
    code = 1 if counts['fail'] else 2 if counts['pending'] or not counts['pass'] else 0
    report.update(counts=dict(counts), exit_code=code)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print_report(report)
    return code


if __name__ == '__main__':
    sys.exit(main())
