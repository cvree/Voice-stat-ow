#!/usr/bin/env python3
"""Turn a Craig multi-track recording into one transcript file for Fight Room.

    pip install -r tools/requirements.txt
    python tools/transcribe.py craig-recording.zip

Everything runs on this computer. The first run downloads the speech model.
Accepts Craig's zip, a folder of tracks, a session from the Discord bot, or the track files themselves.
"""
import argparse
import json
import os
import re
import sys
import tempfile
import threading
import zipfile
from pathlib import Path

AUDIO = {".flac", ".wav", ".ogg", ".oga", ".opus", ".aac", ".m4a", ".mp3"}
# Words Overwatch players say that a general speech model tends to miss.
# Written with punctuation because the model copies the style: full stops are what separate one callout from the next.
HOTWORDS = (
    "They used nano. Genji has blade, 80%. Start on Ana. When Rein swings, we go. Kiri, Lucio, Juno, Brig, Bap, Zen, Moira, Illari, Wuyang. "
    "Rein, Winston, Zarya, Sigma, Ram, Orisa, Hog, Mauga, Hazard, Doom, D.Va. Tracer, Cass, Sojourn, Ashe, Hanzo, Widow, "
    "Echo, Pharah, Reaper, Sombra, Vendetta, Venture, Freja, Mei, Torb. Beat, trans, shatter, grav, rally, kitsune, suzu, "
    "nade, lamp, window, pulse, visor, primal, flux, high noon, overclock, EMP. Okay, go in three."
)


def find_nvidia_libraries():
    """Windows does not look inside pip packages for the NVIDIA files, so point it there."""
    if sys.platform != "win32":
        return
    for folder in Path(sys.prefix, "Lib", "site-packages", "nvidia").glob("*/bin"):
        os.add_dll_directory(str(folder))
        os.environ["PATH"] = f"{folder}{os.pathsep}{os.environ['PATH']}"


def bot_session(folder):
    """The Discord bot writes session.json next to the tracks, with the real names and the start time."""
    session = json.loads((folder / "session.json").read_text(encoding="utf-8"))
    # A player can take their voice back while this runs, so a missing file is fine.
    return [(n, t["name"], folder / t["file"]) for n, t in enumerate(session["tracks"])], session["startedAt"]


def tracks_in(paths, scratch):
    """Yield (order, speaker, audio path). Craig names tracks like 1-blue_bee.flac."""
    found, started = [], None
    if len(paths) == 1 and Path(paths[0], "session.json").is_file():
        return bot_session(Path(paths[0]))
    for path in map(Path, paths):
        if path.suffix.lower() == ".zip":
            with zipfile.ZipFile(path) as archive:
                for n, item in enumerate(archive.infolist()):
                    name = Path(item.filename.replace("\\", "/")).name
                    if name.lower() == "info.txt":
                        text = archive.read(item).decode("utf-8", "replace")
                        match = re.search(r"Start time:\s*(\S+)", text)
                        started = match.group(1) if match else None
                    elif Path(name).suffix.lower() in AUDIO:
                        # Written under our own name, so nothing in the zip chooses where a file lands.
                        target = Path(scratch) / f"{len(found)}-{n}{Path(name).suffix.lower()}"
                        with archive.open(item) as source, open(target, "wb") as out:
                            while chunk := source.read(1 << 20):
                                out.write(chunk)
                        found.append((name, target))
        elif path.is_dir():
            found += [(p.name, p) for p in sorted(path.iterdir()) if p.suffix.lower() in AUDIO]
        elif path.suffix.lower() in AUDIO:
            found.append((path.name, path))
        else:
            sys.exit(f"{path} is not a zip, a folder or an audio file.")
    out = []
    for name, path in found:
        match = re.match(r"^(\d+)-(.+)$", Path(name).stem)
        out.append((int(match.group(1)) if match else 999, match.group(2) if match else Path(name).stem, path))
    return sorted(out, key=lambda t: (t[0], t[1])), started


