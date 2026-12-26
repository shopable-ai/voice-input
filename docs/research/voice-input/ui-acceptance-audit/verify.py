"""Objective comparisons over field, geometry, request and clock readbacks."""

import json

from readbacks import (
    assert_unchanged, budget, count, fallback_readback, fidelity_readback, grant_readback,
    interrupt_readback, invalid_readback, lf_then_undo, limit_readback, long_geometry,
    need, numeric, positive, protected_text, race_readback, receipt_for, require, route, single_application,
    sequence_readback, sheet_geometry, short_geometry, silence_readback, zero,
)


def timing(take):
    clock = take['clock']
    unit, events = clock['unit'], clock['events']
    require(unit == 'ms', '单调时钟的输入须以毫秒计')
    need(bool(clock['id']), '缺同段时钟身份')
    for name in ('stop', 'finalReady', 'decision', 'dispatch', 'apply', 'proof'):
        event = events[name]
        require(event['clockId'] == clock['id'] and event['ms'] == numeric(clock[name]), f'{name} 与原事件时钟不相符')
        require(event['segmentId'] == take['deliveries'][0]['segmentId'] and event['attemptId'] == take['attemptId'],
                f'{name} 不属于同段同尝试')
        need(bool(event.get('eventId')), f'{name} 缺原事件定位')
    require(len({events[name]['eventId'] for name in ('stop', 'finalReady', 'decision', 'dispatch', 'apply', 'proof')}) == 6,
            '多个不同动作复用了同一原事件')
    delivery = take['deliveries'][0]
    require(events['proof']['deliveryId'] == delivery['deliveryId'] and events['proof']['receiptId'] == take['receipt']['receiptId'],
            '证明时标未绑定同笔原回执')
    require(clock['decision'] <= clock['dispatch'] <= clock['apply'] <= clock['proof'], '采用、派发、实写与证明的时序不合法')
    for name in ('dispatch', 'apply'):
        require(events[name]['deliveryId'] == delivery['deliveryId'], f'{name} 时标未绑定原投递 ID')
    if take['modelRequests']:
        model = events['modelStart']
        require(model['clockId'] == clock['id'] and model['segmentId'] == delivery['segmentId'] and
                model['attemptId'] == take['attemptId'] and model['eventId'] and
                max(clock['stop'], clock['finalReady']) <= numeric(model['ms']) <= clock['decision'],
                '模型请求未在正常结束且终稿就绪后开始或缺同段时标')
    model_ms, proof_ms = budget(clock)
    if 'reportedBudgetMs' in clock:
        require(abs(numeric(clock['reportedBudgetMs']) - model_ms) <= 0.001,
                '整理预算起点须为 max(正常结束, 有效终稿就绪)')
    require(take['phase'] in {'cold', 'warm', 'fault', 'unclassified'}, '冷、热或故障分类无效')
    if take['phase'] in {'cold', 'warm'}:
        require(take['residentBefore'] is (take['phase'] == 'warm'), '冷／热与开录前驻留实测不符')
    require(take['audio'] in {'digital-wav', 'speaker-replay', 'human'}, '音源分组错误')
    return dict(audio=take['audio'], phase=take['phase'], budget_ms=model_ms, proof_ms=proof_ms,
                segment=delivery['segmentId'], attempt=take['attemptId'])


def positive_readback(take, receiver, modes, notes=False):
    edited = positive(take, receiver, notes=notes, mode=modes)
    capture, before = take['capture'], take['before']
    protected_text(take['raw'], take['expectedText'], take['protected'], take['acceptedEdits'])
    if notes:
        require(bool(take['matchedNoteId']) and capture['noteId'] == take['matchedNoteId'] == before['noteId'] == take['after']['noteId'],
                '捕获及前后独立读回未指向原笔记')
        start, end = before['selection']
        require((start == end) is (take['stopMode'] == 'hold-release'), '备忘录两轮须分别用折叠光标与真实选区')
    return edited, timing(take)


