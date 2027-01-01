"""Who may write: only a browser that came by the link, which the terminal says at each start."""

import re
import signal
import stat
import subprocess
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient

from copies import PROJECT
from servers import HERE, apps, browser
from syntone.clock import Clock
from syntone.gpu.pretend import PretendGpu
from syntone.library import make_library
from syntone.runner import Runner
from syntone.server import create_app
from syntone.server.door import link

PAGE = "<!doctype html><title>syntone</title>"
KEY_FILE = ".web-key"


@pytest.fixture
def built(tmp_path: Path) -> Path:
    built = tmp_path / "dist"
    (built / "assets").mkdir(parents=True)
    (built / "index.html").write_text(PAGE)
    return built


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    folder = tmp_path / "music"
    make_library(folder).close()
    return folder


def start(built: Path, folder: Path) -> Any:
    gpu = PretendGpu()
    return create_app(built, Runner(folder, gpu, Clock()), practice=gpu)


@pytest.fixture
def app(built: Path, folder: Path) -> Any:
    return start(built, folder)


@pytest.fixture
def stranger(app: Any) -> TestClient:
    """A browser, or another program, that has not come by the link."""
    return TestClient(app, base_url=HERE, follow_redirects=False)


def write(client: TestClient, **headers: str) -> int:
    chosen = {"chosen": "No stock, given up"}
    return client.put("/api/practice", json=chosen, headers=headers).status_code


def key_in(app: Any) -> str:
    return link(app, HERE).partition("?key=")[2]


def cookie_of(client: TestClient) -> tuple[str, str]:
    [(name, value)] = client.cookies.items()
    return name, value


# A write


@pytest.mark.parametrize("headers", [{}, {"Origin": HERE}, {"Sec-Fetch-Site": "same-origin"}])
def test_a_write_without_the_cookie_is_refused_with_a_sentence_whatever_its_origin(
    stranger: TestClient, headers: dict[str, str]
) -> None:
    before = stranger.get("/api/practice").json()

    answer = stranger.put("/api/practice", json={"chosen": "No stock, given up"}, headers=headers)

    assert answer.status_code == 403
    assert answer.json() == {
        "detail": "This browser does not have Syntone's key, or not any more. Open Syntone by the "
        "link in the terminal where it was started."
    }
    assert stranger.get("/api/practice").json() == before


def test_who_came_by_the_link_can_write(app: Any) -> None:
    client = browser(app)

    assert write(client) == 200
    assert client.get("/api/practice").json()["chosen"] == "No stock, given up"


@pytest.mark.parametrize("wrong", ["", "x", "ключ".encode().decode("latin-1")], ids=ascii)
def test_a_wrong_cookie_opens_nothing(app: Any, stranger: TestClient, wrong: str) -> None:
    name, right = cookie_of(browser(app))

    for value in (wrong, right[:-1], f"{right}x"):
        headers = {b"Cookie": f"{name}={value}".encode("latin-1")}
        answer = stranger.put("/api/practice", json={"chosen": "A normal run"}, headers=headers)
        assert answer.status_code == 403
        assert PAGE not in stranger.get("/", headers=headers).text


def test_the_cookie_does_not_let_another_site_write(app: Any) -> None:
    client = browser(app)

    assert write(client, Origin="http://evil.example") == 403
    assert write(client, Origin="http://127.0.0.1:3000") == 403
    assert write(client, **{"Sec-Fetch-Site": "cross-site"}) == 403


# The link


def test_the_link_leads_to_the_address_without_the_key_and_the_browser_keeps_it(
    app: Any, stranger: TestClient
) -> None:
    answer = stranger.get(link(app, HERE))

    assert answer.status_code == 303
    assert answer.headers["location"] == f"{HERE}/"
    assert answer.headers["cache-control"] == "no-store"
    kept = answer.headers["set-cookie"]
    assert {part.strip().lower() for part in kept.split(";")[1:]} == {
        "httponly",
        "samesite=lax",
        "path=/",
        f"max-age={400 * 24 * 3600}",
    }
    page = stranger.get("/")
    assert (page.status_code, page.text) == (200, PAGE)


def test_the_cookie_is_kept_for_400_days_from_each_visit(app: Any) -> None:
    client = browser(app)
    name, key = cookie_of(client)

    for address in ("/", "/make/audition"):
        renewed = client.get(address).headers["set-cookie"]
        assert renewed.startswith(f"{name}={key}; ")
        assert "Max-Age=34560000" in renewed
    assert "set-cookie" not in client.get("/api/session").headers


