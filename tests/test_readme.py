"""The README, which a stranger reads first, says what is there."""

import json
import re
import tomllib
from pathlib import Path, PurePosixPath

import pytest

from copies import PROJECT, project_files
from syntone.gpu.runpod import money
from syntone.settings import Settings

README = (PROJECT / "README.md").read_text()
PACKAGE = json.loads((PROJECT / "web/package.json").read_text())


def without_blocks(page: str) -> str:
    return re.sub(r"^ *```.*?^ *```", "", page, flags=re.M | re.S)


def code(page: str) -> list[str]:
    """The code on a page of Markdown: its blocks, and the pieces within its lines."""
    blocks = re.findall(r"^ *```.*?\n(.*?)^ *```", page, re.M | re.S)
    return blocks + re.findall(r"`([^`]+)`", without_blocks(page))


def anchors(page: str) -> set[str]:
    """What GitHub makes of its headings: small letters, without signs, a `-` for each space."""
    return {
        re.sub(r"[^\w\- ]", "", heading.strip().lower()).replace(" ", "-")
        for heading in re.findall(r"^#+ (.+)$", without_blocks(page), re.M)
    }


PAGES = (
    "README.md",
    ".factory/README.md",
    "docs/gpu.md",
    ".factory/iterations/09-test-together.md",
)


@pytest.mark.parametrize("name", PAGES)
def test_each_link_to_this_project_leads_somewhere(name: str) -> None:
    files = set(project_files())  # by these names, for a Mac finds a file in any case
    places = files | {str(folder) for file in files for folder in PurePosixPath(file).parents}
    page = (PROJECT / name).read_text()
    links = [link for link in re.findall(r"\]\(([^)]+)\)", page) if "://" not in link]
    assert links

    for link in links:
        path, _, anchor = link.partition("#")
        target = PROJECT / name if not path else (PROJECT / name).parent / path
        there = target.resolve().relative_to(PROJECT.resolve()).as_posix()
        assert there in places, link
        if anchor:
            assert anchor in anchors((PROJECT / there).read_text()), link


def test_each_picture_has_words_for_who_cannot_see_it_and_none_lies_unused() -> None:
    shown = re.findall(r"!\[([^\]]*)\]\((docs/pictures/[^)]+)\)", README)
    there = [path for path in (PROJECT / "docs/pictures").rglob("*") if path.is_file()]

    # In git, or it would be with `git add`: an ignored one is seen on this machine only.
    assert {name for _, name in shown} <= set(project_files())
    assert {path.relative_to(PROJECT).as_posix() for path in there} == {name for _, name in shown}
    assert shown
    for words, name in shown:
        assert len(words.split()) > 5, name


def test_each_make_command_it_names_is_there() -> None:
    targets = re.findall(r"^([\w-]+):(?!=)", (PROJECT / "Makefile").read_text(), re.M)
    named = {name for piece in code(README) for name in re.findall(r"\bmake ([\w-]+)", piece)}

    assert {"practice", "start", "check"} <= named
    assert named <= set(targets)


def test_the_first_that_it_starts_is_practice() -> None:
    assert re.findall(r"^make \S+", "\n".join(code(README)), re.M)[0] == "make practice"


def version(words: str) -> tuple[int, ...]:
    """(24, 15, 0) of `24.15`."""
    parts = [int(part) for part in words.split(".")]
    return (*parts, 0, 0)[:3]


def choices(wanted: str) -> list[tuple[str, str]]:
    """What a range of npm gives to choose from: [("^", "22.22.2"), (">=", "26")] of
    `^22.22.2 || >=26`. `18` is every 18, as `^18` is."""
    found = []
    for choice in wanted.split(" || "):
        one = re.fullmatch(r"(\^|>=|) ?v?([\d.]+)", choice)
        assert one and (one[1] or one[2].isdecimal()), wanted  # no other kind is read here
        found.append((one[1] or "^", one[2]))
    return found


def takes(wanted: str, node: tuple[int, ...]) -> bool:
    return any(
        node >= version(first) and (sign == ">=" or node[0] == version(first)[0])
        for sign, first in choices(wanted)
    )


def test_the_web_app_takes_no_node_that_a_package_of_it_refuses() -> None:
    """Or `npm ci`, the first thing that `make practice` does, ends with EBADENGINE."""
    packages = json.loads((PROJECT / "web/package-lock.json").read_text())["packages"]
    ours = PACKAGE["engines"]["node"]
    assert packages.pop("")["engines"]["node"] == ours
    wanted = {name: one["engines"]["node"] for name, one in packages.items() if "engines" in one}
    assert wanted

    # A range begins at a version that it names and ends at a new major one. So what holds for these
    # holds for each version between them.
    named = {version(first) for one in (ours, *wanted.values()) for _, first in choices(one)}
    edges = named | {(major + 1, 0, 0) for major, *_ in named}
    refused = {
        (edge, name)
        for edge in edges
        if takes(ours, edge)
        for name, one in wanted.items()
        if not takes(one, edge)
    }
    assert not refused


def test_the_node_it_asks_for_is_the_one_that_the_web_app_needs() -> None:
    *older, (sign, newest) = choices(PACKAGE["engines"]["node"])
    assert sign == ">="
    assert {sign for sign, _ in older} == {"^"}

    from_on = [f"{version(first)[0]} from {first.removesuffix('.0')} on" for _, first in older]
    newest = re.sub(r"(\.0)+$", "", newest)  # 26.3 stays: 26.0 is refused then
    assert f"Node {', '.join(from_on)}, or {newest} and later" in " ".join(README.split())


def test_the_start_that_the_spend_limit_leaves_room_for_is_the_one_of_the_code() -> None:
    assert f"up to {money.STARTING // 60} minutes is taken off first" in " ".join(README.split())


def test_the_folder_and_the_address_it_names_are_the_ones_of_a_plain_start() -> None:
    plain, practice = Settings.read({}), Settings.read({"SYNTONE_PRACTICE": "1"})

    assert f"http://127.0.0.1:{plain.port}" in README
    for folder in plain.folder, practice.folder:
        assert f"`~/{folder.relative_to(Path.home())}`" in README
    assert f"{practice.practice_speed} times as fast" in README


def test_the_licence_is_mit_wherever_it_is_named() -> None:
    lock = json.loads((PROJECT / "web/package-lock.json").read_text())
    project = tomllib.loads((PROJECT / "pyproject.toml").read_text())["project"]

    assert (PROJECT / "LICENSE").read_text().startswith("MIT License\n")
    assert "[MIT](LICENSE)" in README
    assert project["license"] == PACKAGE["license"] == lock["packages"][""]["license"] == "MIT"
