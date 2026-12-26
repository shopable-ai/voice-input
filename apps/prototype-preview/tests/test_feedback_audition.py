"""Standalone prototype UI, Web Audio signal and blocked playback. No physical-output claims."""

import base64
from hashlib import sha256
from io import BytesIO
import math
import os
from pathlib import Path
import re
import struct
import wave

from playwright.sync_api import expect, sync_playwright
from preview_fixture import seed_recording_preview


HTML = Path(__file__).resolve().parents[1] / 'voice-input.html'
URL = HTML.as_uri()
MASTERS = HTML.parents[1] / 'voice-input-mobile' / 'assets' / 'sounds'
CUES = {
    'near': 'gesture-near.wav', 'far': 'gesture-far.wav', 'return': 'gesture-return.wav',
    'cancelCandidate': 'gesture-cancel.wav', 'start': 'voice-start.wav', 'stop': 'voice-stop.wav',
    'commit': 'voice-success.mp3', 'send': 'voice-computer.wav', 'error': 'voice-failure.mp3',
    'pending': 'voice-pending.wav', 'cancelled': 'voice-cancel.wav',
}
DIGESTS = {kind: sha256((MASTERS / filename).read_bytes()).hexdigest() for kind, filename in CUES.items()}
BOUNDARY_NOTES = {'near': (660,), 'far': (660, 880), 'return': (440,), 'cancelCandidate': (320, 240)}
TRACE_AUDIO = """
const trace = window.audioTrace = {plays: [], vibrations: [], vibrationTimes: [], peak: 0, mic: 0};
Object.defineProperty(navigator, 'vibrate', {value: pattern => {
    trace.vibrations.push(pattern);
    trace.vibrationTimes.push({pattern, at: performance.now()});
    return true;
}});
if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => {
    trace.mic++;
    throw Error('The prototype must not request a microphone');
};
window.addEventListener('pointerdown', event => trace.pointerId = event.pointerId);
window.addEventListener('pointermove', () => trace.movedAt = performance.now());
const digests = new WeakMap();
const nativeDecode = AudioContext.prototype.decodeAudioData;
AudioContext.prototype.decodeAudioData = async function (bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const buffer = await nativeDecode.call(this, bytes);
    digests.set(buffer, Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join(''));
    return buffer;
};
const nativeSource = AudioContext.prototype.createBufferSource;
AudioContext.prototype.createBufferSource = function () {
    const source = nativeSource.call(this);
    if (!trace.analyser) {
        trace.analyser = this.createAnalyser();
        trace.analyser.fftSize = 256;
        const samples = new Float32Array(trace.analyser.fftSize);
        setInterval(() => {
            trace.analyser.getFloatTimeDomainData(samples);
            for (const sample of samples) trace.peak = Math.max(trace.peak, Math.abs(sample));
        }, 4);
    }
    const connect = source.connect.bind(source);
    source.connect = destination => {
        connect(trace.analyser);
        return connect(destination);
    };
    const start = source.start.bind(source), stop = source.stop.bind(source);
    const played = {};
    source.addEventListener('ended', () => {
        played.ended = true;
        played.endedAt = performance.now();
    }, {once: true});
    source.start = () => {
        Object.assign(played, {
            digest: digests.get(source.buffer), time: this.currentTime, duration: source.buffer.duration,
            held: __voiceDemo.state.active, startedAt: performance.now(),
        });
        trace.plays.push(played);
        start();
    };
    source.stop = () => { played.stopped = true; stop(); };
    return source;
};
"""
BLOCK_AUDIO = """
window.blockedAudio = {state: 'suspended', requests: [], plays: 0};
window.AudioContext = class {
    get state() { return blockedAudio.state; }
    resume() {
        return new Promise((resolve, reject) => blockedAudio.requests.push({resolve, reject}));
    }
    decodeAudioData() { return Promise.resolve({}); }
    createBufferSource() { blockedAudio.plays++; throw Error('Unexpected audio playback'); }
};
"""


def open_settings(page):
    page.locator('#settingsButton').click()
    page.locator('#openPreferences').click()
    expect(page.get_by_role('heading', name='反馈试听')).to_be_visible()


