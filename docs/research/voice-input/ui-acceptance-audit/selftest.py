#!/usr/bin/env python3
"""Generate clearly synthetic evidence in a temporary directory and run the CLI."""

import argparse
import base64
import json
import subprocess
import sys
import tempfile
from hashlib import sha256
from pathlib import Path

sys.dont_write_bytecode = True

from contract import CASES, SCENARIOS, evidence_roles, supplemental_cases
from readbacks import parts, utf16_length

HERE = Path(__file__).resolve().parent
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aE3sAAAAASUVORK5CYII=')
EXPECTED = {
    'pass': (0, 'c12-notes', 'pass', 'legal_edits'),
    'missing-image': (2, 'c12-notes', 'pending', '缺原文件'),
    'missing-receipt': (2, 'c12-notes', 'pending', '缺原文件'),
    'wrong-build': (1, 'build', 'fail', '实际加载与待交付构建'),
    'fixture-as-device': (1, 'build', 'fail', '现场来源与平台范围不符'),
    'panel-as-notes': (1, 'c12-notes', 'fail', '备忘录正文'),
    'route-label-only': (1, 'c12-notes', 'fail', '独立字段读回的应用、窗口、角色或来源'),
    'wrong-time-start': (1, 'c12-notes', 'fail', '起点须为 max'),
    'budget-exceeded': (1, 'c12-notes', 'fail', '超出 2400 ms'),
    'mixed-clock': (1, 'c12-notes', 'fail', '原事件时钟'),
    'duplicate-write': (1, 'c12-notes', 'fail', '投递或实际应用次数'),
    'silent-draft-change': (1, 'mic-silence', 'fail', '正文发生变化'),
    'silent-source-conflict': (2, 'mic-silence', 'pending', '须直接读取静默场景的原日志'),
    'c11-tautology': (2, 'ui/C11.1', 'pending', '原读回'),
}


def digest(data):
    return sha256(data).hexdigest()


def encode(data):
    return json.dumps(data, ensure_ascii=False, indent=2).encode()


