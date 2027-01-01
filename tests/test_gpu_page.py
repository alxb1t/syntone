"""`docs/gpu.md`, the guide to renting a real GPU, says what the code does; and so does the plan of
iteration 9, which has the rentals that are still to be tried."""

import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from textwrap import dedent

import pytest

from copies import PROJECT
from fake_runpod import KEY, FakeRunPod
from gpu_contract import rent
from syntone.gpu import CannotRent
from syntone.gpu.runpod import IMAGE, IN_VAIN, RunPodGpu, helper, money, prices, remote
from syntone.gpu.runpod.turn import may_be_rented
from syntone.runner import (
    BUSY_FOR,
    BYTES_A_SECOND,
    LONGEST_PAUSE,
    NEXT_RELEASE,
    RELEASE_TAKES,
)
from syntone.server.make import MOST_DOLLARS, MOST_TRACKS
from syntone.settings import Settings, read_env_file

PAGE = (PROJECT / "docs/gpu.md").read_text()
PLAN = (PROJECT / ".factory/iterations/09-test-together.md").read_text()
DEAREST = 0.28  # dollars an hour, on both

# In the place of uv: it runs the program of this environment, and leads it to the fake RunPod.
UV = """#!{python}
import os, sys
from gpunit import cli, runpod
runpod.API = {api!r}
said = sys.argv[1:]
assert os.path.samefile(said[said.index("--env-file") + 1], {env_file!r})
os.environ["RUNPOD_API_KEY"] = {key!r}
if "gpunit" in said:
    cli.main(said[said.index("gpunit") + 1:])
exec(said[said.index("-c") + 1])
"""


def in_a_line(page: str) -> str:
    """Its words, for a sentence goes over lines."""
    return " ".join(page.split())


def usual_minutes(tracks: int) -> float:
    """What a batch of tracks of 5 minutes takes, as docs/design/spec.md counts it, 6.4."""
    return 6 + tracks * (300 / 210 + 300 / 1800)


def estimate(tracks: int, price: float) -> float:
    """What Make says that the batch costs, in dollars: the next whole cent."""
    return math.ceil(usual_minutes(tracks) / 60 * price * 100) / 100


def latest_stop(limit: float) -> float:
    """The seconds after which the dearest GPU has stopped itself, from when it is asked for."""
    return money.STARTING + money.stop_time(limit, DEAREST) + money.STOPPING


def block(having: str) -> str:
    """The commands in the guide that have this in them."""
    (found,) = (
        one for one in re.findall(r"^( *```sh\n.*?)```", PAGE, re.M | re.S) if having in one
    )
    return dedent(found).removeprefix("```sh\n")


