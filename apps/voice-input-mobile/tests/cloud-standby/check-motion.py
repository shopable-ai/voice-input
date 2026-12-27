"""Check lossless captures and untouched video. Usage: python3 check-motion.py <motion evidence dir>."""
from pathlib import Path
import subprocess
import sys

import numpy as np
from PIL import Image

root = Path(sys.argv[1])
# 720 x 1560 API 35 fixture. Exclude clock, labels, status/navigation bars and gesture feedback.
regions = {
    'upper sky control': (30, 365, 690, 455),
    'rays': (26, 788, 100, 1028),
    'outer orbit': (155, 470, 565, 562),
    'sphere': (266, 632, 454, 822),
    'far mist': (512, 1166, 712, 1215),
    'near mist': (20, 1385, 700, 1490),
}


def measure(data, ratio):
    for name, (x, y, w, h) in regions.items():
        area = data[:, y//ratio:h//ratio, x//ratio:w//ratio]
        delta = np.abs(np.diff(area.astype(np.int16), axis=0))
        score = (delta >= 5).reshape(len(delta), -1).mean(axis=1)
        print(name, '>=5:', ' '.join(f'{i:.2%}' for i in score))
        if name.endswith('control'):
            assert score.max() < .01, 'unstable capture'
        else:
            assert np.median(score) > .01, 'insufficient independent motion: ' + name


def still(name):
    with Image.open(root / (name + '.png')) as photo:
        assert photo.size == (720, 1560)
        return np.array(photo.convert('RGB'))


print('Uncompressed idle captures, successive absolute RGB channel changes')
measure(np.stack([still('idle' + i) for i in 'ABC']), 1)
assert np.array_equal(still('reduceA')[92:1490], still('reduceB')[92:1490]), 'motion with animator scale 0'
print('Reduced motion identical')
movie = root / 'motion.webm'
# Compare each two-second interval of the no-input plateau of this take using presentation time.
data = subprocess.check_output(['ffmpeg', '-v', 'error', '-threads', '2', '-ss', '3', '-i', str(movie),
                                '-vf', 'fps=1/2,scale=360:780', '-frames:v', '6', '-an',
                                '-pix_fmt', 'gray', '-f', 'rawvideo', '-'])
print('Untouched video 3–15 s, successive absolute luma changes')
measure(np.frombuffer(data, np.uint8).reshape(6, 780, 360), 2)