def trace(page, field):
    return page.evaluate('field => audioTrace[field]', field)


def events(page, stage=None):
    return page.evaluate('stage => __voiceDemo.feedback.filter(e => !stage || e.stage === stage)', stage)


def check_auditions(page):
    page.add_init_script(TRACE_AUDIO)
    page.goto(URL)
    open_settings(page)
    # A saved, valid recognition service does not gate audition.
    page.locator('#openService').click()
    address = page.locator('#asrUrl')
    apply = page.locator('#saveService')
    url = 'ws://192.168.1.101:8000/asr'
    address.fill(url)
    apply.click()
    expect(address).to_be_editable()
    expect(address).to_have_value(url)
    expect(apply).to_be_hidden()
    assert page.evaluate('__voiceDemo.state.asr?.url') == url
    page.locator('#openPreferences').click()
    page.locator('#hapticToggle').uncheck()
    status = page.locator('#feedbackPreviewStatus')
    expect(page.locator('#feedbackCues button')).to_have_count(11)
    for kind in CUES:
        count = len(trace(page, 'plays'))
        button = page.locator(f'button[data-cue={kind}]')
        button.click()
        expect(status).to_have_text('已请求播放 · ' + button.inner_text())
        plays = trace(page, 'plays')[count:]
        assert len(plays) == 1 and plays[0]['digest'] == DIGESTS[kind] and not plays[0]['held'], (kind, plays)
        event = events(page, 'preview')[-1]
        assert event['kind'] == kind and event['hapticStatus'] == 'disabled'
        if kind in ('near', 'return', 'far', 'cancelCandidate'):
            duration = .090 if kind in ('near', 'return') else .208
            assert math.isclose(plays[0]['duration'], duration, abs_tol=.00003)
        if kind == 'near':
            page.wait_for_function('audioTrace.peak > .23')
            assert trace(page, 'peak') < .254

    # Replace a longer playing cue immediately, including a repeat of the same cue.
    page.locator('#testPending').click()
    page.locator('#testPending').click()
    assert events(page, 'preview')[-2]['soundStatus'] == 'interrupted'
    page.locator('#testReturn').click()
    expect(status).to_have_text('已请求播放 · 退档')
    assert events(page, 'preview')[-2]['soundStatus'] == 'interrupted'
    assert trace(page, 'plays')[-1]['digest'] == DIGESTS['return']
    assert not trace(page, 'vibrations')

    # Closing disarms playing notes and clears the visible selection.
    page.locator('#testPending').click()
    expect(status).to_have_text('已请求播放 · 待确认')
    page.keyboard.press('Escape')
    expect(page.locator('#settings')).to_be_hidden()
    assert events(page, 'preview')[-1]['soundStatus'] == 'expired'
    assert trace(page, 'plays')[-1]['stopped']
    open_settings(page)
    expect(status).to_have_text('')
    page.locator('#testPending').click()
    expect(status).to_have_text('已请求播放 · 待确认')
    page.locator('#soundToggle').uncheck()
    expect(status).to_have_text('')
    assert events(page, 'preview')[-1]['soundStatus'] == 'disabled'
    assert trace(page, 'plays')[-1]['stopped']
    count = len(trace(page, 'plays'))
    page.locator('#testNear').click()
    expect(status).to_have_text('请先开启提示音或震动反馈。')
    page.locator('#hapticToggle').check()
    page.locator('#testCancelCandidate').click()
    expect(status).to_have_text('提示音已关闭，已请求震动 · 取消候选')
    assert trace(page, 'vibrations')[-1] == [30, 35, 30]
    page.locator('#hapticToggle').uncheck()
    expect(status).to_have_text('')
    assert trace(page, 'vibrations')[-1] == 0
    assert len(trace(page, 'plays')) == count
    assert trace(page, 'mic') == 0
    page.locator('#done').click()
    page.reload()
    open_settings(page)
    expect(page.locator('#soundToggle')).not_to_be_checked()
    expect(page.locator('#hapticToggle')).not_to_be_checked()
    expect(status).to_have_text('')
    print('PASS 11 settings cues, waveform, replacement, clear, toggles and persistence')


