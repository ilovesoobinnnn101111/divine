import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from uploader import build_video_body, future_publish_time, save_token, validate_video


class UploaderTests(unittest.TestCase):
    def test_local_time_to_utc(self):
        now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.assertEqual(future_publish_time("2027-01-01T10:00:00-05:00", now),
                         "2027-01-01T15:00:00Z")
        for invalid in ["2025-01-01T15:00:00Z", "2027-01-01T15:00:00", "tomorrow"]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                future_publish_time(invalid, now)

    def test_private_default_and_explicit_privacy(self):
        self.assertEqual(build_video_body("Test")["status"], {"privacyStatus": "private"})
        self.assertEqual(build_video_body("Test", privacy="public")["status"],
                         {"privacyStatus": "public"})

    def test_future_schedule(self):
        body = build_video_body("Test", publish_at="2099-01-01T00:00:00Z")
        self.assertEqual(body["status"], {
            "privacyStatus": "private", "publishAt": "2099-01-01T00:00:00Z"})
        with self.assertRaises(ValueError):
            build_video_body("Test", privacy="public", publish_at="2099-01-01T00:00:00Z")

    def test_invalid_metadata(self):
        for name in ("", " ", "x" * 101, "<test>"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                build_video_body(name)
        with self.assertRaises(ValueError):
            build_video_body("Test", "é" * 2501)
        self.assertFalse(build_video_body("Test", made_for_kids=False)["status"]["selfDeclaredMadeForKids"])

    def test_video_validation_and_token_save(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            with self.assertRaises(ValueError):
                validate_video(folder / "missing.mp4")
            video = folder / "clip.mp4"
            video.touch()
            with self.assertRaises(ValueError):
                validate_video(video)
            video.write_bytes(b"test")
            self.assertEqual(validate_video(video), video)
            token = folder / "youtube_token.json"
            save_token(token, '{"sample": 1}')
            save_token(token, '{"sample": 2}')
            self.assertEqual(token.read_text(), '{"sample": 2}')
            self.assertEqual(sorted(p.name for p in folder.iterdir()), ["clip.mp4", "youtube_token.json"])


if __name__ == "__main__":
    unittest.main()
