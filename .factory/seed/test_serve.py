import http.client
import json
import urllib.request
from urllib.parse import urlsplit

import pytest

from conftest import request
from fixture import make_track


@pytest.fixture
def site(tmp_path, serve):
    library = tmp_path / "library"
    flac = make_track(library, "test-100bpm", seconds=5, sidecar={"bpm": 100.0, "beats_s": [0.37]})
    make_track(library, "other", seconds=2, sidecar={"tags": ["calm"]})
    (library / "orphan.json").write_text('{"id": "orphan"}')  # a sidecar without audio is not listed
    (tmp_path / "secret.txt").write_text("secret")
    (tmp_path / "secret.flac").write_bytes(b"secret")
    return serve(library), flac


def _get(base, path, headers=None):
    """A raw request: the path goes out exactly as written (no client-side normalisation)."""
    u = urlsplit(base)
    conn = http.client.HTTPConnection(u.hostname, u.port, timeout=5)
    conn.request("GET", path, headers=headers or {})
    r = conn.getresponse()
    body = r.read()
    conn.close()
    return r, body


def test_tracks_listed_and_filtered(site):
    base, _ = site
    tracks = json.load(urllib.request.urlopen(f"{base}/api/tracks"))
    assert [t["id"] for t in tracks] == ["other", "test-100bpm"]
    assert "beats_s" not in tracks[1] and tracks[1]["bpm"] == 100.0
    assert [t["id"] for t in json.load(urllib.request.urlopen(f"{base}/api/tracks?tag=calm"))] == ["other"]
    assert json.load(urllib.request.urlopen(f"{base}/api/tracks?tag=nope")) == []


def test_config(site):
    base, _ = site
    cfg = json.load(urllib.request.urlopen(f"{base}/api/config"))
    assert cfg["target_hz"] == 16.0 and cfg["crossfade_s"] == 8.0


def test_whole_file_and_ranges(site):
    base, flac = site
    data = flac.read_bytes()
    r, body = _get(base, "/audio/test-100bpm.flac")
    assert r.status == 200 and body == data and r.getheader("Accept-Ranges") == "bytes"
    assert r.getheader("Content-Type") == "audio/flac"

    r, body = _get(base, "/audio/test-100bpm.flac", {"Range": "bytes=100-199"})
    assert r.status == 206 and body == data[100:200]
    assert r.getheader("Content-Range") == f"bytes 100-199/{len(data)}"

    r, body = _get(base, "/audio/test-100bpm.flac", {"Range": "bytes=1000-"})
    assert r.status == 206 and body == data[1000:]

    r, body = _get(base, "/audio/test-100bpm.flac", {"Range": "bytes=-64"})
    assert r.status == 206 and body == data[-64:]

    r, _ = _get(base, "/audio/test-100bpm.flac", {"Range": f"bytes={len(data)}-"})
    assert r.status == 416 and r.getheader("Content-Range") == f"bytes */{len(data)}"


@pytest.mark.parametrize("path", [
    "/audio/../secret.flac", "/audio/..%2Fsecret.flac", "/audio/%2e%2e%2fsecret.flac", "/audio/.%2e/secret.flac",
    "/../secret.txt", "/%2e%2e/secret.txt", "/..%2F..%2Fsecret.txt", "/audio/test-100bpm.json",
    "/audio/orphan.flac", "/%2Fetc%2Fpasswd", "//etc/passwd", "/../fm/serve.py", "/..%5Csecret.txt",
])
def test_outside_paths_refused(site, path):
    base, _ = site
    r, body = _get(base, path)
    assert r.status == 404 and b"secret" not in body


def test_web_files(site):
    base, _ = site
    r, body = _get(base, "/")
    assert r.status == 200 and b"player.js" in body
    r, _ = _get(base, "/modulator.js")
    assert r.status == 200 and r.getheader("Content-Type") == "text/javascript"


# ---- ratings ----------------------------------------------------------------------------------------------------


def _rate(base, track_id, rating):
    return request(base, "POST", f"/api/tracks/{track_id}/rating", {"rating": rating})


def _ids(base, query=""):
    return [t["id"] for t in json.load(urllib.request.urlopen(f"{base}/api/tracks{query}"))]


def test_like_and_none_keep_the_sidecar(site):
    base, flac = site
    sidecar = flac.with_suffix(".json")
    before = json.loads(sidecar.read_text())
    assert before["beats_s"] == [0.37]  # a field the listing drops must survive the rewrite too

    assert _rate(base, "test-100bpm", "like") == (200, {"id": "test-100bpm", "rating": "like"})
    assert json.loads(sidecar.read_text()) == {**before, "rating": "like"}
    assert _ids(base, "?rating=like") == ["test-100bpm"]
    assert _ids(base, "?rating=like&tag=calm") == [] and _ids(base, "?rating=none") == ["other"]
    assert _ids(base) == ["other", "test-100bpm"]  # a liked track stays in the whole list

    assert _rate(base, "test-100bpm", "like")[0] == 200  # liking twice changes nothing
    assert _rate(base, "test-100bpm", "none") == (200, {"id": "test-100bpm", "rating": None})
    assert json.loads(sidecar.read_text()) == before
    assert _ids(base, "?rating=like") == []
    assert sorted(p.name for p in flac.parent.iterdir()) == ["orphan.json", "other.flac", "other.json",
                                                             "test-100bpm.flac", "test-100bpm.json"]


