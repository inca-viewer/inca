"""Inca voice tools runtime: Chatterbox Turbo (TTS) + Parakeet TDT 0.6B v3 int8 (STT), fully offline.

Usage (always via ai\\ai-env.bat or inca\\python\\python.exe by full path):
  python.exe ai\\inca_ai.py tts "Some text" out.wav [--voice ref.wav] [--cpu]
  python.exe ai\\inca_ai.py tts "Some text" out.wav --engine qwen --voice ref.wav [--ref-text "words spoken in ref.wav"] [--language English]
     (optional add-on, after ai\\setup-qwen.bat; without --ref-text Qwen clones from the speaker embedding only)
  python.exe ai\\inca_ai.py tts "Some text" out.wav --engine kitten --voice ref.wav [--ref-text "words spoken in ref.wav"]
     (optional add-on, after ai\\setup-kitten.bat; clones from 5-30 s of ref.wav; without --ref-text the clip is transcribed with Parakeet)
  python.exe ai\\inca_ai.py stt in.wav
  python.exe ai\\inca_ai.py srt in.wav out.srt     (any length; word-timed subtitles)
  python.exe ai\\inca_ai.py info
  python.exe ai\\inca_ai.py serve [--engine qwen|kitten] [--port N]   (TTS server for Inca: chatterbox 8004, qwen 8005, kitten 8006; POST /tts {"text","voice"} -> wav)
Importing this module first pins every cache/temp location inside the inca folder and forces offline mode,
so nothing is written outside inca and nothing is downloaded at runtime.
"""
import os, sys

AI_DIR = os.path.dirname(os.path.abspath(__file__))
INCA_DIR = os.path.dirname(AI_DIR)
MODELS_DIR = os.path.join(INCA_DIR, "models")
CHATTERBOX_DIR = os.path.join(MODELS_DIR, "chatterbox-turbo")
PARAKEET_DIR = os.path.join(MODELS_DIR, "parakeet-tdt-0.6b-v3-int8")
QWEN_DIR = os.path.join(MODELS_DIR, "qwen3-tts-12hz-0.6b-base")
# qwen-tts 0.1.1 needs transformers 4.57.3 / huggingface_hub 0.36, chatterbox needs transformers 5.2.0 / hub 1.x.
# The Qwen add-on therefore lives in its own overlay folder that is put first on sys.path ONLY in a Qwen process;
# the shared site-packages (torch, chatterbox ...) is never modified by the add-on.
QWEN_SITE = os.path.join(AI_DIR, "qwen-site")
# Kitten TTS 2 (optional add-on). The kittenml package and its text normalizer (kitten-text-processing) are pure Python and
# live in ai\kitten-site; everything else it needs (torch, transformers 5.x, diffusers, s3tokenizer ...) is the shared
# Chatterbox install. Its decoder is Chatterbox-Turbo's s3gen, which is reused from models\chatterbox-turbo (no 2nd copy).
KITTEN_DIR = os.path.join(MODELS_DIR, "kitten-tts-2")
KITTEN_SITE = os.path.join(AI_DIR, "kitten-site")
KITTEN_REF_SECONDS = 30  # the model is made for 5-30 s reference clips
SERVER_PORTS = {"chatterbox": 8004, "qwen": 8005, "kitten": 8006}