@pytest.fixture
def project(runpod: FakeRunPod, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A folder like the project's, for the page's commands: `uv` there asks the fake RunPod."""
    project, tools = tmp_path / "project", tmp_path / "tools"
    pin = Path("src/syntone/gpu/runpod/image.txt")
    (project / pin).parent.mkdir(parents=True)
    shutil.copy(PROJECT / pin, project / pin)
    (project / ".env").touch()
    tools.mkdir()
    env_file = str(project / ".env")
    uv = UV.format(python=sys.executable, api=runpod.url, env_file=env_file, key=KEY)
    (tools / "uv").write_text(uv)
    (tools / "uv").chmod(0o755)
    monkeypatch.setenv("PATH", f"{tools}{os.pathsep}{os.environ['PATH']}")
    return project


def run(commands: str, project: Path) -> str:
    done = subprocess.run(
        ["sh", "-e"], input=commands, cwd=project, capture_output=True, text=True, timeout=60
    )
    assert done.returncode == 0, done.stderr
    return done.stdout.strip()


def test_the_two_lines_switch_renting_on(tmp_path: Path) -> None:
    (tmp_path / ".env").write_text(block("SYNTONE_RENT=1"))

    settings = Settings.read(read_env_file(tmp_path / ".env"))

    assert settings.may_rent
    assert settings.runpod_key == "rpa_..."


def test_the_limits_give_the_times_of_the_page() -> None:
    rows = re.findall(r"^\| \$(\d\.\d\d) \| (\d+) min \| (\d+) min \|$", PAGE, re.M)
    assert len(rows) == 3
    for limit, stops, latest in rows:
        assert int(stops) == round(money.stop_time(float(limit), DEAREST) / 60)
        assert int(latest) == round(latest_stop(float(limit)) / 60)


def test_each_case_that_is_not_known_is_named_where_the_limit_is_said_to_hold() -> None:
    """Nobody knows yet that the limit bounds them."""
    (limit,) = re.findall(r"^## The spend limit\n(.*?)^## ", PAGE, re.M | re.S)
    (unknown,) = re.findall(r"^## Not known yet\n(.*?)^## ", PAGE, re.M | re.S)
    cases = re.findall(r"^### (.+)$", unknown, re.M)
    assert cases
    for case in cases:
        assert f"](#{case.lower().replace(' ', '-')})" in limit, case


@pytest.mark.parametrize("heading", ["The spend limit", "Whether RunPod keeps its own stop time"])
def test_what_money_py_does_not_cover_is_named_wherever_the_page_speaks_of_it(heading: str) -> None:
    (part,) = re.findall(rf"^##+ {heading}\n(.*?)^##", PAGE, re.M | re.S)
    for case in (
        f"about {money.STARTING // 60} minutes",
        "starts anew",
        "does not carry out the stop",
    ):
        assert case in in_a_line(part)


def test_a_gpu_that_is_not_reached_is_given_back_after_the_time_of_the_page() -> None:
    assert f"not reached within {money.WAITING // 60} minutes" in PAGE


def test_a_batch_costs_on_the_page_what_make_says() -> None:
    ((price, three, nine),) = re.findall(
        r"At \$(\S+) an hour three tracks of 5 minutes cost about \$(\S+), and nine about "
        r"\$(\d\.\d\d)",
        in_a_line(PAGE),
    )
    assert float(three) == estimate(3, float(price))
    assert float(nine) == estimate(9, float(price))


def test_the_rentals_to_try_have_a_limit_of_the_guide_and_stay_below_what_is_promised() -> None:
    rentals = re.findall(r"^\| [1-4] \| (\w+) .+? \| \$(\S+) \| \$(\d\.\d\d) \|", PLAN, re.M)
    assert len(rentals) == 4
    for tracks, about, _ in rentals:
        assert float(about) == estimate({"three": 3, "nine": 9}[tracks], 0.25)
    assert f"cost about ${sum(float(about) for _, about, _ in rentals):.2f}" in PLAN
    limits = [limit for *_, limit in rentals]
    for limit in limits:
        assert f"\n| ${limit} | " in PAGE
    assert f"by their limits at most ${sum(map(float, limits)):.2f}" in in_a_line(PLAN)


def test_the_rental_without_wifi_has_the_times_of_the_code() -> None:
    """That the GPU stops without the Mac is what this rental shows."""
    ((low, high, if_high, own, latest, wait),) = re.findall(
        r"Take the limit of \$(\d\.\d\d):.*?With \$(\d\.\d\d) the GPU would run on for (\d+) "
        r"minutes.*?stop by itself within (\d+) minutes, and (\d+) minutes after it was asked for "
        r"at the very latest\..*?not stopped after those (\d+) minutes",
        in_a_line(PLAN),
    )
    assert int(if_high) == round(money.stop_time(float(high), DEAREST) / 60)
    assert int(own) == round(money.stop_time(float(low), DEAREST) / 60)
    assert int(latest) == int(wait) == round(latest_stop(float(low)) / 60)


def test_a_batch_needs_the_limits_of_the_page() -> None:
    (needs,) = re.findall(
        r"\$(\S+) for one track of 5 minutes, \$(\S+) for three, \$(\S+) for nine",
        in_a_line(PAGE),
    )
    for tracks, need in zip((1, 3, 9), needs, strict=True):
        takes = usual_minutes(tracks) * 60 + RELEASE_TAKES
        assert money.stop_time(float(need), DEAREST) >= takes
        with pytest.raises((CannotRent, AssertionError)):
            assert money.stop_time(float(need) - 0.01, DEAREST) >= takes
    assert f"{RELEASE_TAKES} seconds before" in PAGE


def test_no_limit_is_taken_that_leaves_less_than_a_track_of_5_minutes_takes_on_the_page() -> None:
    (starting,) = re.findall(r"^\| starting \| (\d+) minutes", PAGE, re.M)
    (loading,) = re.findall(r"^\| loading the models \| (\d+) minute", PAGE, re.M)
    ((making, copying),) = re.findall(
        r"^\| making a track of 5 minutes \| (\d+) seconds, and up to (\d+) more to copy",
        PAGE,
        re.M,
    )
    a_track = (int(starting) + int(loading)) * 60 + int(making) + int(copying)
    assert a_track + RELEASE_TAKES == money.SHORTEST

    ((price, refused, named),) = re.findall(
        r"at \$(\S+) an hour it refuses \$(\S+) and names \$(\d\.\d\d)", in_a_line(PAGE)
    )
    assert float(price) == DEAREST
    with pytest.raises(CannotRent, match=rf"the lowest limit that works is \${named}\.$"):
        money.stop_time(float(refused), DEAREST)
    assert float(refused) == pytest.approx(float(named) - money.STEP)


def test_its_way_to_see_what_is_rented_works(
    runpod: FakeRunPod, project: Path, folder: Path, tmp_path: Path
) -> None:
    asks = block("import RunPod")
    runpod.leave_behind(tmp_path, IMAGE)
    runpod.pods["pod-1"].asked["name"] = "gpunit-another"  # of another project: it is not ours
    assert run(asks, project) == "[]"
    runpod.leave_behind(folder, IMAGE)
    assert run(asks, project) == "[('pod-2', 'RUNNING')]"


def test_a_release_is_tried_again_after_the_pauses_of_the_page() -> None:
    first, longest = NEXT_RELEASE, LONGEST_PAUSE // 60
    tries = f"after {first} seconds, then {2 * first}, and so on up to every {longest} minutes"
    assert tries in in_a_line(PAGE)
    assert f"That try comes within {longest} minutes" in in_a_line(PLAN)


def test_what_it_says_that_make_says_of_a_release_is_what_make_says() -> None:
    words = (PROJECT / "web/src/make/NotReleased.tsx").read_text()

    for page, times in (PAGE, 1), (PLAN, 2):
        said = re.findall(r"Make says \*(By now .+?)\*", in_a_line(page))
        assert len(said) == times
        for sentence in said:
            assert sentence in words
    assert f"at least every {LONGEST_PAUSE // 60} minutes" in words
    assert f"Above {helper.LONG / 1e6:g} MB it begins anew" in PAGE


def test_a_refusal_for_stock_is_shown_after_as_many_tries_as_the_page_says() -> None:
    assert f"the prices call free {IN_VAIN} times in a row, Make shows" in in_a_line(PAGE)


def test_the_clock_may_be_as_far_from_runpods_as_the_page_says() -> None:
    assert f"more than {prices.OFF // 60} minutes from RunPod's" in in_a_line(PAGE)


def test_the_room_that_a_batch_needs_on_the_disk_is_that_of_the_page() -> None:
    megabytes = math.ceil(5 * 60 * BYTES_A_SECOND / 1e6)
    words = in_a_line(PAGE)

    assert f"counts {megabytes} MB for a track of 5 minutes" in words
    assert f"written again for {BUSY_FOR / 60:g} minute," in words


def test_the_greatest_limit_and_the_greatest_batch_are_those_of_the_page() -> None:
    greatest = f"no limit above ${MOST_DOLLARS:.2f} and no batch of more than {MOST_TRACKS} tracks"
    assert greatest in in_a_line(PAGE)


def test_what_make_says_of_a_gpu_without_the_right_secret_is_on_the_page() -> None:
    words = " ".join(PAGE.split())

    assert f"Make says *{remote.REFUSED.partition(':')[0]}*" in words
    assert f"has ended: {remote.SECRET} is not set*" in words


def test_the_trial_of_runpods_own_stop_time_has_the_times_of_the_code() -> None:
    """Of what is not known yet. The GPU's own stop time comes first, and RunPod's after it."""
    ((limit, own, since_asked, runpods, latest),) = re.findall(
        r"Rent for one track with a limit of \$(\d\.\d\d)\b.*?"
        r"About (\d+) minutes after our image began to run, some (\d+) minutes after it was asked "
        r"for,.*?it comes later, (\d+) minutes after the GPU was asked for\..*?"
        r"still runs after (\d+) minutes",
        in_a_line(PLAN),
    )
    (starting,) = re.findall(r"^\| starting \| (\d+) minutes", PAGE, re.M)
    stop_time = money.stop_time(float(limit), DEAREST)

    assert int(own) == round(stop_time / 60)
    assert int(since_asked) == int(starting) + int(own)
    assert int(runpods) == round((money.STARTING + stop_time) / 60)
    assert int(latest) == round(latest_stop(float(limit)) / 60)
    assert f"\n| ${limit} | {own} min | {latest} min |" in PAGE
    assert f"one more rental, with a limit of ${limit}." in in_a_line(PLAN)


def test_the_disk_costs_on_the_page_what_the_limit_counts_for_it() -> None:
    words = in_a_line(PAGE)
    an_hour = f"${money.DISK_PRICE:.4f} an hour"

    assert f"the disk is {an_hour} on top" in words
    assert f"with its disk of {money.DISK} GB" in words
    in_ten_hours, in_a_month = round(10 * money.DISK_PRICE * 100), money.DISK * 0.10
    assert (
        f"the disk is {an_hour}: about {in_ten_hours} cents in 10 hours, and ${in_a_month:.2f} in "
        "a month"
    ) in words


def test_its_way_to_the_bill_works(runpod: FakeRunPod, gpu: RunPodGpu, project: Path) -> None:
    rent(gpu)
    gpu.release()
    assert re.search(r"syntone +1 pod +\$0\.05", run(block("gpunit spend"), project))


def test_its_way_to_release_without_syntone_works_on_the_music_folder(
    runpod: FakeRunPod, project: Path
) -> None:
    music = Path.home() / "Music/syntone"
    music.mkdir(parents=True)
    runpod.leave_behind(music, IMAGE)
    another = f"{IMAGE.split('@')[0]}@sha256:{'0' * 64}"  # an older image, that nobody noted down
    runpod.leave_behind(project, another)

    spec = project / "syntone.toml"
    run(block("gpunit down").replace("/tmp/syntone.toml", str(spec)), project)

    assert not runpod.pods
    assert not may_be_rented(music)
    RunPodGpu("", music, api=runpod.url).release()  # Syntone sees it, too


def test_what_it_says_of_a_damaged_file_is_so(
    runpod: FakeRunPod, project: Path, tmp_path: Path
) -> None:
    music = Path.home() / "Music/syntone"
    music.mkdir(parents=True)
    runpod.leave_behind(music, IMAGE)
    (music / ".gpunit/pod").write_text("")
    commands = block("gpunit down").replace("/tmp/syntone.toml", str(tmp_path / "syntone.toml"))
    failed = subprocess.run(
        ["sh", "-e"], input=commands, cwd=project, capture_output=True, text=True
    )
    (error,) = re.findall(r"If it ends with `(\w+)`", PAGE)
    assert error in failed.stderr

    (damaged,) = re.findall(r"`rm ~/Music/syntone/(.+?)`", PAGE)
    (music / damaged).unlink()
    run(commands, project)
    assert not runpod.pods
    assert not may_be_rented(music)


@pytest.mark.parametrize("page", [PAGE, PLAN], ids=["guide", "plan"])
def test_the_files_it_names_are_there(page: str) -> None:
    names = re.findall(r"`((?:docs|src|tests)/[\w/.]+)`", page)
    assert names
    for name in names:
        assert (PROJECT / name).is_file(), name
