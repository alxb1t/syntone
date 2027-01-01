"""The local server hands out the web app, to this machine only."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from servers import HERE, browser
from syntone.clock import Clock
from syntone.gpu.pretend import PretendGpu
from syntone.runner import Runner
from syntone.server import create_app

PAGE = "<!doctype html><title>syntone</title>"


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    """The server on a built web app of two files, with a secret beside it."""
    built = tmp_path / "dist"
    (built / "assets").mkdir(parents=True)
    (built / "index.html").write_text(PAGE)
    (built / "assets/app.js").write_text("let app")
    (tmp_path / "secret.txt").write_text("secret")
    runner = Runner(tmp_path / "music", PretendGpu(), Clock())
    return browser(create_app(built, runner))


@pytest.mark.parametrize("address", ["/", "/listen", "/library", "/make", "/make/"])
def test_every_place_is_the_page_and_never_an_old_copy_of_it(
    client: TestClient, address: str
) -> None:
    answer = client.get(address)

    assert (answer.status_code, answer.text) == (200, PAGE)
    assert answer.headers["content-type"].startswith("text/html")
    assert answer.headers["cache-control"] == "no-cache"


def test_the_built_files_are_handed_out(client: TestClient) -> None:
    answer = client.get("/assets/app.js")

    assert (answer.status_code, answer.text) == (200, "let app")
    assert "javascript" in answer.headers["content-type"]


@pytest.mark.parametrize(
    "address",
    [
        "/api",
        "/api/nothing",
        "/assets/old.js",
        "/favicon.ico",
        "/openapi.json",
        "/assets/..%2f..%2fsecret.txt",
        "/..%2fsecret.txt",
    ],
)
def test_what_is_not_there_is_not_found(client: TestClient, address: str) -> None:
    answer = client.get(address)

    assert "secret" not in answer.text
    assert answer.status_code == 404


@pytest.mark.parametrize("host", ["evil.example:8787", "evil.example", "127.0.0.1.evil.example"])
def test_a_request_under_another_name_is_refused(client: TestClient, host: str) -> None:
    answer = client.get("/", headers={"Host": host})

    assert answer.status_code == 400
    assert PAGE not in answer.text


@pytest.mark.parametrize("host", ["127.0.0.1:8787", "localhost:8787", "localhost"])
def test_a_request_under_a_local_name_is_answered(client: TestClient, host: str) -> None:
    assert client.get("/", headers={"Host": host}).status_code == 200


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
@pytest.mark.parametrize(
    "origin", ["http://evil.example", "null", "http://127.0.0.1:3000", "https://127.0.0.1:8787"]
)
def test_a_write_from_another_origin_is_refused(
    client: TestClient, method: str, origin: str
) -> None:
    assert client.request(method, "/", headers={"Origin": origin}).status_code == 403


@pytest.mark.parametrize("headers", [{"Origin": HERE}, {}])
def test_a_write_from_the_page_itself_reaches_the_routes(
    client: TestClient, headers: dict[str, str]
) -> None:
    # No route takes a write at this address: "method not allowed" is the routes' own answer.
    assert client.post("/", headers=headers).status_code == 405


@pytest.mark.parametrize("address", ["/", "/make", "/assets/app.js", "/api/nothing"])
def test_no_other_site_can_show_the_app_in_a_frame(client: TestClient, address: str) -> None:
    """A click in a hidden frame would come from the page itself."""
    answer = client.get(address)

    assert answer.headers["content-security-policy"] == "frame-ancestors 'none'"


def test_a_read_from_another_origin_gets_no_leave_to_be_read(client: TestClient) -> None:
    answer = client.get("/", headers={"Origin": "http://evil.example"})

    assert "access-control-allow-origin" not in answer.headers


@pytest.mark.parametrize("site", ["cross-site", "same-site"])
@pytest.mark.parametrize("address", ["/api/offers", "/api/session", "/api/nothing", "/api"])
def test_a_read_of_the_api_for_another_site_is_refused(
    client: TestClient, address: str, site: str
) -> None:
    """`same-site` is another program's page on this machine, at a port of its own. What the page
    was shown in, an image or a script, changes nothing: the browser says for whom it asks."""
    answer = client.get(address, headers={"Sec-Fetch-Site": site})

    assert answer.status_code == 403
    assert answer.json() == {"detail": "Only Syntone's own page can ask this."}


@pytest.mark.parametrize("headers", [{"Sec-Fetch-Site": "same-origin"}, {"Sec-Fetch-Site": "none"}])
def test_a_read_of_the_api_for_the_page_or_by_the_address_line_is_answered(
    client: TestClient, headers: dict[str, str]
) -> None:
    assert client.get("/api/offers", headers=headers).status_code == 200


def test_a_browser_that_does_not_say_for_whom_it_reads_is_answered(client: TestClient) -> None:
    assert client.get("/api/offers").status_code == 200


def test_a_link_on_another_site_leads_to_the_app(client: TestClient) -> None:
    answer = client.get("/library", headers={"Sec-Fetch-Site": "cross-site"})

    assert (answer.status_code, answer.text) == (200, PAGE)