def split_at_pauses(words, pause=0.7):
    """Whisper joins separate callouts into one long line. Break it wherever the player stopped talking."""
    line = []
    for word in words:
        if line and word.start - line[-1].end > pause:
            yield line
            line = []
        line.append(word)
    if line:
        yield line


class Report:
    """Says what is happening: one JSON object per line for the Discord bot, plain sentences for a person."""

    def __init__(self, as_json):
        self.as_json = as_json
        self.percent = -10

    def __call__(self, kind, **facts):
        if self.as_json:
            print(json.dumps({"type": kind, **facts}, ensure_ascii=False), flush=True)
        elif kind == "model" and facts["state"] == "download":
            if not facts["done"]:
                print(f"Downloading the speech model {facts['name']}. This happens once.", flush=True)
        elif kind == "model" and facts["state"] == "load":
            print(f"Speech model {facts['name']} on the {'graphics card' if facts['device'] == 'cuda' else 'processor'}", flush=True)
        elif kind == "voice":
            print(f"{facts['who']}: {sum(b - a for a, b in facts['blocks']):.0f} seconds of talking", flush=True)
        elif kind == "read" and facts["percent"] >= self.percent + 10:
            self.percent = facts["percent"]
            print(f"{self.percent}% written", flush=True)
        elif kind == "note":
            print(facts["text"], flush=True)


def fetch_model(name, report):
    """Download the speech model if it is not here yet, and say how far along it is."""
    import huggingface_hub
    from faster_whisper.utils import _MODELS, download_model

    if Path(name).is_dir():
        return name
    try:
        return download_model(name, local_files_only=True)
    except (huggingface_hub.errors.LocalEntryNotFoundError, FileNotFoundError):
        pass
    repo, total = _MODELS.get(name, name), 0
    try:
        files = huggingface_hub.HfApi().model_info(repo, files_metadata=True).siblings
        total = sum(f.size or 0 for f in files if f.rfilename.endswith((".bin", ".json", ".txt")))
    except Exception:  # Only the size is unknown then. The download below says what is wrong, if anything is.
        pass
    cache = Path(huggingface_hub.constants.HF_HUB_CACHE, f"models--{repo.replace('/', '--')}", "blobs")
    finished = threading.Event()

    def so_far():
        size = 0
        for path in cache.glob("*"):
            try:
                size += path.stat().st_size
            except OSError:  # Renamed between the listing and the look.
                pass
        return min(size, total) if total else size

    def watch():
        while not finished.wait(1):
            report("model", name=name, state="download", done=so_far(), total=total)

    report("model", name=name, state="download", done=0, total=total)
    threading.Thread(target=watch, daemon=True).start()
    try:
        return download_model(name)
    finally:
        finished.set()


def echoes(text, names):
    """In a quiet moment the model sometimes reads its hint back: three or more of the team's own words, in order."""
    def bare(s):
        return re.findall(r"[^\W_]+", s.lower())
    said = bare(text)
    return len(said) > 2 and f" {' '.join(said)}" in f" {' '.join(bare(names))}"


def lines_in(segment, names, zero=0.0):
    for words in split_at_pauses(segment.words or []):
        text = "".join(w.word for w in words).strip()
        if text and not echoes(text, names):
            yield {"start": round(zero + words[0].start, 2), "end": round(zero + words[-1].end, 2), "text": text}


def hear(path, start=0.0, stop=None):
    """One track as sound, or just a stretch of it. Someone who never spoke has a file with nothing in it."""
    import av
    import numpy as np
    from faster_whisper.audio import decode_audio

    try:
        audio = decode_audio(str(path))
    except (av.error.FFmpegError, IndexError):
        return np.zeros(0, np.float32)
    if start or stop is not None:
        audio = audio[int(start * 16000):None if stop is None else int(stop * 16000)].copy()
    return audio


