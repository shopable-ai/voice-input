#!/usr/bin/env python3
"""Compare routing the same PCM to one or two already warmed model processes."""

import argparse
import asyncio
import json
from pathlib import Path
import re
import subprocess

from replay import Trace, build_inputs, continuous, host_stats, replay, statistics


def endpoint(value):
    if not re.fullmatch(r'ws://127\.0\.0\.1:[1-9][0-9]{0,4}', value):
        raise argparse.ArgumentTypeError('use a dedicated loopback endpoint')
    if int(value.rsplit(':', 1)[1]) > 65535:
        raise argparse.ArgumentTypeError('port exceeds 65535')
    return value


def resources(pids):
    readings = {}
    for pid in pids:
        raw = subprocess.check_output(['ps', '-p', str(pid), '-o', 'rss='], text=True).strip()
        readings[str(pid)] = round(int(raw) / 1024, 3)
    readings['totalMiB'] = round(sum(readings.values()), 3)
    return {'modelRssMiB': readings, 'host': host_stats()}


async def run(args, inputs, trace):
    groups = {'two-short': ('7', '9'), 'three-short': ('7', '9', '12'),
              'continuous-mixed': ('tail', 'tail', 'long', '9')}
    windows, rows = [], []
    for repeat in range(args.repeat):
        modes = ('single', 'split') if repeat % 2 == 0 else ('split', 'single')
        for group in args.groups:
            for mode in modes:
                before = resources(args.model_pids)
                calls = [(args.endpoints[index % 2] if mode == 'split' else args.endpoints[0],
                          inputs[name], trace, name) for index, name in enumerate(groups[group])]
                if group == 'continuous-mixed':
                    results = await continuous(calls, args.interval_ms / 1000, 0.42)
                else:
                    results = await asyncio.gather(*(replay(*call, interval=args.interval_ms / 1000) for call in calls))
                rows.extend(dict(row, mode=mode, group=group, repeat=repeat + 1) for row in results)
                windows.append(dict(mode=mode, group=group, repeat=repeat + 1, before=before,
                                    after=resources(args.model_pids)))
    single = [row for row in rows if row['mode'] == 'single']
    split = [row for row in rows if row['mode'] == 'split']
    pairs = list(zip(single, split, strict=True))
    assert all((a['pcmSha256'], a['group'], a['repeat']) == (b['pcmSha256'], b['group'], b['repeat']) for a, b in pairs)
    finished = [(a, b) for a, b in pairs if a['outcome'] == b['outcome'] == 'final']
    summaries = {group: {mode: statistics([row for row in rows if row['group'] == group and row['mode'] == mode])
                         for mode in ('single', 'split')} for group in args.groups}
    return dict(summaries=summaries, attempts=rows, resourceWindows=windows, comparable=len(finished),
                matchingTextHashes=sum(a['textSha256'] == b['textSha256'] for a, b in finished),
                matchingNormalizedHashes=sum(a['normalizedTextSha256'] == b['normalizedTextSha256'] for a, b in finished))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--endpoints', nargs=2, required=True, type=endpoint)
    parser.add_argument('--model-pids', nargs=2, required=True, type=int)
    parser.add_argument('--clips', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--repeat', type=int, default=2)
    parser.add_argument('--interval-ms', type=int, default=60)
    parser.add_argument('--group', action='append', choices=('two-short', 'three-short', 'continuous-mixed'))
    args = parser.parse_args()
    if len(set(args.endpoints)) != 2 or len(set(args.model_pids)) != 2 or min(args.model_pids) < 1:
        parser.error('provide two distinct endpoints and corresponding positive process IDs')
    if args.repeat < 1 or args.interval_ms < 1:
        parser.error('provide positive repeat and pacing values')
    args.groups = args.group or ('two-short', 'three-short')
    args.out.mkdir(mode=0o700)
    inputs_dir = args.out / 'inputs'
    inputs_dir.mkdir()
    inputs = build_inputs(inputs_dir, args.clips)
    with (args.out / 'trace.jsonl').open('x', buffering=1) as log:
        result = asyncio.run(run(args, inputs, Trace(log)))
    with (args.out / 'summary.json').open('x') as output:
        json.dump(result, output, indent=2)
        output.write('\n')


if __name__ == '__main__':
    main()