def pin_environment():
    """Point every known cache/temp/user dir inside inca\\ai\\cache. Must run before importing torch etc."""
    c = os.path.join(AI_DIR, "cache")
    tmp = os.path.join(AI_DIR, "tmp")
    env = {
        "HF_HOME": os.path.join(c, "huggingface"), "HF_HUB_CACHE": os.path.join(c, "huggingface", "hub"),
        "HF_XET_CACHE": os.path.join(c, "huggingface", "xet"), "HF_ASSETS_CACHE": os.path.join(c, "huggingface", "assets"),
        "HF_DATASETS_CACHE": os.path.join(c, "huggingface", "datasets"),
        "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "HF_DATASETS_OFFLINE": "1",
        "HF_HUB_DISABLE_TELEMETRY": "1", "HF_HUB_DISABLE_IMPLICIT_TOKEN": "1", "DO_NOT_TRACK": "1",
        "TORCH_HOME": os.path.join(c, "torch"), "TORCHINDUCTOR_CACHE_DIR": os.path.join(c, "torchinductor"),
        "TRITON_CACHE_DIR": os.path.join(c, "triton"), "CUDA_CACHE_PATH": os.path.join(c, "nv-computecache"),
        "CUDA_CACHE_MAXSIZE": "1073741824", "PYTORCH_KERNEL_CACHE_PATH": os.path.join(c, "torch", "kernels"),
        "XDG_CACHE_HOME": c, "XDG_CONFIG_HOME": os.path.join(c, "config"), "XDG_DATA_HOME": os.path.join(c, "data"),
        "NUMBA_CACHE_DIR": os.path.join(c, "numba"), "MPLCONFIGDIR": os.path.join(c, "matplotlib"),
        "NLTK_DATA": os.path.join(c, "nltk"), "PYTHONPYCACHEPREFIX": os.path.join(c, "pycache"),
        "PIP_CACHE_DIR": os.path.join(c, "pip"), "PIP_CONFIG_FILE": os.devnull, "PIP_USER": "0",
        "PIP_DISABLE_PIP_VERSION_CHECK": "1", "PYTHONUSERBASE": os.path.join(c, "pyuserbase"),
        "PYTHONNOUSERSITE": "1", "TMP": tmp, "TEMP": tmp, "TMPDIR": tmp,
        "LOCALAPPDATA": os.path.join(c, "localappdata"), "APPDATA": os.path.join(c, "appdata"), "HOME": os.path.join(c, "home"),
        "ORT_LOGGING_LEVEL": "3", "TOKENIZERS_PARALLELISM": "false", "KMP_DUPLICATE_LIB_OK": "TRUE",
    }
    for k in ("PYTHONPATH", "PYTHONHOME", "PYTHONSTARTUP"):
        os.environ.pop(k, None)
    os.environ.update(env)
    for k in ("HF_HOME", "TORCH_HOME", "NUMBA_CACHE_DIR", "TMP", "LOCALAPPDATA", "APPDATA", "HOME"):
        os.makedirs(env[k], exist_ok=True)
    import tempfile
    tempfile.tempdir = tmp


pin_environment()

_tts = None
_stt = None
_qwen = None
_kitten = None
_kitten_refs = {}  # (path, mtime, size) -> (prepared 24 kHz wav, transcript)


def use_qwen_overlay():
    """Put ai\\qwen-site first on sys.path. Must happen before transformers/huggingface_hub are imported."""
    if not os.path.isdir(QWEN_SITE):
        raise RuntimeError("Qwen3-TTS add-on is not installed. Run ai\\setup-qwen.bat first.")
    for mod in ("transformers", "huggingface_hub"):
        m = sys.modules.get(mod)
        if m is not None and not os.path.abspath(getattr(m, "__file__", "")).startswith(QWEN_SITE):
            raise RuntimeError("Qwen and Chatterbox cannot run in the same Python process; use a separate process per engine.")
    if QWEN_SITE not in sys.path:
        sys.path.insert(0, QWEN_SITE)


def use_kitten_overlay():
    """Put ai\\kitten-site on sys.path (kittenml + kitten_text_processing only; nothing there shadows the main install)."""
    if not os.path.isdir(KITTEN_SITE):
        raise RuntimeError("Kitten TTS 2 add-on is not installed. Run ai\\setup-kitten.bat first.")
    if KITTEN_SITE not in sys.path:
        sys.path.insert(0, KITTEN_SITE)


def device_name(force_cpu=False):
    import torch
    return "cuda" if (not force_cpu and torch.cuda.is_available()) else "cpu"


def load_tts(force_cpu=False):
    global _tts
    if _tts is None:
        import warnings
        warnings.filterwarnings("ignore")
        from chatterbox.tts_turbo import ChatterboxTurboTTS
        _tts = ChatterboxTurboTTS.from_local(CHATTERBOX_DIR, device_name(force_cpu))  # local only, never downloads
    return _tts


