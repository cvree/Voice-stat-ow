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
import zipfile
from pathlib import Path

AUDIO = {".flac", ".wav", ".ogg", ".oga", ".opus", ".aac", ".m4a", ".mp3"}
# Words Overwatch players say that a general speech model tends to miss.
# Written with punctuation because the model copies the style: full stops are what separate one callout from the next.
HOTWORDS = (
    "They used nano. Genji has blade, 80%. Kiri, Lucio, Juno, Brig, Bap, Zen, Moira, Illari, Wuyang. "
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


def main():
    parser = argparse.ArgumentParser(description="Transcribe a Craig recording on this computer.")
    parser.add_argument("recording", nargs="+", help="Craig zip, folder, or audio files")
    parser.add_argument("-o", "--out", default="comms.json")
    parser.add_argument("--model", default="large-v3-turbo", help="auto picks large-v3-turbo with an NVIDIA card and small without one")
    parser.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda"])
    parser.add_argument("--language", default="en")
    parser.add_argument("--words", default="", help="extra words your team uses, such as player names")
    args = parser.parse_args()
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

        def load():
            name = args.model
            if name == "auto":
                name = "large-v3-turbo" if device == "cuda" else "small"
            print(f"Speech model {name} on the {'graphics card' if device == 'cuda' else 'processor'}", flush=True)
            return name, WhisperModel(name, device=device, compute_type="auto")

        def lines_from(path):
            segments, _info = model.transcribe(
                str(path), language=args.language, vad_filter=True, word_timestamps=True,
                condition_on_previous_text=False, hotwords=f"{HOTWORDS} {args.words}".strip(),
            )
            lines = []
            for segment in segments:
                for words in split_at_pauses(segment.words or []):
                    text = "".join(w.word for w in words).strip()
                    if text:
                        lines.append({"start": round(words[0].start, 2), "end": round(words[-1].end, 2), "text": text})
            return lines

        model_name, model = load()
        speakers = []
        for _, name, path in tracks:
            if not path.exists():
                continue
            print(f"{name}...", end=" ", flush=True)
            try:
                lines = lines_from(path)
            except RuntimeError as error:
                # A missing or mismatched NVIDIA library only shows up here, on first use.
                if device != "cuda" or args.device == "cuda":
                    raise
                print(f"\nThe graphics card did not work ({error}). Using the processor instead.", flush=True)
                device = "cpu"
                model_name, model = load()
                lines = lines_from(path)
            print(f"{len(lines)} lines", flush=True)
            speakers.append({"name": name, "segments": lines})
    result = {"format": "voice-stat-comms", "version": 1, "startedAt": started, "model": model_name, "speakers": speakers}
    Path(args.out).write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {args.out}. Drop it into Fight Room with the scrim log.")


if __name__ == "__main__":
    main()
