#!/usr/bin/env python3
"""Say a coach report out loud, with the players' own voices cut in.

    python tools/speak.py bot/data/sessions/20260101-180000 --script coach-1.json -o coach-1.ogg

Everything runs on this computer. The first run downloads the voice (120 MB) once.
Next to the sound it writes coach-1.times.json: when each part of the script starts and ends.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

RATE = 48000
VOICE_RATE = 24000
GAP = 0.35
LOUDNESS = 0.1  # Average level of the parts where someone is talking (-20 dB).
SILENT = 0.0015  # Quieter than this (-56 dB) and there is nothing to hear.
MOST_GAIN = 20.0

HOME = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
FILES = {
    "kokoro-v1.0.int8.onnx": (92361271, "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb"),
    "voices-v1.0.bin": (28214398, "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"),
}

# Words the voice reads wrong, spelled the way they sound.
SOUNDS = {
    "d.va": "Deeva", "dva": "Deeva", "kitsune": "kitsoonay", "emp": "E M P", "soj": "Soje", "wuyang": "Woo yahng", "freja": "Fraya",
    "genji": "Ghenji", "hanzo": "Hahnzo", "symmetra": "Suh-metra", "sym": "Sim", "emre": "Emray", "shion": "Shee-on", "ramattra": "Rahmahtra",
    "anran": "Ahnran", "zenyatta": "Zenyahta", "jq": "J Q", "ults": "ultz",
}
SOUND = re.compile(r"(?<![\w.])(" + "|".join(sorted(map(re.escape, SOUNDS), key=len, reverse=True)) + r")(?!\w)", re.IGNORECASE)


def sounded(text):
    return SOUND.sub(lambda m: SOUNDS[m.group(1).lower()], text)


class Report:
    """One JSON object per line for the bot, plain sentences for a person."""

    def __init__(self, as_json):
        self.as_json, self.last = as_json, ""

    def __call__(self, kind, **facts):
        if self.as_json:
            print(json.dumps({"type": kind, **facts}, ensure_ascii=False), flush=True)
        elif kind == "model" and self.last != "model":
            print("Downloading the coach's voice. This happens once.", flush=True)
        elif kind == "note":
            print(facts["text"], flush=True)
        self.last = kind


def fetch_voice(folder, report, home=HOME, files=FILES):
    """Download the voice if it is not here yet. A file counts only when it is exactly the one we expect."""
    folder.mkdir(parents=True, exist_ok=True)
    missing = {n: f for n, f in files.items() if not (folder / n).is_file() or (folder / n).stat().st_size != f[0]}
    total, done = sum(size for size, _ in missing.values()), 0
    for name, (size, digest) in missing.items():
        part, check, shown = folder / f"{name}.part", hashlib.sha256(), 0
        try:
            with urllib.request.urlopen(home + name, timeout=30) as source, open(part, "wb") as out:
                while chunk := source.read(1 << 18):
                    out.write(chunk)
                    check.update(chunk)
                    done += len(chunk)
                    if done - shown > 2_000_000 or done == total:
                        shown = done
                        report("model", name="coach voice", state="download", done=done, total=total)
        except OSError as error:  # Covers every network error urllib raises.
            part.unlink(missing_ok=True)
            sys.exit(f"Could not download the coach's voice. Check your internet connection and try again. ({error})")
        if check.hexdigest() != digest:
            part.unlink(missing_ok=True)
            sys.exit("The coach's voice did not download properly. Try again.")
        os.replace(part, folder / name)
    return [folder / name for name in files]


def resample(audio, rate, to=RATE):
    import av
    import numpy as np

    if rate == to or not len(audio):
        return audio.astype(np.float32)
    frame = av.AudioFrame.from_ndarray(audio.astype(np.float32)[None], format="fltp", layout="mono")
    frame.sample_rate = rate
    changer = av.AudioResampler(format="fltp", layout="mono", rate=to)
    return np.concatenate([f.to_ndarray()[0] for f in [*changer.resample(frame), *changer.resample(None)]])


def cut(path, start, end):
    """One stretch of a recording, without reading the rest of it. An hour-long track stays on the disk."""
    import av
    import numpy as np

    out = np.zeros(max(0, round((end - start) * RATE)), np.float32)

    def place(data, rate, at):
        data = resample(data, rate)
        first = round((at - start) * RATE)
        a, b = max(0, first), min(len(out), first + len(data))
        if b > a:
            out[a:b] = data[a - first:b - first]

    with av.open(str(path)) as source:
        stream = source.streams.audio[0]
        # A second early, so the decoder has settled by the time it matters.
        if start > 2:
            source.seek(int((start - 1) / stream.time_base), stream=stream)
        mono, held, begins = None, [], 0.0
        for frame in source.decode(stream):
            at = float(frame.time or 0)
            if at >= end:
                break
            if at + frame.samples / frame.sample_rate <= start:
                continue
            mono = mono or av.AudioResampler(format="fltp", layout="mono", rate=frame.sample_rate)
            if not held:
                begins = at
            held += [f.to_ndarray()[0] for f in mono.resample(frame)]
            rate = frame.sample_rate
        if held:
            place(np.concatenate(held), rate, begins)
    return out


def level(audio):
    """How loud the talking is. Pauses do not count, or a line with a long pause would be turned up too far."""
    import numpy as np

    size = RATE // 50
    if len(audio) < size:
        return 0.0
    blocks = np.sqrt(np.mean(audio[: len(audio) // size * size].reshape(-1, size) ** 2, axis=1))
    return float(np.sqrt(np.mean(blocks[blocks >= blocks.max() * 0.2] ** 2))) if blocks.max() else 0.0


def even(audio):
    """Same loudness for everyone, quiet microphone or not. None when there is nothing to hear."""
    now = level(audio)
    return None if now < SILENT else audio * min(MOST_GAIN, LOUDNESS / now)


def finish(audio, fade=0.02):
    """Round off peaks and fade both ends so nothing clicks."""
    import numpy as np

    loud = np.abs(audio) > 0.7
    audio = audio.copy()
    audio[loud] = np.sign(audio[loud]) * (0.7 + 0.25 * np.tanh((np.abs(audio[loud]) - 0.7) / 0.25))
    size = min(len(audio) // 2, round(fade * RATE))
    if size:
        ramp = np.linspace(0, 1, size, dtype=np.float32)
        audio[:size] *= ramp
        audio[-size:] *= ramp[::-1]
    return audio


def clip(folder, tracks, part):
    """A player's own voice, or several at once: the ones in "voices", or everybody when it names nobody.
    None when it cannot be heard."""
    import av

    start, end = max(0.0, float(part["from"])), float(part["to"])
    if not 0 < end - start < 60:
        return None
    voices = []
    for track in tracks:
        if part.get("voice") is not None and track["name"] != part["voice"]:
            continue
        if part.get("voice") is None and part.get("voices") is not None and track["name"] not in part["voices"]:
            continue
        try:
            sound = even(cut(folder / track["file"], start, end))
        except (OSError, IndexError, av.error.FFmpegError):  # Taken back, deleted by age, empty, or cut off mid-write.
            continue
        if sound is not None:
            voices.append(sound)
    return finish(sum(voices) / len(voices) ** 0.5) if voices else None


def put_together(script, say, hear, gap=GAP):
    """Join the parts in order. Returns the sound and [{from, to}] per part, None for a part that was left out."""
    import numpy as np

    clips = [hear(p["clip"]) if "clip" in p else None for p in script]
    sounds, times, at = [], [], 0.0
    for n, part in enumerate(script):
        sound = clips[n]
        if "say" in part:
            text = part["say"]
            # "Listen." makes no sense when there is nothing to listen to.
            if n + 1 < len(script) and "clip" in script[n + 1] and clips[n + 1] is None:
                text = re.sub(r"\s*\bListen\.\s*$", "", text)
            sound = say(text) if re.search(r"\w", text) else None
        if sound is None:
            times.append(None)
            continue
        if sounds:
            sounds.append(np.zeros(round(gap * RATE), np.float32))
            at += len(sounds[-1]) / RATE
        sounds.append(sound)
        times.append({"from": round(at, 2), "to": round(at + len(sound) / RATE, 2)})
        at += len(sound) / RATE
    return np.concatenate(sounds) if sounds else np.zeros(0, np.float32), times


def save(path, audio):
    """Discord plays an Ogg Opus file as it is: 48 kHz, 20 ms packets."""
    import av

    codec, rate, options = {
        ".ogg": ("libopus", 64000, {"frame_duration": "20", "application": "audio"}),
        ".mp3": ("libmp3lame", 64000, {}),
        ".m4a": ("aac", 80000, {"movflags": "faststart"}),
    }[path.suffix.lower()]
    part = path.with_name(f"{path.stem}.part{path.suffix}")
    opened = {"movflags": options.pop("movflags")} if "movflags" in options else {}
    with av.open(str(part), "w", options=opened) as out:
        stream = out.add_stream(codec, rate=RATE, layout="mono", options=options)
        stream.bit_rate = rate
        changer = av.AudioResampler(format=stream.format.name, layout="mono", rate=RATE)
        for n in range(0, len(audio), RATE):
            frame = av.AudioFrame.from_ndarray(audio[n:n + RATE][None].copy(order="C"), format="fltp", layout="mono")
            frame.sample_rate, frame.pts = RATE, n
            for ready in changer.resample(frame):
                out.mux(stream.encode(ready))
        out.mux(stream.encode(None))
    os.replace(part, path)


def main():
    parser = argparse.ArgumentParser(description="Say a coach report out loud on this computer.")
    parser.add_argument("session", type=Path, help="folder with session.json and the voice tracks")
    parser.add_argument("--script", type=Path, required=True, help="coach report, or just its script")
    parser.add_argument("-o", "--out", type=Path, required=True, help=".ogg, .mp3 or .m4a")
    parser.add_argument("--voice", default="am_michael")
    parser.add_argument("--speed", type=float, default=1.05)
    parser.add_argument("--models", type=Path, default=Path(__file__).resolve().parent.parent / "bot" / "data" / "voice")
    parser.add_argument("--progress", action="store_true", help="report every step as one JSON object per line")
    args = parser.parse_args()
    if args.out.suffix.lower() not in (".ogg", ".mp3", ".m4a"):
        sys.exit("The sound file must end in .ogg, .mp3 or .m4a.")
    try:
        import av  # noqa: F401
        from kokoro_onnx import Kokoro
    except ImportError:
        sys.exit("The coach's voice is not installed. Run: pip install -r tools/requirements.txt")
    report = Report(args.progress)
    script = json.loads(args.script.read_text(encoding="utf-8"))
    script = script["script"] if isinstance(script, dict) else script
    session = args.session / "session.json"
    tracks = json.loads(session.read_text(encoding="utf-8"))["tracks"] if session.is_file() else []
    voice = Kokoro(*map(str, fetch_voice(args.models, report)))
    if args.voice not in voice.get_voices():
        sys.exit(f"There is no voice called {args.voice}. Try am_michael, am_fenrir, bm_george or af_heart.")
    total, done = sum("say" in p for p in script), 0

    def say(text):
        nonlocal done
        audio, rate = voice.create(sounded(text), voice=args.voice, speed=args.speed, lang="en-gb" if args.voice[0] == "b" else "en-us")
        done += 1
        report("speak", done=done, total=total)
        sound = even(resample(audio, rate))
        return None if sound is None else finish(sound)

    audio, times = put_together(script, say, lambda part: clip(args.session, tracks, part))
    if not len(audio):
        sys.exit("The report has nothing to say.")
    save(args.out, audio)
    args.out.with_suffix(".times.json").write_text(json.dumps(times), encoding="utf-8")
    report("spoken", seconds=round(len(audio) / RATE, 2))
    report("note", text=f"Wrote {args.out}, {len(audio) / RATE:.0f} seconds.")


if __name__ == "__main__":
    main()