def setting_steps(id, row):
    for name, step in row.items():
        before, after = step['before'], step['after']
        zero(step, 'deliveries', 'computerWrites', 'recordingsStarted')
        require(before['draft'] == after['draft'], f'{name} 设置操作改变文稿')
        if name in {'exit-focus', 'cancel', 'escape', 'fault-entry', 'discard-cancel'}:
            require(step['returnFocus'] == step['entryFocus'] or
                    (step['entryRemoved'] is True and step['returnFocus'] == step['fallbackFocus']), f'{name} 退出未回实际入口')
        if id == 'settings-entry':
            if name in {'gear', 'speech-error'}:
                require(step['initialPage'] == 'speech' and count(step['selectedTabs']) == 1, '默认页签或选中状态错误')
            if name == 'switch-tabs':
                require(step['pageScrollAfter'] == 0 and count(step['selectedTabs']) == 1, '切页后未回页首或多选')
            if name == 'no-extra-home-controls':
                zero(step, 'extraHomeControls', 'historyEntries')
        if id == 'settings-speech':
            require(before['textGrant'] == after['textGrant'], '语音服务操作更改了文字整理授权')
            if name in {'mic-deny', 'mic-recover', 'mic-revoke'}:
                require(before['asrGrant'] == after['asrGrant'], '麦克风操作更改了 ASR 授权')
            if name == 'save-asr-address':
                require(after['asrGrant'] is None and before['microphoneGrant'] == after['microphoneGrant'], '保存地址继承旧识别授权或更改麦克风授权')
        if id == 'settings-preferences' and name == 'cold-start':
            require(before['preferences'] == after['preferences'], '冷启偏好读回不同')
        if id == 'settings-computers' and name in {'cancel', 'wrong-code', 'discover', 'delete-confirmation'}:
            require(before['pairing'] == after['pairing'], '查看、错码或取消改变了原配对')
        if id == 'shared-overlay' and name in {'discard-cancel', 'cold-start'}:
            require(all(before[key] == after[key] for key in ('audio', 'pairing', 'asrAddress', 'asrGrant')), '退出或冷启改变了原音、配对或识别配置')


def contract_comparisons(row):
    comparisons = row['comparisons']
    need(comparisons, '缺合同分支的客观读回及判断式')
    for comparison in comparisons:
        expected, actual = comparison['expected'], comparison['actual']
        need(bool(comparison['label']), '缺读回判断式的条件名称')
        require(comparison['op'] in {'equal', 'range'}, '不支持的合同判断式')
        if comparison['op'] == 'range':
            lower, upper = map(numeric, expected)
            matches = lower <= numeric(actual) <= upper
        else:
            matches = type(expected) is type(actual) and actual == expected
        require(matches, f'{comparison["label"]}：预期 {expected!r}，实测 {actual!r}')