def load_qwen(force_cpu=False):
    global _qwen
    if _qwen is None:
        use_qwen_overlay()
        import warnings
        warnings.filterwarnings("ignore")
        import torch
        from qwen_tts import Qwen3TTSModel
        dev = device_name(force_cpu)
        # local folder => no hub access; sdpa attention (no flash-attn); bf16 on GPU, fp32 on CPU.
        _qwen = Qwen3TTSModel.from_pretrained(
            QWEN_DIR, device_map="cuda:0" if dev == "cuda" else "cpu",
            dtype=torch.bfloat16 if dev == "cuda" else torch.float32, attn_implementation="sdpa")
    return _qwen


def load_kitten(force_cpu=False):
    global _kitten
    if _kitten is None:
        use_kitten_overlay()
        if not os.path.isfile(os.path.join(KITTEN_DIR, "config.json")):
            raise RuntimeError("Kitten TTS 2 model files are missing (%s). Run ai\\setup-kitten.bat first." % KITTEN_DIR)
        import warnings
        warnings.filterwarnings("ignore")
        from kittenml import KittenTTS
        import kittenml.kittentts2.vocoder as voc
        s3gen = os.path.join(CHATTERBOX_DIR, voc.S3GEN_WEIGHTS)
        if not os.path.isfile(s3gen):
            raise RuntimeError("Chatterbox-Turbo files are missing (%s); Kitten TTS reuses its decoder." % s3gen)
        real = voc.hf_hub_download

        def local_first(repo_id=None, filename=None, *a, **k):  # decoder weights come from the Chatterbox install, never the network
            if repo_id == voc.CHATTERBOX_REPO and filename == voc.S3GEN_WEIGHTS:
                return s3gen
            return real(repo_id, filename, *a, **k)

        voc.hf_hub_download = local_first
        packed = os.path.join(KITTEN_DIR, "lm", "model-ternary.safetensors")
        weights = "packed" if os.path.isfile(packed) else "emb4"  # whichever setup-kitten downloaded
        # local folder => no hub access; the Whisper transcriber is never loaded (we pass reference_text).
        _kitten = KittenTTS(KITTEN_DIR, device=device_name(force_cpu), weights=weights)
    return _kitten


def kitten_reference(voice_wav, ref_text=None):
    """(path, transcript) of a reference clip prepared for Kitten: 24 kHz mono 16-bit wav, at most 30 s, cached in ai\\tmp.
    A missing transcript is made with Parakeet (already installed), so Kitten never downloads its Whisper model."""
    import hashlib
    st = os.stat(voice_wav)
    key = (os.path.abspath(voice_wav), st.st_mtime_ns, st.st_size)
    if key not in _kitten_refs:
        import librosa, soundfile as sf
        d = os.path.join(AI_DIR, "tmp", "kitten-ref")
        os.makedirs(d, exist_ok=True)
        out = os.path.join(d, hashlib.sha1(repr(key).encode("utf-8")).hexdigest()[:16] + ".wav")
        if not os.path.isfile(out):
            x, _ = librosa.load(voice_wav, sr=24000, mono=True, duration=KITTEN_REF_SECONDS)
            sf.write(out, x, 24000, subtype="PCM_16")
        _kitten_refs[key] = [out, None]
    ent = _kitten_refs[key]
    if ref_text and ref_text.strip():
        return ent[0], ref_text.strip()
    if not ent[1]:
        ent[1] = (stt(ent[0]) or "").strip()
        if not ent[1]:
            raise ValueError("no speech found in the reference clip: %s" % voice_wav)
    return ent[0], ent[1]


def kitten_generate(m, text, voice_wav, ref_text=None):
    """Returns float32 mono audio at m.sample_rate (24 kHz). Kitten splits long text itself (~380 chars per piece)."""
    import numpy as np
    ref, rt = kitten_reference(voice_wav, ref_text)
    a = m.generate(text, reference=ref, reference_text=rt)
    return np.asarray(a, dtype="float32").reshape(-1)


