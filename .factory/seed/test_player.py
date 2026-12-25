"""The modulation itself, in a real browser: the page's own chain rendered through an OfflineAudioContext.

The fixture's sidecar states the true grid (100 BPM, first beat 0.37 s), so this tests the player alone. The chain
multiplies each sample by its gain, so the gain is read back exactly: per 1 ms block, g = Σ mod·dry / Σ dry², with
dry the same render bypassed. The fixture's pad keeps dry non-zero everywhere.

The phase contract: the gain is at its maximum (1) on every beat — g(t) ≈ 1 − d/2 + (d/2)·cos(2π·rate·(t − t_beat)).
"""

import base64
import json

import numpy as np
import pytest

from fixture import make_track
from fm.analyse import analyse

BPM, FIRST, SR = 100.0, 0.37, 48_000
BLOCK = 48  # 1 ms


@pytest.fixture(scope="module")
def page(tmp_path_factory):
    import threading

    from playwright.sync_api import sync_playwright

    import conftest
    from fm.serve import make_server

    library = tmp_path_factory.mktemp("library")
    make_track(library, "t100", bpm=BPM, first_beat_s=FIRST, seconds=20,
               sidecar={"bpm": BPM, "first_beat_s": FIRST, "lufs": -16.0})
    analyse(make_track(library, "measured", bpm=BPM, first_beat_s=FIRST, seconds=20))
    server = make_server(library, conftest.PLAYER, 0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        pg = browser.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("requestfailed", lambda r: errors.append(f"request failed {r.url}"))
        pg.goto(f"http://127.0.0.1:{server.server_address[1]}/")
        pg.wait_for_function("window.fm && window.fm.player.cfg")
        yield pg
        assert not errors, errors
        browser.close()
    server.shutdown()
    server.server_close()


def render(page, track="t100", **opts):
    r = page.evaluate("o => window.fm.renderOffline(o)", {"id": track, "seconds": 12, **opts})
    r["x"] = np.frombuffer(base64.b64decode(r["data"]), dtype=np.float32).astype(np.float64)
    return r


def gain(mod, dry):
    n = len(dry) // BLOCK * BLOCK
    m, d = mod[:n].reshape(-1, BLOCK), dry[:n].reshape(-1, BLOCK)
    energy = (d * d).sum(1)
    g = (m * d).sum(1) / np.where(energy > 0, energy, 1)
    t = (np.arange(len(g)) + 0.5) * BLOCK / SR
    return t, g


def peak_hz(t, g, lo=1.0, hi=100.0):
    fs = 1 / (t[1] - t[0])
    x = (g - g.mean()) * np.hanning(len(g))
    spec = np.abs(np.fft.rfft(x, 16 * len(x)))
    f = np.fft.rfftfreq(16 * len(x), 1 / fs)
    band = (f >= lo) & (f <= hi)
    return float(f[band][np.argmax(spec[band])])


def cosine_fit(t, g, rate, t_beat):
    """g ≈ a + b·cos(2π·rate·(t − t_beat)) + c·sin(…) → (mean, amplitude, phase in cycles; 0 = maximum on the beat)."""
    w = 2 * np.pi * rate * (t - t_beat)
    a, b, c = np.linalg.lstsq(np.stack([np.ones_like(w), np.cos(w), np.sin(w)], 1), g, rcond=None)[0]
    return a, float(np.hypot(b, c)), float(np.arctan2(c, b) / (2 * np.pi))


def envelope_at(x, freq):
    """The amplitude envelope (1 ms RMS) of a signal, its spectral magnitude at `freq`."""
    n = len(x) // BLOCK * BLOCK
    env = np.sqrt((x[:n].reshape(-1, BLOCK) ** 2).mean(1))
    env = (env - env.mean()) * np.hanning(len(env))
    t = np.arange(len(env)) * BLOCK / SR
    return float(np.abs(np.sum(env * np.exp(-2j * np.pi * freq * t))))


def test_pick_k(page):
    cases = page.evaluate("""() => [[100, 16], [120, 16], [90, 16], [100, 13], [60, 19.9], [100, 12]]
        .map(([b, t]) => window.fm.pickK(b, t, 12, 20))""")
    assert [c["k"] for c in cases] == [10, 8, 11, 8, 20, 8]
    assert cases[0]["rate"] == pytest.approx(16.6667, abs=1e-3)


@pytest.mark.parametrize(("when", "offset"), [(0.0, 0.0), (0.5, 3.21)])
def test_locked_rate_and_phase(page, when, offset):
    mod = render(page, depth=0.5, when=when, offset=offset)
    dry = render(page, bypass=True, when=when, offset=offset)
    assert mod["k"] == 10 and mod["rate"] == pytest.approx(BPM / 60 * 10)
    t, g = gain(mod["x"], dry["x"])
    keep = t > when + 0.05  # before the source starts both are silent
    t, g = t[keep], g[keep]

    peak = peak_hz(t, g)
    print(f"\nwhen={when} offset={offset}: envelope peak {peak:.3f} Hz, expected {mod['rate']:.3f} Hz (k={mod['k']})")
    assert peak == pytest.approx(mod["rate"], abs=0.05)

    t_beat = when + FIRST - offset  # the context time of a beat: the page's t0
    assert mod["t0"] == pytest.approx(t_beat)
    mean, amp, phase = cosine_fit(t, g, mod["rate"], t_beat)
    print(f"  gain = {mean:.4f} + {amp:.4f}·cos(…), phase {phase * 360:+.2f}° from the beat")
    assert mean == pytest.approx(0.75, abs=0.005) and amp == pytest.approx(0.25, abs=0.005)
    assert abs(phase) < 0.01  # within 3.6°: the maximum sits on the beat

    beats = t_beat + np.arange(-20, 40) * 60 / BPM
    beats = beats[(beats > t[0]) & (beats < t[-1])]
    on_beat = np.interp(beats, t, g)
    assert on_beat.min() > 0.99  # gain 1 on every beat
    assert g.min() == pytest.approx(0.5, abs=0.01)  # 1 − depth between beats

    # The plain amplitude envelope of the output gains a component at the locked rate. The dry envelope already has
    # one — the kick repeats every beat, so its envelope has every multiple of 1.67 Hz — hence the modest floor.
    ratio = envelope_at(mod["x"], mod["rate"]) / envelope_at(dry["x"], mod["rate"])
    print(f"  output envelope at {mod['rate']:.2f} Hz: {ratio:.1f}× the unmodulated")
    assert ratio > 2


def test_target_moves_k(page):
    mod, dry = render(page, depth=0.5, target_hz=13.0), render(page, bypass=True)
    assert mod["k"] == 8
    t, g = gain(mod["x"], dry["x"])
    assert peak_hz(t, g) == pytest.approx(BPM / 60 * 8, abs=0.05)


def test_sharpness_keeps_the_lock(page):
    mod, dry = render(page, depth=0.5, sharpness=1.0), render(page, bypass=True)
    t, g = gain(mod["x"], dry["x"])
    assert peak_hz(t, g) == pytest.approx(BPM / 60 * 10, abs=0.05)
    beats = FIRST + np.arange(0, 19) * 60 / BPM
    assert np.interp(beats, t, g).min() > 0.99
    assert np.mean(g < 0.55) > 0.3  # squarer: much longer near the trough than a cosine (≈ 0.2)


def test_depth_zero_and_bypass_are_unmodulated(page):
    dry = render(page, bypass=True)
    flat = render(page, depth=0.0)
    bypass_with_depth = render(page, depth=1.0, bypass=True)
    assert np.max(np.abs(flat["x"] - dry["x"])) < 1e-6
    assert np.max(np.abs(bypass_with_depth["x"] - dry["x"])) < 1e-6
    assert np.max(np.abs(dry["x"])) > 0.1  # and it is not silence


def test_loudness_normalisation(page):
    norm = page.evaluate("window.fm.normGain({lufs: -20}, -16)")
    assert norm == pytest.approx(10 ** (4 / 20))
    assert page.evaluate("window.fm.normGain({lufs: -40}, -16)") == pytest.approx(10 ** (12 / 20))
    assert page.evaluate("window.fm.normGain({}, -16)") == 1


def test_end_to_end_lock_on_the_real_kicks(page):
    """The measured sidecar this time (fm.analyse), the phase judged against the kicks as synthesised."""
    mod, dry = render(page, "measured", depth=0.5), render(page, "measured", bypass=True)
    t, g = gain(mod["x"], dry["x"])
    assert mod["k"] == 10
    _, _, phase = cosine_fit(t, g, BPM / 60 * 10, FIRST)
    print(f"\nmeasured sidecar: rate {mod['rate']:.4f} Hz, phase {phase * 360:+.1f}° from the true kicks")
    assert abs(phase) < 0.1