def make(root, variant):
    artifacts = {}

    def add(name, data, extension='json'):
        raw = data if isinstance(data, bytes) else encode(data)
        path = f'SYNTHETIC-{name}.{extension}'
        (root / path).write_bytes(raw)
        artifacts[name] = dict(path=path, sha256=digest(raw))
        return name

    def artifact_ref(name, item):
        return {'$read': add(name, item)}

    app = b'synthetic app build v1'
    receiver = b'synthetic receiver build v1'
    add('candidate', app, 'bin')
    add('loaded', b'synthetic app build v2' if variant == 'wrong-build' else app, 'bin')
    add('receiver', receiver, 'bin')
    app_sha, receiver_sha = digest(app), digest(receiver)
    id = 'c12-notes' if EXPECTED[variant][1] == 'build' else EXPECTED[variant][1]
    platform = 'android' if variant == 'fixture-as-device' or id != 'c12-notes' else 'mac4g'
    run = dict(origin='web-fixture' if variant == 'fixture-as-device' else 'synthetic', sessionId='SYNTHETIC-session',
               device='synthetic device', platformVersion='sample OS', buildVersion='synthetic v1')
    identity = dict(**run, loadedSha256=artifacts['loaded']['sha256'], receiverSha256=receiver_sha)
    run.update(candidate='candidate', loaded='loaded', receiverCandidate='receiver', receiverLoaded='receiver', identity=add('identity', identity))
    scenarios = {}
    specs = CASES | supplemental_cases(HERE.parents[3], platform)
    roles = evidence_roles(specs[id][1])
    for scenario in SCENARIOS.get(id, 'contract').split('|'):
        locator = f'SYNTHETIC {scenario} events 1–9'
        sources = {}
        for role in roles:
            if role.endswith(('_before', '_after')):
                sources[role] = add(f'{scenario}-{role}', PNG, 'png')
            elif role == 'recording':
                sources[role] = add(f'{scenario}-{role}', bytes.fromhex('00000018667479706d703432000000006d70343269736f6d'), 'mp4')
            else:
                sources[role] = add(f'{scenario}-{role}', dict(case=id, scenario=scenario, locator=locator,
                                    sessionId=run['sessionId'], origin=run['origin'], appSha256=app_sha,
                                    receiverSha256=receiver_sha, events=['synthetic events 1–9']))
        review = add(f'{scenario}-review', dict(scenario=scenario, locator=locator, sessionId=run['sessionId'],
                     reviewer='Synthetic reviewer', reviewedAt='2026-12-06', status='pass', observed='合成观察占位'))
        scenarios[scenario] = dict(locator=locator, sessionId=run['sessionId'], origin=run['origin'], appSha256=app_sha,
                                   receiverSha256=receiver_sha, sources=sources, review=review)

    def take(i, mode, selection):
        raw = '🟢请用马克当，保留 9'
        payload = '🟢请用 Markdown，保留 9'
        start, end = selection
        before = dict(fieldId='body', alternateFieldId='other', controlFieldId='control', noteId='note-qa',
                      target='前🟣旧B\n后', alternate='备用', control='对照\n', selection=selection,
                      targetApp='com.apple.Notes', windowId='window-qa', targetRole='body',
                      targetSource='opendesk-panel' if variant == 'route-label-only' else 'external-field')
        left, _, right = parts(before['target'], start, end)
        cursor = start + utf16_length(payload)
        after = dict(before, target=left + payload + right, selection=[cursor, cursor])
        wire = dict(kind='segment', segmentId=f's{i}', deliveryId=f'd{i}', invocationId=f'inv{i}',
                    targetDeviceId='qa-mac', pairingEpoch='pair-1', payload=payload, payloadHash=digest(payload.encode()))
        receipt = dict(wire, state='APPLIED', applyStatus='PROVED', receiptId=f'receipt-{i}')
        write = dict(fieldId='body', deliveryId=wire['deliveryId'], start=start, end=end, value=payload)
        # First sample exercises final-before-stop; the second exercises final-after-stop.
        clock = dict(id='synthetic-monotonic', unit='ms', captured=10, micOpened=20, stop=100,
                     finalReady=90 if i == 1 else 500, decision=1600, dispatch=1620, apply=1640, proof=1650)
        if i == 1 and variant == 'budget-exceeded':
            clock.update(decision=2550, dispatch=2560, apply=2580, proof=2600)
        if i == 1 and variant == 'wrong-time-start':
            clock['reportedBudgetMs'] = clock['decision'] - clock['finalReady']
        clock['events'] = {name: dict(clockId=clock['id'], ms=clock[name], segmentId=wire['segmentId'],
                                     attemptId=f'a{i}', eventId=f'event-{i}-{name}')
                           for name in ('stop', 'finalReady', 'decision', 'dispatch', 'apply', 'proof')}
        clock['events']['modelStart'] = dict(clock['events']['decision'], ms=600, eventId=f'event-{i}-model')
        for name in ('dispatch', 'apply'):
            clock['events'][name]['deliveryId'] = wire['deliveryId']
        clock['events']['proof'].update(deliveryId=wire['deliveryId'], receiptId=receipt['receiptId'])
        if i == 1 and variant == 'mixed-clock':
            clock['events']['decision']['clockId'] = 'other-process-clock'
        capture = dict(fieldId='body', app='com.apple.Notes', windowId='window-qa', noteId='note-qa', selection=selection,
                       targetHash=digest(before['target'].encode()), authenticated=True, eligibleThroughWrite=True,
                       **{key: wire[key] for key in ('targetDeviceId', 'pairingEpoch', 'invocationId')})
        return dict(
            segmentId=wire['segmentId'], attemptId=f'a{i}', targetApp='com.apple.Notes', windowId='window-qa',
            targetRole='panel' if variant == 'panel-as-notes' else 'body', matchedNoteId='note-qa',
            targetSource='opendesk-panel' if variant == 'panel-as-notes' else 'external-field', receiverSha256=receiver_sha,
            audio='human', asr='funasr', model='mac96-qwen', stopMode=mode, phase='unclassified', capture=capture, clock=clock,
            raw=raw, savedAsr=raw, expectedText=payload, expectedPayload=payload, formatIntent='plain',
            protected=[dict(kind='number', raw=[utf16_length(raw[:-1]), utf16_length(raw)],
                            result=[utf16_length(payload[:-1]), utf16_length(payload)])],
            acceptedEdits=[dict(start=4, end=7, **{'from': '马克当', 'to': ' Markdown'})],
            before=artifact_ref(f'field-before-{i}', before), after=artifact_ref(f'field-after-{i}', after),
            receipt=artifact_ref(f'receipt-{i}', receipt), deliveries=[wire],
            writes=[write, write] if i == 1 and variant == 'duplicate-write' else [write],
            modelRequests=[dict(segmentId=wire['segmentId'], attemptId=f'a{i}', raw=raw, context='', userHint='', externalContext=[])],
            inferences=1, editValidated=True, candidateCount=1,
            panelBefore='面板', panelAfter='面板', phoneBefore='手机', phoneAfter='手机',
            appSubmits=0, commandExecs=0, successMessages=1,
            extra=dict.fromkeys(('confirm', 'authorize', 'review', 'send', 'hotkey', 'retarget'), 0),
            during=dict(modelPosts=0, deliveries=0, writes=0),
        )

    data = {'takes': [take(1, 'hold-release', [3, 3]), take(2, 'tap-stop', [3, 4])]} if id == 'c12-notes' else {
        'takes': [dict(microphone='physical', micReleased=True, draftBefore='测试稿', draftAfter='测试稿嗯',
                       modelPosts=0, deliveries=0, writes=0)],
    }
    if id == 'mic-silence':
        source = scenarios['silence']['sources']['trace']
        raw = json.loads((root / artifacts[source]['path']).read_bytes())
        raw['takes'] = data['takes']
        add(source, raw)
        if variant == 'silent-source-conflict':
            data['takes'][0]['draftAfter'] = data['takes'][0]['draftBefore']
        else:
            data['takes'] = {'$read': source, 'pointer': '/takes'}
    if variant == 'c11-tautology':
        data = {'comparisons': [dict(label='irrelevant', op='equal', expected=0,
                                     actual={'$read': add('unrelated', {'number': 0}), 'pointer': '/number'})]}
    run['cases'] = {id: dict(trace=add('case', dict(case=id, sessionId=run['sessionId'], data=data, scenarios=scenarios)))}
    if variant == 'missing-image':
        (root / artifacts['folded-caret-hold-phone_after']['path']).unlink()
    if variant == 'missing-receipt':
        (root / artifacts['receipt-1']['path']).unlink()
    manifest = root / 'SYNTHETIC-manifest.json'
    manifest.write_bytes(encode(dict(schema=1, scope='delivery' if variant == 'fixture-as-device' else 'synthetic',
                                     runs={platform: run}, artifacts=artifacts)))
    return manifest