def load_stt():
    global _stt
    if _stt is None:
        import onnxruntime, onnx_asr
        try:
            onnxruntime.disable_telemetry_events()
        except Exception:
            pass
        # path given + exists => onnx_asr runs offline; int8 picks *.int8.onnx; CPU provider only.
        _stt = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", PARAKEET_DIR, quantization="int8",
                                   providers=["CPUExecutionProvider"])
    return _stt


def tts(text, out_wav, voice_wav=None, force_cpu=False, engine="chatterbox", ref_text=None, language=None):
    """Synthesize text to a 16-bit WAV.
    chatterbox: 24 kHz; voice_wav optional (>5 s clip) for cloning.
    qwen:       voice_wav required (Base model clones a voice); ref_text = transcript of voice_wav for best quality,
                omit it to clone from the speaker embedding only.
    kitten:     voice_wav required (5-30 s); ref_text = transcript of it, omitted => transcribed with Parakeet."""
    import soundfile as sf
    if engine == "qwen":
        if not voice_wav:
            raise ValueError("--engine qwen needs --voice ref.wav (a few seconds of the target voice)")
        q = load_qwen(force_cpu)
        wavs, sr = q.generate_voice_clone(text=text, language=language, ref_audio=voice_wav,
                                          ref_text=ref_text, x_vector_only_mode=not ref_text)
        sf.write(out_wav, wavs[0], sr, subtype="PCM_16")
        return out_wav
    if engine == "kitten":
        if not voice_wav:
            raise ValueError("--engine kitten needs --voice ref.wav (5-30 s of the target voice)")
        k = load_kitten(force_cpu)
        sf.write(out_wav, kitten_generate(k, text, voice_wav, ref_text), k.sample_rate, subtype="PCM_16")
        return out_wav
    m = load_tts(force_cpu)
    wav = m.generate(text, audio_prompt_path=voice_wav)
    sf.write(out_wav, wav.squeeze(0).numpy(), m.sr, subtype="PCM_16")
    return out_wav


def stt(wav_path):
    """Transcribe a WAV file (any common rate; mono 16-bit PCM recommended)."""
    return load_stt().recognize(wav_path)


def _cut_points(x, sr, target=25.0, lo=15.0):
    """Split long audio into <= target-second pieces, cutting at the quietest 50 ms spot after lo seconds."""
    import numpy as np
    n, hop = len(x), int(sr * 0.05)
    cuts, start = [0], 0
    while n - start > int(target * sr):
        a, b = start + int(lo * sr), start + int(target * sr)
        seg = x[a:b]
        frames = len(seg) // hop
        e = (seg[:frames * hop].reshape(frames, hop) ** 2).mean(axis=1)
        start = a + int(e.argmin()) * hop + hop // 2
        cuts.append(start)
    cuts.append(n)
    return cuts


