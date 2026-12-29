"""python -m unittest tools/test_speak.py  (needs tools/requirements.txt, but not the downloaded voice)"""
import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

import av
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import speak  # noqa: E402
import transcribe  # noqa: E402


def headers_only(path):
    """What the bot leaves when a player agreed and never said a word: the start of an Ogg file and no sound."""
    speak.save(path, tone(1))
    data = path.read_bytes()
    path.write_bytes(data[: data.index(b"OggS", data.index(b"OpusTags"))])


def tone(seconds, loud=0.3, hertz=300):
    return (loud * np.sin(2 * np.pi * hertz * np.arange(round(seconds * speak.RATE)) / speak.RATE)).astype(np.float32)


def quiet(seconds):
    return np.zeros(round(seconds * speak.RATE), np.float32)


class Speak(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.folder = Path(scratch.name)

    def test_words_are_respelled_whole_and_only_when_needed(self):
        self.assertEqual(speak.sounded("I have kitsune."), "I have kitsoonay.")
        self.assertEqual(speak.sounded("D.Va bomb, EMP. Temple."), "Deeva bomb, E M P. Temple.")

    def test_a_stretch_deep_in_a_recording_is_found_exactly(self):
        path = self.folder / "1.ogg"
        speak.save(path, np.concatenate([quiet(100), tone(2), quiet(20)]))
        sound = speak.cut(path, 99, 103)
        self.assertEqual(len(sound), 4 * speak.RATE)
        heard = np.flatnonzero(np.abs(sound) > 0.1) / speak.RATE
        self.assertAlmostEqual(heard[0], 1, delta=0.03)
        self.assertAlmostEqual(heard[-1], 3, delta=0.03)
        # Past the end is silence, not an error.
        self.assertEqual(speak.level(speak.cut(path, 500, 503)), 0)

    def test_quiet_and_loud_players_end_up_equally_loud(self):
        speak.save(self.folder / "1.ogg", tone(3, 0.02))
        speak.save(self.folder / "2.ogg", tone(3, 0.8, 440))
        tracks = [{"name": "Ant", "file": "1.ogg"}, {"name": "Bee", "file": "2.ogg"}, {"name": "Gone", "file": "3.ogg"}]
        for who in ("Ant", "Bee", None):
            sound = speak.clip(self.folder, tracks, {"voice": who, "from": 0.5, "to": 2.5})
            self.assertAlmostEqual(speak.level(sound), speak.LOUDNESS, delta=0.02)
        self.assertIsNone(speak.clip(self.folder, tracks, {"voice": "Gone", "from": 0.5, "to": 2.5}))
        self.assertIsNone(speak.clip(self.folder, tracks, {"voice": "Nobody", "from": 0.5, "to": 2.5}))

    def test_a_crowd_is_only_the_players_it_names(self):
        for n, hertz in enumerate((300, 900, 2000), 1):
            speak.save(self.folder / f"{n}.ogg", tone(3, 0.3, hertz))
        tracks = [{"name": name, "file": f"{n}.ogg"} for n, name in enumerate(("Ant", "Bee", "Cat"), 1)]

        def heard(part):
            sound = speak.clip(self.folder, tracks, {"voice": None, "from": 0.5, "to": 2.5, **part})
            if sound is None:
                return None
            strength = np.abs(np.fft.rfft(sound))
            return [hertz for hertz in (300, 900, 2000) if strength[hertz * 2] > strength.max() / 10]

        self.assertEqual(heard({}), [300, 900, 2000])
        self.assertEqual(heard({"voices": ["Ant", "Cat", "Gone"]}), [300, 2000])
        self.assertIsNone(heard({"voices": []}))

    def test_someone_who_never_spoke_does_not_stop_the_rest(self):
        headers_only(self.folder / "1.ogg")
        speak.save(self.folder / "2.ogg", tone(3))
        tracks = [{"name": "Ant", "file": "1.ogg"}, {"name": "Bee", "file": "2.ogg"}]
        self.assertIsNone(speak.clip(self.folder, tracks, {"voice": "Ant", "from": 0.5, "to": 2.5}))
        self.assertIsNotNone(speak.clip(self.folder, tracks, {"voice": None, "from": 0.5, "to": 2.5}))
        self.assertEqual(len(transcribe.hear(self.folder / "1.ogg")), 0)
        self.assertEqual(len(transcribe.hear(self.folder / "2.ogg", 60, 90)), 0)
        self.assertAlmostEqual(len(transcribe.hear(self.folder / "2.ogg", 1, 2)) / 16000, 1, places=2)

        class Model:
            def transcribe(self, *_args, **_more):
                raise AssertionError("There is nothing to write down.")

        lines = transcribe.write_down(Model(), [(1, "Ant", self.folder / "1.ogg")], "en", "", lambda *_a, **_k: None, 60, 90)
        self.assertEqual(lines, [{"name": "Ant", "segments": []}])

    def test_a_clip_nobody_can_hear_is_left_out_with_its_listen(self):
        said = []

        def say(text):
            said.append(text)
            return tone(1)

        script = [{"say": "Fight one. Listen."}, {"clip": 1}, {"say": "Fight two. Listen."}, {"clip": 0}, {"say": "Listen."}, {"clip": 0}, {"say": "Done."}]
        audio, times = speak.put_together(script, say, lambda c: tone(2) if c else None)
        self.assertEqual(said, ["Fight one. Listen.", "Fight two.", "Done."])
        self.assertEqual([t is None for t in times], [False, False, False, True, True, True, False])
        self.assertEqual(times[1], {"from": 1.35, "to": 3.35})
        self.assertAlmostEqual(times[-1]["to"], len(audio) / speak.RATE, places=2)

    def test_every_format_decodes_and_ogg_is_what_discord_plays(self):
        for kind in (".ogg", ".mp3", ".m4a"):
            path = self.folder / f"a{kind}"
            speak.save(path, tone(2))
            self.assertAlmostEqual(speak.level(speak.cut(path, 0.5, 1.5)), 0.3 / 2 ** 0.5, delta=0.03, msg=kind)
        with av.open(str(self.folder / "a.ogg")) as file:
            stream = file.streams.audio[0]
            self.assertEqual((stream.codec_context.name.replace("lib", ""), stream.rate), ("opus", 48000))
            lengths = [round(float(p.duration * p.time_base), 3) for p in file.demux(stream) if p.size and p.duration]
        self.assertEqual(set(lengths[:-1]), {0.02})

    def test_the_voice_is_kept_only_when_it_is_the_right_file(self):
        source, home = self.folder / "source", self.folder / "voice"
        source.mkdir()
        (source / "v.bin").write_bytes(b"voice")
        events, address = [], f"{source.as_uri()}/"

        def report(kind, **facts):
            events.append((kind, facts))

        right = {"v.bin": (5, hashlib.sha256(b"voice").hexdigest())}
        self.assertEqual(speak.fetch_voice(home, report, address, right)[0].read_bytes(), b"voice")
        self.assertEqual((events[-1][1]["done"], events[-1][1]["total"]), (5, 5))
        speak.fetch_voice(home, report, "file:///nowhere/", right)  # Already here, so nothing is downloaded.
        with self.assertRaisesRegex(SystemExit, "did not download properly"):
            speak.fetch_voice(self.folder / "b", report, address, {"v.bin": (5, "0" * 64)})
        with self.assertRaisesRegex(SystemExit, "internet connection"):
            speak.fetch_voice(self.folder / "c", report, "file:///nowhere/", right)
        self.assertEqual([p.name for f in "bc" for p in (self.folder / f).iterdir()], [])


if __name__ == "__main__":
    unittest.main()
