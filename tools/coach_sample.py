#!/usr/bin/env python3
"""Make the sound for the Coach page's made-up scrim. Every voice is generated.

    python tools/coach_sample.py --models bot/data/voice

Run it again whenever site/coach/coach.js changes what the coach says, or the page falls back to captions.
Writes site/coach/sample: coach.mp3 (with a game log), voice-only.mp3 (without one), and lines.mp3 (every quoted line).
"""
import argparse
import json
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import speak  # noqa: E402

VOICES = {"rook": ("am_onyx", "en-us"), "sable tooth": ("af_sky", "en-us"), "quill": ("bm_fable", "en-gb"), "mira_k": ("af_kore", "en-us"), "bell.ow": ("am_puck", "en-us")}
REPORTS = """
import { parseLog } from './site/room/log.js';
import { buildCharge } from './site/room/charge.js';
import { matchRoster } from './site/room/import.js';
import { demoLog, demoSegments, DEMO_LAG } from './site/room/demo.js';
import { coach } from './site/coach/coach.js';
const segments = demoSegments(), log = parseLog(demoLog());
const game = { log, charge: buildCharge(log), roster: matchRoster([...new Set(segments.map(s => s.speaker))], log), team: 'Harbor', offset: -DEMO_LAG };
console.log(JSON.stringify({ segments, coach: coach({ segments, game, map: 'Ilios' }), 'voice-only': coach({ segments, map: 'Ilios' }) }));
"""


def trimmed(audio, rate):
    import numpy as np

    loud = np.flatnonzero(np.abs(audio) > 0.01)
    return audio[max(0, loud[0] - rate // 50):loud[-1] + rate // 25] if len(loud) else audio


def main():
    import numpy as np
    from kokoro_onnx import Kokoro

    parser = argparse.ArgumentParser(description="Make the Coach page's example sound.")
    parser.add_argument("--models", type=Path, default=ROOT / "bot" / "data" / "voice")
    args = parser.parse_args()
    data = json.loads(subprocess.run(["node", "--input-type=module", "-e", REPORTS], cwd=ROOT, check=True, capture_output=True, text=True).stdout)
    out = ROOT / "site" / "coach" / "sample"
    out.mkdir(exist_ok=True)
    voice, rate = Kokoro(*map(str, speak.fetch_voice(args.models, speak.Report(False)))), speak.VOICE_RATE

    def said(who, text, seconds):
        """A line that fits the time it has in the scrim. Callouts are fast, so faster is fine."""
        speed = 1.15
        for _ in range(4):
            audio = trimmed(voice.create(speak.sounded(text), voice=VOICES[who][0], speed=speed, lang=VOICES[who][1])[0], rate)
            if len(audio) <= seconds * rate * 1.05 or speed >= 1.7:
                break
            speed = min(1.7, speed * len(audio) / (seconds * rate))
        return audio

    end = max(s["end"] for s in data["segments"]) + 5
    tracks = {who: np.zeros(int(end * rate), np.float32) for who in VOICES}
    lines, joined, at = [], [], 0.0
    for s in data["segments"]:
        audio = speak.even(said(s["speaker"], s["text"], s["end"] - s["start"])) * 0.9
        first = int(s["start"] * rate)
        room = tracks[s["speaker"]][first:first + len(audio)]
        room[:] = audio[:len(room)]
        whole = speak.finish(speak.resample(audio, rate))
        lines.append({"voice": s["speaker"], "from": round(s["start"], 2), "at": round(at, 2), "length": round(len(whole) / speak.RATE, 2)})
        joined += [whole, np.zeros(speak.RATE // 5, np.float32)]
        at += len(whole) / speak.RATE + 0.2
    speak.save(out / "lines.mp3", np.concatenate(joined))
    (out / "lines.json").write_text(json.dumps(lines), encoding="utf-8")

    with tempfile.TemporaryDirectory() as scratch:
        folder = Path(scratch)
        for n, (who, audio) in enumerate(tracks.items(), 1):
            with wave.open(str(folder / f"{n}.wav"), "wb") as file:
                file.setnchannels(1), file.setsampwidth(2), file.setframerate(rate)
                file.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
        session = {"startedAt": "2026-01-01T00:00:00Z", "tracks": [{"file": f"{n}.wav", "name": who} for n, who in enumerate(tracks, 1)]}
        (folder / "session.json").write_text(json.dumps(session), encoding="utf-8")
        for name in ("coach", "voice-only"):
            report = folder / f"{name}.json"
            report.write_text(json.dumps(data[name]), encoding="utf-8")
            subprocess.run([sys.executable, ROOT / "tools" / "speak.py", folder, "--script", report, "-o", out / f"{name}.mp3", "--models", args.models], check=True)
            # The page compares these words with its own report, so sound and captions can never disagree.
            times = out / f"{name}.times.json"
            words = [p.get("say") or p["clip"].get("text", "") for p in data[name]["script"]]
            times.write_text(json.dumps({"script": words, "parts": json.loads(times.read_text(encoding="utf-8"))}, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