def _srt_time(t):
    ms = int(round(max(t, 0) * 1000))
    return "%02d:%02d:%02d,%03d" % (ms // 3600000, ms // 60000 % 60, ms // 1000 % 60, ms % 1000)


def srt(wav_path, out_srt, max_words=12, max_secs=4.0):
    """Transcribe any-length audio to an SRT file (word timings from Parakeet TDT, ~25 s pieces).
    Returns the number of cues written. Input is best as 16 kHz mono WAV (Inca makes it with ffmpeg)."""
    import numpy as np, soundfile as sf
    x, sr = sf.read(wav_path, dtype="float32", always_2d=True)
    x = x.mean(axis=1)
    if sr != 16000:  # simple linear resample; Inca already passes 16 kHz
        n = int(len(x) * 16000 / sr)
        x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype("float32"); sr = 16000
    model = load_stt().with_timestamps()
    words = []  # (start, end, text)
    cuts = _cut_points(x, sr)
    for a, b in zip(cuts, cuts[1:]):
        piece = x[a:b]
        if len(piece) < sr * 0.3 or float(np.abs(piece).max()) < 1e-4:
            continue
        r = model.recognize(piece, sample_rate=sr)
        off, toks, ts = a / sr, r.tokens or [], r.timestamps or []
        end_piece = b / sr
        for i, (tok, t) in enumerate(zip(toks, ts)):
            if tok.startswith(" ") or not words or words[-1][0] < off:
                if tok.strip() == "" and not tok.startswith(" "):
                    continue
                words.append([off + t, off + t, tok.strip()])
            else:
                words[-1][2] += tok
            nxt = ts[i + 1] + off if i + 1 < len(ts) else min(off + t + 0.4, end_piece)
            words[-1][1] = max(words[-1][1], nxt)
    words = [w for w in words if w[2]]
    cues, cur = [], []
    for w in words:
        cur.append(w)
        if w[2][-1:] in ".?!" or w[1] - cur[0][0] >= max_secs or len(cur) >= max_words:
            cues.append(cur); cur = []
    if cur:
        cues.append(cur)
    with open(out_srt, "w", encoding="utf-8", newline="\r\n") as f:
        for i, c in enumerate(cues, 1):
            f.write("%d\n%s --> %s\n%s\n\n" % (i, _srt_time(c[0][0]), _srt_time(c[-1][1]), " ".join(w[2] for w in c)))
    return len(cues)


def _chunks(text, limit=250):
    """Split text into sentence groups of <= limit chars (Chatterbox degrades on very long input)."""
    import re
    parts, cur = [], ""
    for sent in re.split(r"(?<=[.!?])\s+", text.strip()):
        if cur and len(cur) + len(sent) + 1 > limit:
            parts.append(cur); cur = sent
        else:
            cur = (cur + " " + sent).strip()
    if cur:
        parts.append(cur)
    return parts or [text]


def serve(port=None, force_cpu=False, engine="chatterbox"):
    """Local Chatterbox server for Inca (127.0.0.1 only). Keeps the model in memory.
    POST /tts  JSON {"text": "...", "voice": "C:\\...\\clip.mp3"}  -> audio/wav (24 kHz, 16-bit)
    GET  /health -> "ok" once the model is loaded."""
    import io, json, threading, numpy as np, soundfile as sf
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    lock, ready = threading.Lock(), threading.Event()

    if port is None:
        port = SERVER_PORTS[engine]
    if engine == "qwen":
        use_qwen_overlay()
    elif engine == "kitten":
        use_kitten_overlay()

    def load():
        if engine == "kitten":
            return load_kitten(force_cpu)
        return load_qwen(force_cpu) if engine == "qwen" else load_tts(force_cpu)

    def synth(m, part, voice, ref_text):
        """Returns (float32 mono array, sample rate)."""
        if engine == "qwen":
            if not voice:
                raise ValueError("qwen needs a voice clip")
            wavs, sr = m.generate_voice_clone(text=part, language=None, ref_audio=voice,
                                              ref_text=ref_text, x_vector_only_mode=not ref_text)
            return np.asarray(wavs[0], dtype="float32").reshape(-1), sr
        if engine == "kitten":
            if not voice:
                raise ValueError("kitten needs a voice clip")
            return kitten_generate(m, part, voice, ref_text), m.sample_rate
        w = m.generate(part, audio_prompt_path=voice)
        return w.squeeze(0).cpu().numpy().astype("float32"), m.sr

    def warm():
        with lock:
            load()
        ready.set()
        print("%s ready on 127.0.0.1:%d" % (engine, port), flush=True)

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, body, ctype="text/plain; charset=utf-8"):
            if isinstance(body, str):
                body = body.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path.startswith("/health"):
                self._send(200 if ready.is_set() else 503, "ok" if ready.is_set() else "loading")
            else:
                self._send(404, "not found")

        def do_POST(self):
            if not self.path.startswith("/tts"):
                return self._send(404, "not found")
            try:
                n = int(self.headers.get("Content-Length") or 0)
                d = json.loads(self.rfile.read(n) or b"{}")
                text = (d.get("text") or "").strip()
                voice = d.get("voice") or None
                ref_text = (d.get("ref_text") or "").strip() or None
                if not text:
                    return self._send(400, "text is required")
                if voice and not os.path.isfile(voice):
                    return self._send(400, "voice file not found: %s" % voice)
                if engine != "chatterbox" and not voice:
                    return self._send(400, "%s needs a voice clip (JSON field \"voice\")" % engine)
                with lock:
                    m = load()
                    pieces, sr = [], 24000
                    for part in ([text] if engine == "kitten" else _chunks(text)):
                        a, sr = synth(m, part, voice, ref_text)
                        pieces.append(a)
                        pieces.append(np.zeros(int(sr * 0.15), dtype="float32"))
                buf = io.BytesIO()
                sf.write(buf, np.concatenate(pieces[:-1]), sr, format="WAV", subtype="PCM_16")
                self._send(200, buf.getvalue(), "audio/wav")
            except Exception as e:
                import traceback; traceback.print_exc()
                self._send(500, "%s: %s" % (type(e).__name__, e))

    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", port), H)
    except OSError:
        print("port %d already in use (server already running?)" % port, flush=True)
        return
    threading.Thread(target=warm, daemon=True).start()
    print("starting on 127.0.0.1:%d, loading model..." % port, flush=True)
    httpd.serve_forever()