def check_boundaries(page):
    page.add_init_script(TRACE_AUDIO)
    seed_recording_preview(page)
    page.goto(URL)
    page.get_by_role('tab', name='本地文稿').click()
    rect = page.locator('#toucharea').bounding_box()
    x, y = rect['x'] + rect['width'] * .4, rect['y'] + rect['height'] * .48

    def move(dx=0, dy=0):
        page.mouse.move(x + dx, y + dy)
        return trace(page, 'movedAt')

    def wait_boundary(kind, occurrence=1):
        page.wait_for_function(
            "([kind, count]) => __voiceDemo.feedback.filter(e => e.stage === 'gestureBoundary' && e.kind === kind).length >= count",
            arg=[kind, occurrence],
        )
        return events(page, 'gestureBoundary')[-1]

    move()
    before = page.evaluate('__voiceDemo.state.md')
    page.mouse.down()
    assert events(page)[-1]['kind'] == 'start'
    assert events(page)[-1]['soundStatus'] == 'disabled'
    assert not trace(page, 'plays')
    move(45)
    move()
    move(82)
    move()
    # A brief threshold crossing does not confirm; the later stable near move does.
    moved = move(45)
    near = wait_boundary('near')
    assert near['timestamp'] - moved >= 69
    assert [cue['kind'] for cue in events(page, 'gestureBoundary')] == ['near']
    move(43, 40)
    expect(page.locator('#candidate')).to_have_text('加粗')
    page.wait_for_timeout(160)
    assert len(events(page, 'gestureBoundary')) == 1
    moved = move(82)
    far = wait_boundary('far')
    assert far['timestamp'] - moved >= 69
    move(70)
    expect(page.locator('#toucharea')).to_have_attribute('data-tier', 'far')
    moved = move(45)
    back = wait_boundary('return')
    assert back['timestamp'] - moved >= 69 and back['timestamp'] - far['timestamp'] >= 149
    page.wait_for_function('digest => audioTrace.plays.at(-1)?.digest === digest', arg=DIGESTS['return'])
    plays = trace(page, 'plays')
    assert [(play['digest'], play['held']) for play in plays] == [
        (DIGESTS[kind], True) for kind in ('near', 'far', 'return')
    ]
    assert plays[-1]['time'] >= plays[-2]['time'] + plays[-2]['duration'] - .001
    move(21)
    expect(page.locator('#toucharea')).to_have_attribute('data-tier', 'plain')
    center = wait_boundary('return', occurrence=2)
    page.wait_for_function('audioTrace.plays.length === 4')
    moved = move(0, -65)
    expect(page.locator('#candidate')).to_have_text('取消本段')
    cancel = wait_boundary('cancelCandidate')
    assert cancel['timestamp'] - moved >= 69 and cancel['timestamp'] - center['timestamp'] >= 149
    assert cancel['hapticStatus'] == 'requested' and trace(page, 'vibrations')[-1] == [30, 35, 30]
    assert cancel['soundStatus'] in ('queued', 'requested'), cancel
    page.wait_for_function('digest => audioTrace.plays.at(-1)?.digest === digest', arg=DIGESTS['cancelCandidate'])
    move(0, -80)
    page.wait_for_function('audioTrace.plays.at(-1)?.ended')
    assert not events(page, 'captureCancelled')
    assert page.evaluate('__voiceDemo.state.md') == before
    page.mouse.up()
    page.wait_for_function('digest => audioTrace.plays.at(-1)?.digest === digest', arg=DIGESTS['cancelled'])
    plays = trace(page, 'plays')
    kinds = ('near', 'far', 'return', 'return', 'cancelCandidate', 'cancelled')
    assert [(play['digest'], play['held']) for play in plays] == [
        (DIGESTS[kind], kind != 'cancelled') for kind in kinds
    ]
    completed, = events(page, 'captureCancelled')
    assert completed['segmentId'] == cancel['segmentId']
    assert plays[-2]['startedAt'] < completed['timestamp'] <= plays[-1]['startedAt']
    assert page.evaluate('__voiceDemo.state.md') == before
    assert not any(cue['kind'] == 'stop' for cue in events(page))
    print('PLAY ' + ' → '.join(
        f"{kind} +{play['startedAt'] - plays[0]['startedAt']:.0f} ms ({'held' if play['held'] else 'released'})"
        for kind, play in zip(kinds, plays)
    ))

    # Release-frame coordinates choose Markdown without scheduling a boundary.
    move()
    count = len(events(page, 'gestureBoundary'))
    page.mouse.down()
    transcript = page.locator('#tempText').inner_text()
    page.locator('#toucharea').evaluate('''(area, [x, y]) => area.dispatchEvent(new PointerEvent('pointerup', {
        pointerId: audioTrace.pointerId, clientX: x, clientY: y, bubbles: true,
    }))''', [x + 86, y])
    page.mouse.up()
    page.wait_for_function('digest => audioTrace.plays.at(-1)?.digest === digest', arg=DIGESTS['commit'])
    assert page.evaluate('__voiceDemo.state.md').endswith('#### ' + transcript + '\n')
    assert len(events(page, 'gestureBoundary')) == count
    assert [(play['digest'], play['held']) for play in trace(page, 'plays')[-2:]] == [
        (DIGESTS[kind], False) for kind in ('stop', 'commit')
    ]

    move()
    page.mouse.down()
    move(85)
    page.mouse.up()
    page.wait_for_timeout(200)
    assert len(events(page, 'gestureBoundary')) == count
    print('PASS stable and spaced boundaries, same tier, hysteresis, cancel and release frame')