def test_reject_moves_both_files_and_hides_the_track(site):
    base, flac = site
    library = flac.parent
    audio, meta = flac.read_bytes(), json.loads(flac.with_suffix(".json").read_text())
    assert _rate(base, "test-100bpm", "like")[0] == 200

    assert _rate(base, "test-100bpm", "reject") == (200, {"id": "test-100bpm", "rating": "reject"})
    assert not flac.exists() and not flac.with_suffix(".json").exists()
    assert (library / "rejected" / "test-100bpm.flac").read_bytes() == audio
    assert json.loads((library / "rejected" / "test-100bpm.json").read_text()) == {**meta, "rating": "reject"}
    assert _ids(base) == ["other"] and _ids(base, "?rating=like") == []
    assert _get(base, "/audio/test-100bpm.flac")[0].status == 404

    assert _rate(base, "test-100bpm", "reject")[0] == 404  # gone from the library: nothing left to rate
    assert _rate(base, "test-100bpm", "like")[0] == 404
    assert (library / "other.flac").exists() and (library / "other.json").exists()


def test_reject_never_overwrites_an_earlier_reject(site):
    base, flac = site
    held = flac.parent / "rejected" / "test-100bpm.flac"
    held.parent.mkdir()
    held.write_bytes(b"an earlier track of the same id")
    status, body = _rate(base, "test-100bpm", "reject")
    assert status == 409 and "rejected" in body["error"]
    assert held.read_bytes() == b"an earlier track of the same id" and flac.exists()
    assert _ids(base) == ["other", "test-100bpm"]


@pytest.mark.parametrize("track_id", [
    "nope", "orphan", "..", "..%2Fsecret", "%2e%2e%2fsecret", ".hidden", "rejected%2Fother", "test-100bpm.json",
    "outside", "other%00", "..%5Csecret",
])
def test_rating_a_bad_id_is_refused(site, tmp_path, track_id):
    base, flac = site
    library = flac.parent
    for suffix in (".json", ".flac"):  # a track whose files are links out of the library
        (tmp_path / f"secret{suffix}").write_bytes(b'{"id": "secret"}')
        (library / f"outside{suffix}").symlink_to(tmp_path / f"secret{suffix}")
        (library / f".hidden{suffix}").write_bytes(b'{"id": "hidden"}')
    for rating in ("like", "reject"):
        status, body = request(base, "POST", f"/api/tracks/{track_id}/rating", {"rating": rating})
        assert status == 404, body
    assert (tmp_path / "secret.json").read_bytes() == b'{"id": "secret"}'
    assert (tmp_path / "secret.flac").exists() and (tmp_path / "secret.txt").read_text() == "secret"
    assert not (library / "rejected").exists()


@pytest.mark.parametrize(("body", "headers", "status"), [
    ({}, None, 400),
    ({"rating": "love"}, None, 400),
    ({"rating": None}, None, 400),
    ({"rating": ["like"]}, None, 400),
    ({"rating": "like", "id": "other"}, None, 400),
    (["like"], None, 400),
    (b"rating=like", {"Content-Type": "application/json"}, 400),
    (b"", {"Content-Type": "application/json"}, 400),
    (b'{"rating": "reject"}', {"Content-Type": "text/plain"}, 415),  # what a form on another site can send
    (b'{"rating": "reject"}', None, 415),
    ({"rating": "reject"}, {"Origin": "http://evil.example"}, 403),
    ({"rating": "reject"}, {"Host": "evil.example:8787"}, 403),
    (b'{"rating": "reject", "pad": "' + b"x" * 70_000 + b'"}', {"Content-Type": "application/json"}, 413),
])
def test_rating_a_bad_body_is_refused(site, body, headers, status):
    base, flac = site
    before = flac.with_suffix(".json").read_text()
    got, answer = request(base, "POST", "/api/tracks/test-100bpm/rating", body, headers)
    assert got == status and "error" in answer
    assert flac.exists() and flac.with_suffix(".json").read_text() == before


def test_rating_from_the_page_itself_is_taken(site):
    base, _ = site
    status, _ = request(base, "POST", "/api/tracks/other/rating", {"rating": "like"}, {"Origin": base})
    assert status == 200


def test_rating_is_post_only_and_other_posts_are_404(site):
    base, _ = site
    assert request(base, "GET", "/api/tracks/other/rating")[0] == 404
    assert request(base, "POST", "/api/tracks", {"rating": "like"})[0] == 404
    assert request(base, "POST", "/api/tracks/other/rating/extra", {"rating": "like"})[0] == 404
    assert _ids(base, "?rating=like") == []
