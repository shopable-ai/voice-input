"""Voice Input snapshot contract and Baidu realtime 16 kHz Mandarin protocol."""
import json
import re

RATE = 16000
PACKET = 5120  # 160 ms, within Baidu's 20–200 ms range for non-tail packets
MAX_BYTES = 65 * RATE * 2
MODEL = 'qianfan-asr-v1'
ENDPOINT = 'wss://aip.baidubce.com/ws/2.0/speech/publiccloudspeech/v1/asr'


class InvalidClient(ValueError):
    pass


class Incomplete(ValueError):
    pass


def obj(raw):
    if not isinstance(raw, str):
        raise ValueError()
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError()
    return data


def open_recording(raw):
    try:
        data = obj(raw)
        name = data.get('wav_name')
        if (not isinstance(name, str) or not 0 < len(name) <= 256
                or data.get('mode') != 'online' or data.get('is_speaking') is not True
                or data.get('wav_format') != 'pcm' or data.get('audio_fs') != RATE
                or data.get('text_mode') != 'snapshot' or data.get('channels', 1) != 1
                or data.get('bit_depth', 16) != 16):
            raise ValueError()
        return name
    except (ValueError, RecursionError):
        raise InvalidClient() from None


def is_stop(frame):
    if isinstance(frame, bytes):
        if not 0 < len(frame) <= 1920 or len(frame) % 2:
            raise InvalidClient()
        return False
    try:
        message = obj(frame)
        if set(message) == {'is_speaking'} and message['is_speaking'] is False:
            return True
    except (ValueError, RecursionError):
        pass
    raise InvalidClient()


def start():
    return json.dumps({'type': 'START', 'data': {'model': MODEL, 'format': 'pcm', 'sample': RATE}})


class Transcript:
    """A sentence may have many hypotheses. Only FIN_TEXT commits a sentence."""
    def __init__(self):
        self.sentences = {}
        self.prefix = None
        self.index = None
        self.committed = ''
        self.pending = False
        self.end_ms = 0

    def accept(self, raw, sent_samples):
        try:
            event = obj(raw)
            kind, code = event['type'], event['err_no']
            if kind not in ('MID_TEXT', 'FIN_TEXT') or type(code) is not int or code:
                raise ValueError()
            text = event['result']
            if not isinstance(text, str) or '\0' in text or len(text) > 100000:
                raise ValueError()
            text.encode('utf-8')
            match = re.fullmatch(r'(.{1,256})_(\d{1,6})', event['sn'])
            if not match:
                raise ValueError()
            prefix, index = match[1], int(match[2])
            if self.index is None:
                if index not in (0, 1):
                    raise ValueError()
                self.prefix, self.index = prefix, index
            if prefix != self.prefix:
                raise ValueError()
            if kind == 'MID_TEXT':
                if index != self.index:
                    raise ValueError()
                self.pending = True
            else:
                begin, end = event['start_time'], event['end_time']
                if type(begin) is not int or type(end) is not int:
                    raise ValueError()
                sentence = (begin, end, text)
                if index in self.sentences:
                    if self.sentences[index] != sentence:
                        raise ValueError()
                    return None  # Retransmission, including while a later draft is visible.
                if (index != self.index or len(self.sentences) >= 4096 or not text.strip()
                        or not 0 <= begin < end <= (sent_samples + 15) // 16 or end <= self.end_ms):
                    raise ValueError()
                self.sentences[index] = sentence
                self.index += 1
                self.end_ms = end
                self.pending = False
            snapshot = self.committed + text
            if len(snapshot.encode('utf-16-le')) > 200000:
                raise ValueError()
            if kind == 'FIN_TEXT':
                self.committed = snapshot
            return snapshot
        except (KeyError, TypeError, ValueError, RecursionError):
            raise Incomplete() from None

    def finish(self, last_signal):
        # end_time is the sentence end, not a sample ACK. An uncovered suffix
        # is safe only if every PCM sample in that suffix is digital silence.
        if (not self.committed.strip() or self.pending or not last_signal
                or self.end_ms * 16 < last_signal):
            raise Incomplete()
        return self.committed