def check_gesture_interruptions(page):
    page.add_init_script(TRACE_AUDIO)
    seed_recording_preview(page)
    page.goto(URL)
    page.get_by_role('tab', name='本地文稿').click()
    area = page.locator('#toucharea')
    rect = area.bounding_box()
    x, y = round(rect['x'] + rect['width'] * .4), round(rect['y'] + rect['height'] * .48)
    before = page.evaluate('__voiceDemo.state.md')
    cdp = page.context.new_cdp_session(page)

    def touch(action, *points):
        cdp.send('Input.dispatchTouchEvent', {
            'type': 'touch' + action,
            'touchPoints': [{'id': identifier, 'x': px, 'y': py} for identifier, px, py in points],
        })

    primary = (1, x, y)
    touch('Start', primary)
    touch('Start', primary, (2, x + 20, y))
    touch('Move', primary, (2, x + 20, y - 65))
    expect(area).to_have_attribute('data-tier', 'plain')
    page.wait_for_timeout(160)
    assert not events(page, 'gestureBoundary') and not trace(page, 'plays')
    touch('Move', (1, x, y - 65), (2, x + 20, y - 65))
    expect(area).to_have_attribute('data-tier', 'cancel')
    page.wait_for_function('digest => audioTrace.plays.at(-1)?.digest === digest', arg=DIGESTS['cancelCandidate'])
    # Drive the browser lifecycle handler deterministically without an OS background transition.
    page.evaluate("""() => {
        Object.defineProperty(document, 'hidden', {configurable: true, value: true});
        document.dispatchEvent(new Event('visibilitychange'));
    }""")
    assert not page.evaluate('__voiceDemo.state.active') and trace(page, 'plays')[-1]['stopped']
    assert events(page, 'captureInterrupted')[-1]['soundStatus'] == 'background-not-played'
    touch('End')
    page.evaluate("""() => {
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
    }""")

    for count, back_out in enumerate((False, True), start=2):
        page.mouse.move(x, y)
        page.mouse.down()
        # The brief visits always stay below the stability window.
        area.evaluate("""(area, [x, y, backOut]) => {
            const dispatch = (type, dy) => area.dispatchEvent(new PointerEvent(type, {
                pointerId: audioTrace.pointerId, clientX: x, clientY: y + dy, bubbles: true,
            }));
            dispatch('pointermove', -65);
            if (backOut) dispatch('pointermove', 0);
            dispatch('pointerup', -65);
        }""", [x, y, back_out])
        page.mouse.up()
        page.wait_for_function('count => audioTrace.plays[count - 1]?.ended', arg=count)

    assert [cue['kind'] for cue in events(page, 'gestureBoundary')] == ['cancelCandidate']
    assert [cue['digest'] for cue in trace(page, 'plays')] == [
        DIGESTS[kind] for kind in ('cancelCandidate', 'cancelled', 'cancelled')
    ]
    assert len(events(page, 'captureCancelled')) == 2 and not events(page, 'captureStopped')
    assert page.evaluate('__voiceDemo.state.md') == before and trace(page, 'mic') == 0
    print('PASS secondary touch, background interruption, rapid upward release and repeated gestures')