def test_the_key_can_be_put_to_any_place_of_the_app(app: Any, stranger: TestClient) -> None:
    answer = stranger.get(f"/make/audition?a=b%20c&key={key_in(app)}&d=")

    assert answer.headers["location"] == f"{HERE}/make/audition?a=b+c&d="
    assert "set-cookie" in answer.headers


def test_a_link_with_another_key_lets_nobody_in_and_locks_nobody_out(
    app: Any, stranger: TestClient
) -> None:
    """Such as an old one, from before the file with the key was lost."""
    for client, seen in ((stranger, 403), (browser(app), 200)):
        answer = client.get("/library?key=another", follow_redirects=False)
        assert answer.headers["location"] == f"{HERE}/library"
        assert "set-cookie" not in answer.headers
        assert client.get("/library").status_code == seen


@pytest.mark.parametrize("address", ["//evil/make", "/\\evil/make", "//evil"])
def test_a_link_never_leads_to_another_site(stranger: TestClient, address: str) -> None:
    answer = stranger.get(f"{HERE}{address}?key=another")

    assert answer.headers["location"].startswith(f"{HERE}/")


# Without the key


@pytest.mark.parametrize("address", ["/", "/listen", "/library", "/make", "/make/audition"])
def test_without_the_cookie_every_address_of_the_app_says_where_the_link_is(
    stranger: TestClient, address: str
) -> None:
    answer = stranger.get(address)

    assert answer.status_code == 403
    assert answer.headers["content-type"].startswith("text/html")
    assert answer.headers["cache-control"] == "no-store"
    assert PAGE not in answer.text
    assert "in the terminal where Syntone" in answer.text
    assert "Open Syntone:" in answer.text  # as the line there begins
    assert "<script" not in answer.text
    assert "set-cookie" not in answer.headers


@pytest.mark.parametrize("address", ["/", "/make/audition?a=b%20c&d=", "//evil/make", "/%3Fx"])
def test_an_address_at_localhost_leads_to_the_same_one_where_the_link_lets_in(
    app: Any, address: str
) -> None:
    """A cookie is that of one name, and the link is for 127.0.0.1."""
    at_name = TestClient(app, base_url="http://localhost:8787", follow_redirects=False)

    answer = at_name.get(f"http://localhost:8787{address}")

    assert answer.status_code == 303
    assert answer.headers["location"] == f"{HERE}{address}"
    assert answer.headers["cache-control"] == "no-store"
    assert "set-cookie" not in answer.headers


def test_a_link_at_localhost_lets_in_there_and_another_one_is_not_passed_on(app: Any) -> None:
    at_name = TestClient(app, base_url="http://localhost:8787", follow_redirects=False)

    wrong = at_name.get("/make?key=another")
    assert wrong.headers["location"] == "http://localhost:8787/make"
    assert at_name.get("/make").headers["location"] == f"{HERE}/make"

    assert (
        at_name.get(f"/make?key={key_in(app)}").headers["location"] == "http://localhost:8787/make"
    )
    page = at_name.get("/make")
    assert (page.status_code, page.text) == (200, PAGE)


def test_the_small_page_has_the_colours_and_type_of_the_design(stranger: TestClient) -> None:
    tokens = (PROJECT / "docs/design/tokens/tokens.css").read_text()

    used = re.findall(r"--[\w-]+: [^;]+;", stranger.get("/").text)

    assert len(used) > 5
    assert [token for token in used if token not in tokens] == []


def test_a_file_that_is_not_there_is_not_found_also_without_the_cookie(
    stranger: TestClient,
) -> None:
    assert stranger.get("/favicon.ico").status_code == 404
    assert stranger.get("/api/nothing").status_code == 404


# The file with the key


def test_the_key_is_in_a_file_that_only_its_owner_can_read_and_holds_over_a_restart(
    built: Path, folder: Path
) -> None:
    client = browser(start(built, folder))

    file = folder / KEY_FILE
    assert stat.S_IMODE(file.stat().st_mode) == 0o600
    assert [entry.name for entry in folder.iterdir() if entry.name.startswith(".")] == [KEY_FILE]
    again = TestClient(start(built, folder), base_url=HERE, cookies=client.cookies)
    assert write(again) == 200


def test_each_folder_has_a_key_of_its_own(built: Path, folder: Path, tmp_path: Path) -> None:
    (tmp_path / "another").mkdir()

    assert key_in(start(built, folder)) != key_in(start(built, tmp_path / "another"))


