"""Stand-in for the PyPI 'sox' package inside ai\\qwen-site (installed there as sox.py by setup-qwen.ps1).
qwen-tts imports sox at module level for its 25 Hz speech tokenizer only; Inca uses the 12 Hz model, which never
calls it. The real package is sdist-only and needs the SoX program, so it is not installed."""


class Transformer:
    def __init__(self, *args, **kwargs):
        raise RuntimeError("SoX is not available in Inca; only the 12 Hz Qwen3-TTS models are supported.")
