"""The image that the GPU runs is built by GitHub, from pinned parts, and rented by its digest."""

import re
import subprocess
import tomllib

from copies import PROJECT, clean_environment
from syntone.gpu.runpod import BUILT_FROM, IMAGE

DOCKERFILE = (PROJECT / "image/Dockerfile").read_text()
WORKFLOW = (PROJECT / ".github/workflows/image.yml").read_text()
AGAIN = """The image that is pinned was not built from the files in image/ as they are now.
Commit these files, then build it and pin it again:

    git push
    make image      # GitHub builds it, in about half an hour
    make pin        # once that run is green; then commit image.txt
"""


def built_from() -> str:
    """The checksum of the files the image is built from, as the workflow takes it."""
    command = ["make", "--silent", "image-files"]
    environment = clean_environment()
    run = subprocess.run(command, cwd=PROJECT, env=environment, capture_output=True, text=True)
    return run.stdout.strip()


def test_the_pinned_image_was_built_from_these_files() -> None:
    assert built_from() == BUILT_FROM, AGAIN
    assert re.fullmatch(r"ghcr\.io/alxb1t/syntone@sha256:[0-9a-f]{64}", IMAGE), AGAIN


def test_the_checksum_covers_every_file_that_is_in_the_image() -> None:
    made = re.search(r"^image-files:\n\t(.+)$", (PROJECT / "Makefile").read_text(), flags=re.M)
    copied = re.findall(r"^COPY (.+) \S+$", DOCKERFILE, flags=re.M)
    assert made
    assert re.findall(r"\w+\.py|Dockerfile", made[1]) == ["Dockerfile", *" ".join(copied).split()]


def test_all_that_the_image_is_made_of_is_pinned() -> None:
    images = re.findall(r"^FROM (\S+)|\bfrom=([^\s,]+)", DOCKERFILE, flags=re.M)
    assert len(images) == 2
    for image in map("".join, images):
        assert re.search(r"@sha256:[0-9a-f]{64}$", image), image
    added = re.findall(r"^ADD (.+)$", DOCKERFILE, flags=re.M)
    assert len(added) == 2
    for source in added:
        assert re.search(r"--checksum=sha256:[0-9a-f]{64} |\.git#[0-9a-f]{40} ", source), source


def test_ssh_lets_root_in() -> None:
    """Void gives root a shell that its base image does not have, and sshd refuses such a user."""
    assert re.findall(r"\busermod --shell (\S+) root\b", DOCKERFILE) == ["/bin/sh"]


def test_one_run_tries_the_whole_image_and_publishes_it_only_when_all_is_well() -> None:
    build, _ = WORKFLOW.split("\n  public:\n")
    names = re.findall(r"^      - name: (.+)$", build, flags=re.M)
    steps = dict(zip(names, re.split(r"^      - name: .+$", build, flags=re.M)[1:], strict=True))
    goes_on = "\n        if: ${{ !cancelled() && steps.build.outcome == 'success' }}\n"
    first, last = names.index("Build") + 1, names.index("Publish")
    assert last - first >= 5
    assert [name for name in names if goes_on in steps[name]] == names[first:last]


def test_whether_it_is_public_can_be_asked_again_later() -> None:
    """A job that is run again has another attempt number, so it cannot go by the image's tag."""
    build, public = WORKFLOW.split("\n  public:\n")
    assert "github.run_attempt" in build
    assert "needs.build.outputs.published" in public
    assert "$IMAGE" not in public


def test_the_workflow_takes_its_actions_by_commit() -> None:
    actions = re.findall(r"uses: (\S+)", WORKFLOW)
    assert actions
    for action in actions:
        assert re.search(r"@[0-9a-f]{40}$", action), action


def test_the_image_and_the_app_have_the_same_gpunit() -> None:
    project = tomllib.loads((PROJECT / "pyproject.toml").read_text())
    tag = project["tool"]["uv"]["sources"]["gpunit"]["tag"]
    assert f"https://raw.githubusercontent.com/alxb1t/gpunit/{tag}/boot/boot.py" in DOCKERFILE