@pytest.mark.parametrize(
    "broken",
    [b"", b"\n", b"half-of-a-k", b"\xff\x00" * 30],
    ids=["empty", "a line", "half a key", "no text"],
)
def test_a_file_that_holds_no_key_is_made_anew(built: Path, folder: Path, broken: bytes) -> None:
    file = folder / KEY_FILE
    file.write_bytes(broken)

    first = key_in(start(built, folder))

    assert stat.S_IMODE(file.stat().st_mode) == 0o600
    assert key_in(start(built, folder)) == first
    assert len(first) > 40


def test_a_key_that_others_can_read_is_closed_again_and_stays(built: Path, folder: Path) -> None:
    """As after the folder was copied to another disk."""
    first = key_in(start(built, folder))
    (folder / KEY_FILE).chmod(0o644)

    assert key_in(start(built, folder)) == first
    assert stat.S_IMODE((folder / KEY_FILE).stat().st_mode) == 0o600


def test_when_it_cannot_be_written_the_app_starts_all_the_same(built: Path, folder: Path) -> None:
    """A start may be what releases a GPU. The key counts until the next one."""
    (folder / KEY_FILE).mkdir()

    assert write(browser(start(built, folder))) == 200


def test_where_the_folder_is_gone_by_then_nothing_is_made(built: Path, folder: Path) -> None:
    """Its disk went just after the start had opened the library. The start goes on all the same."""
    first, moved = key_in(start(built, folder)), folder.with_name("moved")
    folder.rename(moved)

    assert write(browser(start(built, folder))) == 200

    assert not folder.exists()
    moved.rename(folder)
    assert key_in(start(built, folder)) == first


def test_two_apps_at_ports_of_one_machine_do_not_take_each_others_cookie(
    built: Path, folder: Path, tmp_path: Path
) -> None:
    """The real folder and that of practice. A browser sends both cookies to both."""
    practice = tmp_path / "music-practice"
    practice.mkdir()
    one, other = start(built, folder), start(built, practice)

    both = browser(one).cookies
    both.update(browser(other).cookies)

    assert len(both) == 2
    for app in (one, other):
        assert write(TestClient(app, base_url=HERE, cookies=both)) == 200


def test_no_answer_hands_out_the_key_or_its_file(app: Any, folder: Path) -> None:
    client = browser(app)
    _, key = cookie_of(client)
    assert key in (folder / KEY_FILE).read_text()

    for address in ("/", "/make", "/api/session", f"/{KEY_FILE}", f"/assets/..%2f..%2f{KEY_FILE}"):
        assert key not in client.get(address).text
    bare = TestClient(app, base_url=HERE, follow_redirects=False)
    for address in ("/", "/?key=wrong", f"/{KEY_FILE}", "/api/session"):
        answer = bare.get(address)
        assert key not in f"{answer.headers} {answer.text}"


def test_git_leaves_the_file_alone() -> None:
    """`SYNTONE_FOLDER=sample make start` has its music folder in the project."""
    half = f".{KEY_FILE}.part"  # what a start that was killed meanwhile can leave

    run = subprocess.run(
        ["git", "check-ignore", f"sample/{KEY_FILE}", f"sample/{half}"],
        cwd=PROJECT,
        capture_output=True,
        text=True,
    )

    assert len(run.stdout.splitlines()) == 2


# The terminal


def test_the_terminal_says_the_link_once_with_the_port_that_is_taken(tmp_path: Path) -> None:
    with apps(tmp_path) as start:
        app = start()
        key = (tmp_path / "music" / KEY_FILE).read_text().strip()
        bare = httpx2.Client(base_url=app.address)
        bare.get("/?key=wrong")
        bare.get(app.link)
        bare.put("/api/practice", json={})
        app.signal(signal.SIGTERM)
        said = app.ended()

    assert app.address == f"http://127.0.0.1:{app.address.rpartition(':')[2]}"
    lines = said.splitlines()
    assert lines.count(f"Open Syntone: {app.address}/?key={key}") == 1
    assert said.count(key) == 1
    assert len([line for line in lines if "http://" in line]) == 2  # the other is uvicorn's


def test_a_browser_that_has_the_key_is_known_after_a_restart(tmp_path: Path) -> None:
    with apps(tmp_path) as start:
        first = start(SYNTONE_PRACTICE="1")
        first.signal(signal.SIGKILL)
        first.ended()
        port = first.address.rpartition(":")[2]
        again = start(SYNTONE_PRACTICE="1", SYNTONE_PORT=port)

        assert again.link == first.link
        kept = httpx2.Client(base_url=again.address, cookies=first.browser.cookies)
        assert kept.put("/api/practice", json={"chosen": "A normal run"}).is_success