def info():
    import torch, onnxruntime
    d = {"python": sys.version.split()[0], "torch": torch.__version__, "cuda_build": torch.version.cuda,
         "cuda_available": torch.cuda.is_available(), "onnxruntime": onnxruntime.__version__}
    if torch.cuda.is_available():
        d["gpu"] = torch.cuda.get_device_name(0)
        d["capability"] = "sm_%d%d" % torch.cuda.get_device_capability(0)
        d["arch_list"] = torch.cuda.get_arch_list()
    return d


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    t = sp.add_parser("tts"); t.add_argument("text"); t.add_argument("out"); t.add_argument("--voice"); t.add_argument("--cpu", action="store_true")
    t.add_argument("--engine", choices=["chatterbox", "qwen", "kitten"], default="chatterbox"); t.add_argument("--ref-text"); t.add_argument("--language")
    s = sp.add_parser("stt"); s.add_argument("wav")
    r = sp.add_parser("srt"); r.add_argument("wav"); r.add_argument("out")
    sp.add_parser("info")
    v = sp.add_parser("serve"); v.add_argument("--port", type=int); v.add_argument("--cpu", action="store_true")
    v.add_argument("--engine", choices=["chatterbox", "qwen", "kitten"], default="chatterbox")
    sp.add_parser("kitten-check")  # imports the Kitten add-on (no model load); used by setup-kitten.ps1
    sp.add_parser("qwen-check")  # imports the Qwen add-on from ai\\qwen-site (no model load); used by setup-qwen.ps1
    a = ap.parse_args()
    if a.cmd == "tts":
        print(tts(a.text, a.out, a.voice, a.cpu, a.engine, a.ref_text, a.language))
    elif a.cmd == "stt":
        print(stt(a.wav))
    elif a.cmd == "srt":
        n = srt(a.wav, a.out)
        print("%d cues -> %s" % (n, a.out))
    elif a.cmd == "serve":
        serve(a.port, a.cpu, a.engine)
    elif a.cmd == "kitten-check":
        use_kitten_overlay()
        import kittenml, kitten_text_processing
        from kittenml.kittentts2 import KittenTTS2  # imports s3gen: diffusers, s3tokenizer, omegaconf, librosa ... all from the main install
        assert os.path.abspath(kittenml.__file__).startswith(KITTEN_SITE), kittenml.__file__
        assert kitten_text_processing.normalize_text("It costs $5.") , "normalizer returned nothing"
        print("kittenml", kittenml.__version__, "ok, from kitten-site")
    elif a.cmd == "qwen-check":
        use_qwen_overlay()
        import transformers, qwen_tts
        assert transformers.__version__ == "4.57.3", transformers.__version__
        assert os.path.abspath(transformers.__file__).startswith(QWEN_SITE), transformers.__file__
        print("qwen-tts ok, transformers", transformers.__version__, "from qwen-site")
    else:
        for k, v in info().items():
            print(f"{k}: {v}")
