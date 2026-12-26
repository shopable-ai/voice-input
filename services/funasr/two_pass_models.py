"""Local Paraformer pair and an explicit, weight-free transport fixture for route 08."""

from dataclasses import dataclass
import hashlib


FRAME_BYTES = 1920  # 60 ms, mono 16 kHz PCM16 little-endian
CHUNK_BYTES = 10 * FRAME_BYTES
MODEL_FILES = ("am.mvn", "config.yaml", "configuration.json", "seg_dict", "tokens.json", "model.pt")
# The two v2.0.4 weights provisioned by streaming-model.sh and docs/funasr-local.md.
ONLINE_SHA256 = "4fdfb48ed4471777c9a511e96a2acae17f77cac9d709cc756634622769192a64"
OFFLINE_SHA256 = "5bba782a5e9196166233b9ab12ba04cadff9ef9212b4ff6153ed9290ff679025"


@dataclass(frozen=True)
class Final:
    text: str
    through_samples: int


def samples(pcm):
    import numpy as np

    return np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0


def transcript(result):
    # One input array must produce exactly one utterance, including for silence.
    if not isinstance(result, list) or len(result) != 1 or not isinstance(result[0], dict):
        raise RuntimeError("invalid recognition result")
    item = result[0]
    if item.get("error") is not None or not isinstance(item.get("text"), str):
        raise RuntimeError("invalid recognition text")
    return item["text"]


class ParaformerPair:
    def __init__(self, online, offline):
        self.online = online
        self.offline = offline

    def preview(self, pcm, cache, previous):
        delta = transcript(self.online.generate(
            input=samples(pcm), cache=cache, chunk_size=[5, 10, 5],
            encoder_chunk_look_back=4, decoder_chunk_look_back=1, is_final=False,
        ))
        return previous + delta

    def finish(self, pcm):
        # No VAD, preview cache, chunking, padding or online flush on this path.
        audio = samples(pcm)
        result = self.offline.generate(input=audio)
        text = transcript(result)
        # AutoModel normally returns text and timestamps. Never treat explicit
        # partial or conflicting coverage metadata as a complete decode.
        item = result[0]
        count = item.get("through_samples", len(audio))
        if (item.get("is_final", True) is not True or item.get("mode", "offline") != "offline"
                or type(count) is not int or count != len(audio)):
            raise RuntimeError("incomplete offline result")
        return Final(text, len(audio))


def load_model(directory, role, cpu_threads):
    from funasr import AutoModel

    model = AutoModel(
        model=str(directory), model_path=str(directory), init_param=str(directory / "model.pt"),
        device="cpu", ncpu=cpu_threads, disable_update=True, disable_pbar=True, disable_log=True,
        trust_remote_code=False, vad_model=None, punc_model=None, spk_model=None, output_dir=None,
    )
    if model.kwargs["model"] != role or model.vad_model is not None:
        raise ValueError(f"expected local {role} without VAD")
    return model


def load_pair(online_dir, offline_dir, cpu_threads):
    online_dir, offline_dir = online_dir.resolve(), offline_dir.resolve()
    if online_dir == offline_dir:
        raise ValueError("use separate online and offline model directories")
    for directory in (online_dir, offline_dir):
        for name in MODEL_FILES:
            if not (directory / name).is_file():
                raise ValueError(f"missing local model file: {directory / name}")
    for directory, expected in ((online_dir, ONLINE_SHA256), (offline_dir, OFFLINE_SHA256)):
        with (directory / "model.pt").open("rb") as weights:
            if hashlib.file_digest(weights, "sha256").hexdigest() != expected:
                raise ValueError(f"unexpected v2.0.4 model weights in {directory}")

    pair = ParaformerPair(load_model(online_dir, "ParaformerStreaming", cpu_threads),
                          load_model(offline_dir, "Paraformer", cpu_threads))
    pair.preview(bytes(CHUNK_BYTES), {}, "")
    pair.finish(bytes(CHUNK_BYTES))
    return pair


class Fixture:
    """Scripted snapshots only. Never loaded as a fallback for missing models."""

    def __init__(self, scenario):
        self.scenario = scenario

    def preview(self, pcm, cache, previous):
        if not any(pcm):
            return previous
        return "今天测试语后输入法" if previous else "今天测试语候"

    def finish(self, pcm):
        if self.scenario == "fail":
            raise RuntimeError("fixture offline failure")
        text = "" if self.scenario == "silence" or not any(pcm) else "今天测试语后输入法二遍识别。"
        return Final(text, len(pcm) // 2 - int(self.scenario == "short"))