def write_down(model, tracks, language, names, report, start=0.0, stop=None):
    """Transcribe every track. The one furthest behind always goes next, so the scrim is written from its start
    for the whole team instead of one player at a time. With start and stop, only that stretch is written, and
    every time is still a time in the whole recording."""
    from faster_whisper.vad import get_speech_timestamps

    voices = []
    for _, name, path in tracks:
        if not path.exists():
            continue
        report("listen", who=name)
        audio = hear(path, start, stop)
        blocks = [[round(start + b["start"] / 16000, 2), round(start + b["end"] / 16000, 2)] for b in (get_speech_timestamps(audio) if len(audio) else [])]
        report("voice", who=name, blocks=blocks, length=round(start + len(audio) / 16000, 2))
        voice = {"name": name, "blocks": blocks, "at": start, "lines": [], "segments": iter(())}
        if blocks:
            # Nothing is transcribed yet. Each step of this iterator does the next piece.
            voice["segments"], _info = model.transcribe(
                audio, language=language, vad_filter=True, word_timestamps=True,
                condition_on_previous_text=False, hotwords=f"{HOTWORDS} {names}".strip(),
            )
        voices.append(voice)

    total = sum(b - a for v in voices for a, b in v["blocks"])

    def read(voice):
        return sum(max(0.0, min(b, voice["at"]) - a) for a, b in voice["blocks"])

    waiting, turn = list(voices), None
    while waiting:
        voice = min(waiting, key=lambda v: v["at"])
        if voice is not turn:
            turn = voice
            report("turn", who=voice["name"])
        segment = next(voice["segments"], None)
        if segment is None:
            waiting.remove(voice)
            voice["at"] = float("inf")
        else:
            voice["at"] = max(voice["at"], start + segment.end)
            for line in lines_in(segment, names, start):
                voice["lines"].append(line)
                report("line", who=voice["name"], **line)
        done = sum(map(read, voices))
        report("read", who=voice["name"], at=None if segment is None else round(voice["at"], 2),
               percent=int(100 * done / total) if total else 100)
    return [{"name": v["name"], "segments": v["lines"]} for v in voices]


def main():
    parser = argparse.ArgumentParser(description="Transcribe a Craig recording on this computer.")
    parser.add_argument("recording", nargs="+", help="Craig zip, folder, or audio files")
    parser.add_argument("-o", "--out", default="comms.json")
    parser.add_argument("--model", default="large-v3-turbo", help="auto picks large-v3-turbo with an NVIDIA card and small without one")
    parser.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda"])
    parser.add_argument("--language", default="en")
    parser.add_argument("--words", default="", help="extra words your team uses, such as player names")
    parser.add_argument("--from", dest="start", type=float, default=0.0, help="first second to write down")
    parser.add_argument("--to", dest="stop", type=float, help="last second to write down")
    parser.add_argument("--progress", action="store_true", help="report every step as one JSON object per line")
    args = parser.parse_args()
    report = Report(args.progress)
    find_nvidia_libraries()
    try:
        import ctranslate2
        from faster_whisper import WhisperModel
    except ImportError:
        sys.exit("faster-whisper is missing. Run: pip install -r tools/requirements.txt")

    with tempfile.TemporaryDirectory() as scratch:
        tracks, started = tracks_in(args.recording, scratch)
        if not tracks:
            sys.exit("No audio tracks found.")
        device = args.device
        if device == "auto":
            device = "cuda" if ctranslate2.get_cuda_device_count() else "cpu"

        def write():
            name = args.model
            if name == "auto":
                name = "large-v3-turbo" if device == "cuda" else "small"
            folder = fetch_model(name, report)
            report("model", name=name, state="load", device=device)
            model = WhisperModel(folder, device=device, compute_type="auto")
            return name, write_down(model, tracks, args.language, args.words, report, max(0.0, args.start), args.stop)

        try:
            model_name, speakers = write()
        except RuntimeError as error:
            # A missing or mismatched NVIDIA library only shows up on first use.
            if device != "cuda" or args.device == "cuda":
                raise
            report("restart")
            report("note", text=f"The graphics card did not work ({error}). Using the processor instead.")
            device = "cpu"
            model_name, speakers = write()
    result = {"format": "voice-stat-comms", "version": 1, "startedAt": started, "model": model_name, "speakers": speakers}
    Path(args.out).write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    report("note", text=f"Wrote {args.out}. Drop it into Fight Room with the scrim log.")


if __name__ == "__main__":
    main()
