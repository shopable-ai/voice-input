#!/usr/bin/env python3
"""Attribute a real replay's service-side stop-to-final interval using its JSONL trace."""

import argparse
from collections import defaultdict
import json
from pathlib import Path


def records(path):
    with path.open() as stream:
        return [json.loads(line) for line in stream]


def first(events, event):
    return next((item for item in events if item['event'] == event), None)


def summarize(trace, attempts):
    service = defaultdict(list)
    started = {}
    executions = []
    for item in trace:
        if item['component'] != 'service':
            continue
        attempt = item['attemptId']
        service[attempt].append(item)
        if item['event'] == 'block_started':
            started[attempt, item['block']] = item['monoNs']
        if item['event'] == 'block_finished':
            start = started.pop((attempt, item['block']))
            executions.append((attempt, start, item['monoNs']))

    def millis(duration):
        return round(duration / 1_000_000, 3)

    for replay in attempts:
        if replay['mode'] not in ('initial', 'candidate'):
            continue
        attempt = replay['attemptId']
        events = service[attempt]
        stop = first(events, 'stop_received')
        final = first(events, 'final_sent')
        overload = first(events, 'overload')
        reclaimed = first(events, 'work_reclaimed')
        result = dict(attemptId=attempt, group=replay['group'], mode=replay['mode'],
                      tag=replay['tag'], outcome=replay['outcome'],
                      blockStarts=sum(item['event'] == 'block_started' for item in events),
                      maxSessionPending=max((item.get('sessionPending', 0) for item in events), default=0),
                      overloadReason=overload['reason'] if overload else None,
                      reclaimedBlocks=reclaimed['removed'] if reclaimed else 0,
                      runningAtReclaim=reclaimed['running'] if reclaimed else 0)
        enqueues = {item['block']: item['monoNs'] for item in events if item['event'] == 'block_enqueued'}
        waits = [item['monoNs'] - enqueues[item['block']]
                 for item in events if item['event'] == 'block_started']
        result['maxStartedBlockWaitMs'] = millis(max(waits)) if waits else None
        if stop:
            result.update(stopBytes=stop['bytes'], queuedAtStop=stop['sessionPending'], runningAtStop=stop['running'])
        if stop and final:
            lower, upper = stop['monoNs'], final['monoNs']
            own = others = 0
            for owner, start, finish in executions:
                overlap = max(0, min(upper, finish) - max(lower, start))
                if owner == attempt:
                    own += overlap
                else:
                    others += overlap
            assert 0 <= own + others <= upper - lower
            result.update(serviceStopToFinalMs=millis(upper - lower), ownWorkerMs=millis(own),
                          otherWorkerMs=millis(others), remainderMs=millis(upper - lower - own - others))
        yield result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run_dir', type=Path)
    args = parser.parse_args()
    trace = records(args.run_dir / 'trace.jsonl')
    attempts = json.loads((args.run_dir / 'attempts.json').read_text())
    print(json.dumps(list(summarize(trace, attempts)), indent=2))


if __name__ == '__main__':
    main()