def run(variant):
    code, id, status, message = EXPECTED[variant]
    case = 'c12-notes' if id == 'build' else id
    with tempfile.TemporaryDirectory(prefix='voice-ui-audit-') as base:
        manifest = make(Path(base), variant)
        command = [sys.executable, str(HERE / 'audit.py'), '--json', 'selftest', str(manifest), case]
        if variant == 'fixture-as-device':
            command[3:] = ['verify', str(manifest)]
        proc = subprocess.run(command, capture_output=True, text=True, check=False)
        if not proc.stdout:
            raise RuntimeError(proc.stderr)
        report = json.loads(proc.stdout)
        row = next(check for check in report['checks'] if check['id'] == id and
                   (variant != 'fixture-as-device' or check['platform'] == 'android'))
        # Exercise the entry point independently of the fixture generator's variant expectations.
        if proc.returncode != code or row['status'] != status or message not in row['actual']:
            raise RuntimeError(f'{variant}: actual exit {proc.returncode}, {row}')
        if variant == 'pass':
            command[3:6] = ['verify', str(manifest)]
            strict = subprocess.run(command, capture_output=True, text=True, check=False)
            if strict.returncode != 3 or '档案范围' not in strict.stderr:
                raise RuntimeError('交付入口接受了合成档案')
        print(f'{variant}  exit={proc.returncode}  {row["status"]}  {row["actual"]}', flush=True)
        return proc.returncode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('variant', choices=('all', *EXPECTED), default='all', nargs='?')
    args = parser.parse_args()
    if args.variant == 'all':
        for variant in EXPECTED:
            run(variant)
        return 0
    return run(args.variant)


if __name__ == '__main__':
    sys.exit(main())
