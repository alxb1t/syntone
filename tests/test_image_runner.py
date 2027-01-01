"""The door of the image's runner, `image/runner.py`: on a rented GPU it answers only Syntone. It is
asked here as any program could that reaches the tunnel's end on this computer."""

import json
import os
import subprocess
import sys
import time
from collections.abc import Iterator
from http.client import HTTPConnection
from pathlib import Path

import pytest

SECRET = "the-secret-of-this-rental"
RUNNER = [sys.executable, str(Path(__file__).with_name("synth_runner.py"))]
PATHS = {"PYTHONPATH": os.pathsep.join(sys.path)}  # with `image/` in it
PLAIN = ["", "", "0", "", ""]  # nothing goes wrong
ORDER = json.dumps({"prompt": "soft kick", "tempo": 120, "length": 1, "seed": 7})
ALL = [
    ("GET", "/"),
    ("GET", "/tracks/made/audio"),
    ("GET", "/tracks/another/audio"),
    ("PUT", "/tracks/made"),
    ("PUT", "/tracks/another"),
    ("PUT", "/"),
    ("GET", "/no-such-address"),
    ("HEAD", "/"),
    ("OPTIONS", "/tracks/another"),
    ("POST", "/tracks/another"),
    ("DELETE", "/tracks/made"),
]


class Runner:
    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.process = subprocess.Popen(
            [*RUNNER, folder, *PLAIN],
            env=os.environ | PATHS | {"SYNTONE_SECRET": SECRET},
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        assert self.process.stdout
        self.port = int(self.process.stdout.readline().split()[-1])

    def ask(
        self, method: str, path: str, secret: str | None = SECRET, host: str = "127.0.0.1:20000"
    ) -> tuple[int, bytes]:
        """The port in `host` is the tunnel's on the operator's computer, which no runner knows."""
        connection = HTTPConnection("127.0.0.1", self.port, timeout=30)
        connection.putrequest(method, path, skip_host=True)
        for name, value in (("Host", host), ("Syntone-Secret", secret)):
            if value is not None:
                connection.putheader(name, value)
        order = ORDER.encode() if method == "PUT" else b""
        connection.putheader("Content-Length", str(len(order)))
        connection.endheaders(order)
        try:
            answer = connection.getresponse()
            return answer.status, answer.read()
        finally:
            connection.close()

    def make(self, id: str) -> None:
        end = time.monotonic() + 60
        while (answer := self.ask("PUT", f"/tracks/{id}")) != (200, b'{"state": "made"}'):
            assert time.monotonic() < end, answer
            time.sleep(0.02)

    def tracks(self) -> list[str]:
        """What it has made, numbered as it was ordered."""
        return sorted(file.name for file in self.folder.glob("*.flac"))


@pytest.fixture
def runner(tmp_path: Path) -> Iterator[Runner]:
    runner = Runner(tmp_path)
    yield runner
    runner.process.kill()
    runner.process.communicate()


@pytest.mark.parametrize(
    "stranger",
    [
        {"secret": None},
        {"secret": ""},
        {"secret": "the-secret-of-another-rental"},
        {"secret": f"{SECRET}é"},
        {"host": "a-page.example"},  # a name that its owner has pointed at 127.0.0.1
        {"host": "a-page.example:20000"},
        {"host": "127.0.0.1.a-page.example:20000"},
        {"host": "localhost@a-page.example"},
        {"host": ""},
        {"host": None},
    ],
    ids=str,
)
def test_who_lacks_the_secret_or_comes_by_a_foreign_name_is_refused_at_each_address(
    runner: Runner, stranger: dict
) -> None:
    runner.make("made")

    for method, path in ALL:
        status, said = runner.ask(method, path, **stranger)
        assert status == 403, (method, path)
        assert SECRET.encode() not in said
        assert len(said) < 200  # a track is longer

    runner.make("next")
    assert runner.tracks() == ["1.flac", "2.flac"]  # nothing was ordered between the two


@pytest.mark.parametrize("host", ["127.0.0.1", "127.0.0.1:20000", "localhost", "LocalHost:1"])
def test_who_has_the_secret_is_answered_by_this_machines_names_with_any_port(
    runner: Runner, host: str
) -> None:
    assert runner.ask("GET", "/", host=host)[0] == 200


@pytest.mark.parametrize("given", [{}, {"SYNTONE_SECRET": ""}], ids=["none", "an empty one"])
def test_without_a_secret_it_does_not_run(tmp_path: Path, given: dict[str, str]) -> None:
    """So the GPU is given back at once: it could only be one that answers everybody, or nobody."""
    bare = {name: value for name, value in os.environ.items() if name != "SYNTONE_SECRET"}

    ended = subprocess.run(
        [*RUNNER, tmp_path, *PLAIN],
        env=bare | PATHS | given,
        capture_output=True,
        text=True,
        timeout=30,
    )

    assert ended.returncode == 1
    assert ended.stderr == "SYNTONE_SECRET is not set: this runner would answer anyone\n"
