"""Render the three 8 s concept tracks with Python 3, ffmpeg and ffprobe.

Assume foreground Android 13+, confirmed recording, sound enabled, and
one wired or USB headset as media output. No start sound on this route.
"""

import json
import math
import subprocess
from array import array
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOUNDS = HERE.parents[3] / 'apps/voice-input-mobile/assets/sounds'
RATE = 48000
SAMPLES = RATE * 8
FFMPEG = ['ffmpeg', '-nostdin', '-v', 'error']
PCM = ['-f', 'f32le', '-ar', str(RATE), '-ac', '1']
FILES = {
    'near': 'gesture-near.wav', 'far': 'gesture-far.wav',
    'return': 'gesture-return.wav', 'cancelCandidate': 'gesture-cancel.wav',
    'stop': 'voice-stop.wav', 'local': 'voice-success.mp3', 'cancelled': 'voice-cancel.wav',
}
# Stable crossings only. Times in ms match gestureBoundaryFeedback.ts.
CROSSINGS = {
    'todo': [(3850, 'near')],
    'cancel': [(3850, 'cancelCandidate')],
    'return': [(2360, 'near'), (3160, 'far'), (3960, 'return'), (4760, 'return')],
}


def events(branch):
    previous = -150
    for crossing, cue in CROSSINGS[branch]:
        previous = max(crossing + 70, previous + 150)
        yield previous, cue
    # The normal release frame assumes the mic has just closed. Discard skips stop.
    if branch == 'cancel':
        yield 6200, 'cancelled'
    else:
        yield 5800, 'stop'
        yield 6200, 'local'


def decode(path, filters=()):
    data = subprocess.check_output([*FFMPEG, '-i', path, *filters, *PCM, '-'])
    return array('f', data)


@lru_cache(None)
def clip(cue):
    # Preserve stereo level on downmix. Remove only quiet MP3 lead-in for picture sync.
    if cue == 'local':
        mono = decode(SOUNDS / FILES[cue], ['-af', 'pan=mono|c0=0.5*c0+0.5*c1'])
        trim = 325 * RATE // 1000
        assert max(map(abs, mono[:trim])) < 0.0001
        return mono[trim:]
    return decode(SOUNDS / FILES[cue])


def render(branch):
    path = HERE / (branch + '.m4a')
    mix = array('f', [0]) * SAMPLES
    end = 0
    for ms, cue in events(branch):
        start = ms * RATE // 1000
        assert end <= start
        end = start + len(clip(cue))
        assert end <= SAMPLES
        mix[start:end] = clip(cue)
    subprocess.run([*FFMPEG, *PCM, '-i', '-', '-c:a', 'aac', '-profile:a', 'aac_low',
                    '-b:a', '160k', '-movflags', '+faststart', '-y', path],
                   input=mix.tobytes(), check=True)
    stream, = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_streams', '-of', 'json', path]))['streams']
    assert (stream['codec_name'], stream['profile'], stream['channels'],
            int(stream['sample_rate']), float(stream['duration'])) == ('aac', 'LC', 1, RATE, 8)
    actual = decode(path)
    assert len(actual) == SAMPLES and not any(actual[:RATE])
    peak = 20 * math.log10(max(map(abs, actual)))
    assert -18 < peak < -3
    print(f'{path.name} 8.000 s, {peak:.2f} dBFS peak')
    for ms, cue in events(branch):
        start = ms * RATE // 1000
        expected = clip(cue)
        segment = actual[start:start + len(expected)]
        error = sum((a - b) ** 2 for a, b in zip(expected, segment))
        signal = sum(a * a for a in expected)
        assert error < signal * 0.01, (branch, cue, 'timing or level mismatch')
        first = next(i for i, x in enumerate(segment) if abs(x) > 0.001)
        print(f'  {ms/1000:.3f} {cue}  first sample above -60 dBFS at {(start+first)/RATE:.4f} s')
    # Check silence away from AAC window edges, including the unvoiced hold.
    for i in range(0, SAMPLES, RATE // 100):
        if not any(mix[max(i - 1024, 0):i + RATE // 100 + 1024]):
            assert max(map(abs, actual[i:i + RATE // 100])) < 0.001


if __name__ == '__main__':
    for branch in CROSSINGS:
        render(branch)
