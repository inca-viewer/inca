"""Zonos voice server for Inca: ZONOS3-Mini (Zyphra, Apache-2.0), 127.0.0.1 only, port 8007.

Started hidden by app\lib\zonos.js as  ai\ai-env.bat ai\zonos.py  once models\zonos3-mini is downloaded.
Runs on the shared voice-tools Python (torch, transformers, soundfile), so nothing new is installed.
POST /tts {"text", "voice"} -> 44.1 kHz wav. voice = a reference clip (data\voices\*.mp3), cloned through
the model's speaker embedding. [tags] from the Emotion list are dropped: ZONOS3-Mini reads them as words.
"""
import io, json, os, re, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

AI_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_DIR = os.path.join(os.path.dirname(AI_DIR), "models", "zonos3-mini")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8007
for k, v in {"HF_HOME": os.path.join(AI_DIR, "cache", "huggingface"), "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1"}.items():
    os.environ.setdefault(k, v)

import soundfile as sf
import torch
from transformers import AutoModel
from transformers.utils import logging

logging.disable_progress_bar()  # keeps data\temp\zonos.log short

cuda = torch.cuda.is_available()
model = AutoModel.from_pretrained(MODEL_DIR, trust_remote_code=True, dtype=torch.bfloat16 if cuda else torch.float32)
model = model.to("cuda" if cuda else "cpu").eval()
lock = threading.Lock()
voices = {}  # clip path -> (mtime, speaker embedding)


def embedding(path):
    t = os.path.getmtime(path)
    if path not in voices or voices[path][0] != t:
        try:
            wav, sr = sf.read(path, dtype="float32", always_2d=True)
            wav = wav.T
        except Exception:  # an mp3 libsndfile cannot open
            import librosa

            wav, sr = librosa.load(path, sr=None, mono=True)
        voices[path] = (t, model.embed_speaker(wav[..., : sr * 60], sr))
    return voices[path][1]


def synth(text, voice):
    text = re.sub(r"\[[^\]]*\]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    with lock, torch.inference_mode():
        if voice and os.path.isfile(voice):
            out = model.generate(text, speaker_embedding=embedding(voice))
        else:
            out = model.generate(text, voice="Savannah")
    buf = io.BytesIO()
    sf.write(buf, out.waveform.float().cpu().numpy(), out.sampling_rate, format="WAV")
    return buf.getvalue()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.send(200, b"zonos ok")

    def do_POST(self):
        if self.path != "/tts":
            return self.send(404, b"no")
        try:
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            if not str(data.get("text") or "").strip():
                return self.send(400, b"text is required")
            self.send(200, synth(str(data["text"]), data.get("voice")), "audio/wav")
        except Exception as e:
            print("tts failed:", repr(e), flush=True)
            self.send(500, str(e).encode("utf-8", "replace"))


if __name__ == "__main__":
    synth("Ready.", None)  # warm up before the port opens, so the first request is fast
    print("zonos ready on port %d (%s)" % (PORT, "cuda" if cuda else "cpu"), flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
