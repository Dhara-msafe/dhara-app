"""The "no speech" log line must tell a silent mic from sound without words."""
import array
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from services.google_stt import describe_pcm  # noqa: E402


def test_silent_and_loud_clips_read_differently():
    assert describe_pcm(b"\0\0" * 32000) == "2.0 s, peak digital silence"
    assert describe_pcm(array.array("h", [0, -32768] * 8000).tobytes()) == "1.0 s, peak 0 dB"
    assert describe_pcm(b"") == "0.0 s, peak digital silence"
