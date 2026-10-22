"""Smoke tests: python3 -m unittest test_smoke -v"""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import soundfile as sf

import answers
import main
import pipeline
import segment
import store


def write(path: Path, signal: np.ndarray, sr: int = pipeline.SR) -> Path:
    sf.write(str(path), signal.astype(np.float32), sr)
    return path


class SegmentTests(unittest.TestCase):
    def test_close_runs_merge_into_one_event(self):
        scores = np.zeros(30)
        scores[5:7] = 0.9
        scores[9] = 0.9  # one-frame gap, well under the 0.96 s merge gap
        events = segment.frames_to_events(
            scores, threshold=0.3, label="Cough", duration=30.0, pad_s=0.0
        )
        self.assertEqual(len(events), 1)
        self.assertAlmostEqual(events[0]["start_s"], 5 * pipeline.HOP, places=2)

    def test_distant_runs_stay_separate(self):
        scores = np.zeros(60)
        scores[5:7] = 0.9
        scores[45:47] = 0.9
        events = segment.frames_to_events(
            scores, threshold=0.3, label="Cough", duration=60.0, pad_s=0.0
        )
        self.assertEqual(len(events), 2)

    def test_single_frame_spike_is_suppressed(self):
        # Documented trade-off: the 3-frame median filter drops one-frame
        # blips, which also means a sound shorter than ~1 s can be missed.
        scores = np.zeros(60)
        scores[5] = 1.0
        events = segment.frames_to_events(
            scores, threshold=0.3, label="Cough", duration=60.0, pad_s=0.0
        )
        self.assertEqual(events, [])

    def test_below_threshold_is_empty(self):
        scores = np.full(40, 0.29)
        self.assertEqual(
            segment.frames_to_events(scores, threshold=0.30, label="Cough"), []
        )

    def test_padding_is_clamped_to_the_recording(self):
        scores = np.zeros(10)
        scores[0] = 0.9
        events = segment.frames_to_events(
            scores, threshold=0.3, label="Cough", duration=1.0, pad_s=5.0
        )
        self.assertEqual(len(events), 1)
        self.assertGreaterEqual(events[0]["start_s"], 0.0)
        self.assertLessEqual(events[0]["end_s"], 1.0)


class PipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.dir = Path(cls.tmp.name)
        cls.silence = write(cls.dir / "silence.wav", np.zeros(pipeline.SR * 6))
        rng = np.random.default_rng(0)
        cls.quiet = write(cls.dir / "quiet.wav", rng.normal(0, 1e-4, pipeline.SR * 6))

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_silence_yields_no_events(self):
        analysis = pipeline.analyse(self.silence)
        self.assertEqual(analysis["duration_s"], 6.0)
        self.assertEqual(segment.build_events(analysis), [])

    def test_near_silent_noise_is_gated_out(self):
        # Before the RMS gate this produced an "other" event on hiss alone.
        analysis = pipeline.analyse(self.quiet)
        self.assertEqual(segment.build_events(analysis), [])

    def test_scores_and_peaks_line_up(self):
        analysis = pipeline.analyse(self.quiet)
        frames = len(analysis["tracks"]["Cough"])
        self.assertEqual(len(analysis["rms"]), frames)
        self.assertEqual(len(analysis["other"]), frames)
        expected_peaks = round(6.0 / analysis["peak_step_s"])
        self.assertAlmostEqual(len(analysis["peaks"]), expected_peaks, delta=2)

    def test_class_map_has_every_lane(self):
        classes = pipeline.load_classes()
        self.assertEqual(len(classes), 521)
        for lane in pipeline.INTEREST:
            self.assertIn(lane, classes)


class StoreAndAnswerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.saved = (store.DATA, store.CLIPS, store.UPLOADS, store.DB_PATH)
        store.DATA = root
        store.CLIPS = root / "clips"
        store.UPLOADS = root / "uploads"
        store.DB_PATH = root / "test.db"

    def tearDown(self):
        store.DATA, store.CLIPS, store.UPLOADS, store.DB_PATH = self.saved
        self.tmp.cleanup()

    def test_case_round_trip(self):
        store.create_case("abcd1234", "night.wav")
        event = {
            "id": "evt_0001", "label": "Cough", "start_s": 1.0, "end_s": 2.0,
            "peak": 0.81, "mean": 0.64, "threshold": 0.3,
            "clip": "abcd1234_evt_0001.wav", "frames": [0.6, 0.81], "detail": None,
        }
        store.finish_case("abcd1234", 3600.0, [0.1, 0.2], 0.1, [event], {"Cough": 0.3})
        case = store.get_case("abcd1234")
        self.assertEqual(case["status"], "done")
        self.assertEqual(case["duration_s"], 3600.0)
        self.assertEqual(len(case["events"]), 1)
        self.assertEqual(case["events"][0]["frames"], [0.6, 0.81])
        self.assertEqual(json.loads(json.dumps(case["peaks"])), [0.1, 0.2])

    def test_review_is_attached_to_the_event(self):
        store.create_case("abcd1235", "night.wav")
        store.finish_case("abcd1235", 10.0, [], 0.1, [], {})
        store.add_review("abcd1235", "evt_0001", "disagree", "it was a door")
        reviews = store.get_case("abcd1235")["reviews"]
        self.assertEqual(len(reviews), 1)
        self.assertEqual(reviews[0]["verdict"], "disagree")

    def test_dashboard_bootstrap_waits_for_a_patient_choice(self):
        store.create_patient("p001", "P-001", village="Hosur")
        store.create_case("abcd1236", "night.wav", patient_id="p001",
                          recorded_on="2026-10-20")
        store.finish_case("abcd1236", 10.0, [], 0.1, [], {})

        boot = main.dashboard_bootstrap(None)
        self.assertEqual(boot["patients"][0]["id"], "p001")
        self.assertIsNone(boot["caseData"])
        self.assertIsNone(boot["patient"])

        # A deep link still opens its night without a separate choice.
        linked = main.dashboard_bootstrap("abcd1236")
        self.assertEqual(linked["caseData"]["id"], "abcd1236")
        self.assertEqual(linked["patient"]["patient"]["id"], "p001")

    def test_explanation_quotes_the_stored_numbers(self):
        event = {
            "id": "evt_0007", "label": "Cough", "start_s": 12.0, "end_s": 13.5,
            "peak": 0.83, "mean": 0.7, "threshold": 0.3,
            "clip": "x.wav", "frames": [0.7, 0.83], "detail": None,
        }
        result = answers.explain(event, {"filename": "night.wav"})
        self.assertIn("0.83", result["headline"])
        self.assertEqual(result["evidence"]["event_id"], "evt_0007")
        self.assertTrue(result["unvalidated"])
        self.assertTrue(all(p["status"] == "unvalidated" for p in result["possible"]))
        for label in answers.LABELS:
            self.assertIn("observed", answers.LABELS[label])


class VoiceConfigTests(unittest.TestCase):
    def config(self, **env):
        clean = {"ELEVENLABS_AGENT_ID": "", "ELEVENLABS_API_KEY": "",
                 "ELEVENLABS_PUBLIC_AGENT": ""}
        clean.update(env)
        with mock.patch.dict(os.environ, clean):
            return main.voice_config()

    def test_no_agent_is_not_configured(self):
        result = self.config()
        self.assertFalse(result["configured"])
        self.assertEqual(result["mode"], "none")

    def test_public_agent_exposes_only_the_agent_id(self):
        result = self.config(ELEVENLABS_AGENT_ID="agent_x", ELEVENLABS_PUBLIC_AGENT="1")
        self.assertTrue(result["configured"])
        self.assertEqual(result["mode"], "public")
        self.assertEqual(result["agent_id"], "agent_x")
        self.assertNotIn("key", json.dumps(result).lower())

    def test_api_key_selects_the_token_mode(self):
        result = self.config(ELEVENLABS_AGENT_ID="agent_x", ELEVENLABS_API_KEY="sk_secret")
        self.assertEqual(result["mode"], "token")
        self.assertNotIn("sk_secret", json.dumps(result))

    def test_private_agent_without_key_is_not_configured(self):
        result = self.config(ELEVENLABS_AGENT_ID="agent_x")
        self.assertFalse(result["configured"])
        self.assertIn("API key", result["reason"])

    def test_token_request_sends_the_key_in_a_header(self):
        class Response:
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def read(self):
                return b'{"token": "tok_123"}'

        with mock.patch.object(main.urllib.request, "urlopen", return_value=Response()) as call:
            token = main.voice_conversation_token("agent_x", "sk_secret")
        self.assertEqual(token, "tok_123")
        request = call.call_args.args[0]
        self.assertIn("agent_id=agent_x", request.full_url)
        self.assertEqual(request.get_header("Xi-api-key"), "sk_secret")

    def test_voice_sessions_are_rate_limited(self):
        main.VOICE_HITS.clear()
        results = [main.voice_rate_limited("127.0.0.1") for _ in range(7)]
        self.assertEqual(results, [False] * 6 + [True])
        main.VOICE_HITS.clear()


if __name__ == "__main__":
    unittest.main()
