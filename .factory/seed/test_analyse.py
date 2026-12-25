import json

import numpy as np
import pytest

from fixture import make_track
from fm.analyse import analyse, choose_bpm

TRUE_BPM, FIRST = 100.0, 0.37
KICKS = FIRST + np.arange(50) * 60 / TRUE_BPM


def _near(beats, times, tol=0.02):
    beats = np.asarray(beats)
    return all(np.min(np.abs(beats - t)) < tol for t in times)


def test_measures_bpm_first_beat_and_loudness(tmp_path):
    m = analyse(make_track(tmp_path, "t", bpm=TRUE_BPM, first_beat_s=FIRST))
    assert m["bpm"] == pytest.approx(TRUE_BPM, rel=0.01)
    assert m["first_beat_s"] == pytest.approx(FIRST, abs=0.005)  # 5 ms: 0.08 of a cycle at 16.7 Hz
    assert m["duration_s"] == pytest.approx(30.0, abs=0.01) and m["sample_rate"] == 48_000
    assert -30 < m["lufs"] < -5
    assert _near(m["beats_s"], KICKS[KICKS < 29.5])
    on_disk = json.loads((tmp_path / "t.json").read_text())
    assert on_disk["bpm"] == m["bpm"] and on_disk["title"] == "test 100 BPM"  # merged, the asked fields kept


def test_sidecar_is_created_when_absent(tmp_path):
    flac = make_track(tmp_path, "bare", seconds=10)
    (tmp_path / "bare.json").unlink()
    m = analyse(flac)
    assert m["id"] == "bare" and "bpm" in json.loads((tmp_path / "bare.json").read_text())


@pytest.mark.parametrize(("tracked", "asked", "chosen"), [
    (100, None, 100), (100, 100, 100), (100, 200, 200), (100, 50, 50), (100, 150, 100), (100, 205, 200),
    (200, 100, 100), (100, 230, 100),
])
def test_choose_bpm(tracked, asked, chosen):
    assert choose_bpm(tracked, asked) == chosen


def test_octave_up_when_asked_double(tmp_path):
    """Asked 200, the audio has a kick at 100: the tracker hears 100; the asked octave wins and the grid doubles —
    every kick stays a beat (the phase is kept) and the off-beats are added between them."""
    m = analyse(make_track(tmp_path, "t", bpm=TRUE_BPM, first_beat_s=FIRST, sidecar={"bpm_asked": 200}))
    assert m["bpm"] == pytest.approx(200, rel=0.01)
    assert m["bpm_tracked"] == pytest.approx(100, rel=0.02)
    assert m["first_beat_s"] == pytest.approx(FIRST, abs=0.005)
    assert np.median(np.diff(m["beats_s"])) == pytest.approx(0.3, abs=0.005)
    assert _near(m["beats_s"], KICKS[KICKS < 29.5])
    assert _near(m["beats_s"], (KICKS + 0.3)[KICKS < 29], tol=0.005)  # the off-beats on the grid, not ~15 ms off


def test_octave_down_when_asked_half(tmp_path):
    m = analyse(make_track(tmp_path, "t", bpm=TRUE_BPM, first_beat_s=FIRST, sidecar={"bpm_asked": 50}))
    assert m["bpm"] == pytest.approx(50, rel=0.01)
    assert np.median(np.diff(m["beats_s"])) == pytest.approx(1.2, abs=0.01)
    assert _near(KICKS, m["beats_s"])  # every beat kept is a kick


@pytest.mark.parametrize(("bpm", "first"), [(120.0, 0.11), (87.0, 0.52), (72.0, 1.3)])
def test_other_tempi(tmp_path, bpm, first):
    m = analyse(make_track(tmp_path, "t", bpm=bpm, first_beat_s=first))
    assert m["bpm"] == pytest.approx(bpm, rel=0.01)
    assert m["first_beat_s"] == pytest.approx(first, abs=0.005)


def test_unrelated_ask_leaves_the_measurement(tmp_path):
    m = analyse(make_track(tmp_path, "t", bpm=TRUE_BPM, first_beat_s=FIRST, sidecar={"bpm_asked": 150}))
    assert m["bpm"] == pytest.approx(TRUE_BPM, rel=0.01)


def test_five_minutes_hold_the_grid(tmp_path):
    """A full-length track: the tracker's small tempo error must not add up along 600 beats."""
    m = analyse(make_track(tmp_path, "t", bpm=120.0, first_beat_s=0.21, seconds=300, sidecar={"bpm_asked": 120}))
    assert m["bpm"] == pytest.approx(120.0, rel=1e-4)  # 0.01 %: < 30 ms of drift at the end
    assert m["first_beat_s"] == pytest.approx(0.21, abs=0.005)
    assert m["beat_fit_ms"] < 5