def assess(id, kind, row, identity, platform):
    """Return measurable outcomes and timing samples for an evidence row."""
    from contract import SCENARIOS

    receiver = identity[1]
    samples = []
    outcomes = {}
    if kind in {'short', 'long', 'sheet'}:
        require(row['unit'] == ('CSS px' if platform == 'expo-web' else 'dp'), '几何坐标单位与平台合同不符')
    if kind == 'short':
        for name in SCENARIOS[id].split('|'):
            value = row[name]
            if name == 'compact' and value.get('overflow') is True:
                long_geometry(value)
                outcomes[name] = {'internal_scroll': [value['startScroll'], value['endScroll']]}
            else:
                short_geometry(value)
                outcomes[name] = {'gap': value['whiteEnd'] - value['lastEnd'], 'leftTapOpen': value['leftTapOpen']}
    elif kind == 'long':
        for name in SCENARIOS[id].split('|'):
            long_geometry(row[name])
            outcomes[name] = {'internal_scroll': [row[name]['startScroll'], row[name]['endScroll']]}
    elif kind == 'sheet':
        for name in ('default', 'compact'):
            sheet_geometry(row[name])
            long_geometry(row[name]['longList'])
            outcomes[name] = {key: row[name][key]['safeBottom'] - row[name][key]['lastEnd'] for key in ('unpaired', 'online', 'offline')}
        keyboard = row['keyboard']
        require(keyboard['real'] is True and keyboard['safeBottom'] == keyboard['keyboardTop'], '缺实际键盘或可用底边重复扣除导航区')
        require(11 <= numeric(keyboard['safeBottom']) - numeric(keyboard['lastEnd']) <= 13, '键盘开启时末项尾距不在 12±1')
    elif kind == 'grant':
        grant_readback(row)
        trial = row['trial']
        require(trial['persistedBefore'] == trial['persistedAfter'], '试运行改变了持久配置或授权')
        require(row['actions']['verify']['verified'] is True and row['actions']['verify']['enabled'] is False,
                '核验与开启自动修复状态未独立')
        require(row['actions']['reopen']['config'] == row['actions']['coldStart']['config'] and
                row['actions']['coldStart']['grant'] == row['actions']['reopen']['grant'] and
                row['actions']['coldStart']['enabled'] is True, '冷启未读回已保存配置和有效授权')
        for name, action in row['actions'].items():
            require(action['asrBefore'] == action['asrAfter'] and action['micBefore'] == action['micAfter'], f'{name} 误改 ASR 或麦克风授权')
        outcomes = {'trial_posts': trial['modelPosts'], 'trial_deliveries': trial['deliveries']}
    elif kind in {'positive', 'notes'}:
        notes = kind == 'notes'
        takes = row['takes']
        if notes:
            need(len(takes) >= 2, '需备忘录折叠光标松手与选区点停各一轮')
            needed = {'hold-release', 'tap-stop'}
        elif id == 'ar02-hold':
            needed = {'hold-release'}
        else:
            needed = {'keyboard-stop', 'screen-reader-stop'} & {take.get('stopMode') for take in takes}
            need(needed, '缺键盘或读屏实际激活')
        need(takes, '缺实际正例')
        edits = 0
        for take in takes:
            edited, sample = positive_readback(take, receiver, needed, notes=notes)
            edits += edited
            samples.append(sample)
        require(needed <= {take['stopMode'] for take in takes}, '未覆盖所需停录操作')
        identifiers = [(take['segmentId'], take['attemptId'], take['deliveries'][0]['deliveryId'], take['receipt']['receiptId']) for take in takes]
        require(all(len(set(column)) == len(takes) for column in zip(*identifiers)), '不同正例复用了原段、尝试、投递或回执 ID')
        outcomes = {'takes': len(takes), 'legal_edits': edits, 'timings': samples}
    elif kind == 'fidelity':
        fidelity_readback(row, receiver)
        outcomes = {name: take['expectedText'] for name, take in row.items()}
    elif kind == 'fallback':
        fallback_readback(row, receiver)
        for name in SCENARIOS[id].split('|'):
            take = row[name]
            require(take['phase'] == (name if name in {'cold', 'warm'} else 'fault'), f'{name} 的故障或驻留分组错误')
            if name in {'cold', 'warm'}:
                positive_readback(take, receiver, None)
            samples.append(timing(take))
        outcomes = {'timings': samples}
    elif kind == 'interrupt':
        interrupt_readback(row)
        positive_readback(row['newTake'], receiver, None)
        outcomes = {'oldWrites': row['oldWrites'], 'newCaptionCorruption': row['newCaptionCorruption']}
    elif kind == 'sequence':
        sequence_readback(row, receiver)
        outcomes = {'segments': [take['deliveries'][0]['segmentId'] for take in row['takes']], 'replayWrites': row['replayWrites']}
    elif kind == 'limit':
        limit_readback(row)
        outcomes = {'heldMs': row['heldMs'], 'writes': row['writes']}
    elif kind == 'invalid':
        invalid_readback(row)
        outcomes = {'queries': row['lost-proof']['queries']}
    elif kind == 'undo':
        lf_then_undo(row, receiver)
        for name in ('refuse-focus', 'refuse-changed-range'):
            refused = row[name]
            assert_unchanged(refused['before'], refused['after'])
            zero(refused, 'writes', 'successMessages')
        outcomes = {'result': row['afterUndo']['target'], 'selection': row['afterUndo']['selection']}
    elif kind == 'race':
        require(row['receiver'] == 'mac4g', '末次派发竞态须来自 Mac4g 实际编辑器')
        race_readback(row)
        positive_readback(row['unmodified'], receiver, None)
        outcomes = {'non-writing_race_branches': 9, 'unmodified_proved': 1}
    elif kind == 'silence':
        silence_readback(row)
        outcomes = {'attempts': len(row['takes']), 'draft_changes': 0}
    elif kind in {'visible', 'review'}:
        cases = SCENARIOS[id].split('|')
        steps = {name: row[name] for name in cases}
        setting_steps(id, steps)
        for step in steps.values():
            contract_comparisons(step)
        outcomes = {name: [x['actual'] for x in step['comparisons']] for name, step in steps.items()}
    elif kind == 'supplement':
        if id == 'ui/C11.1':
            need(all(key in row for key in ('sheet', 'healthyMenu', 'applications')), 'C11.1 缺浮层、菜单或两种正常写入的原读回')
            zero(row['sheet'], 'viewDelivery', 'inspectDelivery', 'sendDraft', 'deliveryPlaceholders')
            zero(row['healthyMenu'], 'viewDelivery')
            modes = set()
            deliveries = set()
            for take in row['applications']:
                route(take, receiver)
                deliveries.add(single_application(take)['deliveryId'])
                zero(take['extra'], 'confirm', 'send', 'hotkey', 'retarget')
                modes.add(take['stopMode'])
            require(modes == {'hold-release', 'tap-stop'} and len(deliveries) == len(row['applications']),
                    'C11.1 缺两种正常停录各自的正式写入、原回执或唯一 ID')
        if id == 'ui/C11.2':
            lost = row['original']
            wire = lost['wire']
            queries = lost['queries']
            need(queries, 'C11.2 缺原 ID 查询原日志')
            require(all(q['method'] == 'GET' and q['deliveryId'] == wire['deliveryId'] and
                        q['targetDeviceId'] == wire['targetDeviceId'] for q in queries), 'C11.2 未只读查询原电脑原 ID')
            zero(lost, 'newPosts', 'reroutes', 'wrongTargetWrites')
            require(lost['originalApplications'] == 1, '原笔实写次数应为一')
            receipt_for(lost['receipt'], wire)
            require(row['menuWhilePending'] == 1 and row['menuAfterProof'] == 0 and row['sheetViewDelivery'] == 0,
                    '待查或结案后的原 ID 入口状态不符')
        if id == 'ui/p0-review':
            scores = [numeric(row['requirementScore'])]
            for role in ('interaction', 'recording', 'delivery', 'evidence'):
                score = row['implementation'][role]
                dimensions = [numeric(score[key]) for key in ('coverage', 'behavior', 'traceability')]
                require(all(0 <= earned <= available for earned, available in zip(dimensions, (40, 40, 20))), '独立实现评分各维度越界')
                scores.append(sum(dimensions))
            require(all(95 < score <= 100 for score in scores), '需求与四角色实现评审分数各须严格高于 95/100')
        contract_comparisons(row)
        outcomes = {value['label']: value['actual'] for value in row['comparisons']}
    else:
        raise ValueError(f'未知核验类型 {kind}')
    return json.dumps(outcomes, ensure_ascii=False, sort_keys=True), samples