def check_blocked_audio(page):
    page.add_init_script(BLOCK_AUDIO)
    page.goto(URL)
    open_settings(page)
    status = page.locator('#feedbackPreviewStatus')
    page.locator('#testNear').click()
    expect(status).to_have_text('正在请求播放 · 近档')
    page.locator('#testFar').click()
    page.evaluate("blockedAudio.requests[0].reject(Error('Superseded'))")
    expect(status).to_have_text('正在请求播放 · 远档')
    page.evaluate("blockedAudio.requests[1].reject(Error('Autoplay blocked'))")
    expect(status).to_contain_text('提示音播放失败')
    page.locator('#testReturn').click()
    expect(status).to_contain_text('提示音播放失败')  # A suspended context can leave resume pending.
    page.locator('#testFar').click()
    page.locator('#closeSettings').click()
    page.evaluate("""() => {
        blockedAudio.state = 'running';
        blockedAudio.requests.slice(2).forEach(request => request.resolve());
    }""")
    assert page.evaluate('blockedAudio.plays') == 0
    open_settings(page)
    expect(status).to_have_text('')
    print('PASS autoplay rejection, stalled resume and stale callbacks')


def check_boundary_sample(kind, data):
    with wave.open(BytesIO(data)) as source:
        rate, count = source.getframerate(), source.getnframes()
        assert (source.getnchannels(), source.getsampwidth(), rate) == (1, 2, 16000)
        samples = struct.unpack(f'<{count}h', source.readframes(count))
    notes = []
    for offset in (0, .118)[:len(BOUNDARY_NOTES[kind])]:
        window = samples[round((offset + .01) * rate):round((offset + .06) * rate)]
        crossings = [i - a / (b - a) for i, (a, b) in enumerate(zip(window, window[1:])) if a <= 0 < b]
        notes.append(round(rate * (len(crossings) - 1) / (crossings[-1] - crossings[0])))
    peak = 20 * math.log10(max(map(abs, samples)) / 32768)
    duration = round(1000 * count / rate)
    assert tuple(notes) == BOUNDARY_NOTES[kind] and -12.1 < peak < -11.9
    assert duration == (90 if len(notes) == 1 else 208)
    print(f"PCM {kind} · {' → '.join(map(str, notes))} Hz · {duration} ms · {peak:.1f} dBFS")


def check_embedded_media():
    data = HTML.read_text().split('const cueAudio={', 1)[1].split('};', 1)[0]
    for line in data.strip().splitlines():
        match = re.fullmatch(r"\s*(\w+):'([A-Za-z0-9+/=]+)', // (.+)", line)
        assert match, 'Each cue must occupy one line and name its RN master'
        kind, encoded, filename = match.groups()
        assert filename == CUES[kind]
        media = base64.b64decode(encoded, validate=True)
        assert sha256(media).hexdigest() == DIGESTS[kind], filename
        if kind in BOUNDARY_NOTES:
            check_boundary_sample(kind, media)
    assert len(data.strip().splitlines()) == len(CUES)
    print('PASS embedded media matches all 11 RN masters byte for byte')


if __name__ == '__main__':
    check_embedded_media()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            channel=os.environ.get('VOICE_PROTOTYPE_BROWSER') or None,
            ignore_default_args=['--mute-audio'],
        )
        try:
            for check in (check_auditions, check_boundaries, check_gesture_interruptions, check_blocked_audio):
                page = browser.new_page(viewport={'width': 390, 'height': 844}, has_touch=check == check_gesture_interruptions)
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                check(page)
                assert not errors, errors
                page.close()
        finally:
            browser.close()
