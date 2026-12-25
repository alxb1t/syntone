"""The prototype's working name stays in `.factory/`, where the prototype is."""

from copies import PROJECT, project_files

WORKING_NAME = "_".join(["focus", "music"])  # in two pieces, or this file would hold it


def test_the_working_name_is_nowhere_outside_the_factory() -> None:
    names = [name for name in project_files() if not name.startswith(".factory/")]
    assert "pyproject.toml" in names

    holding = [
        name
        for name in names
        if WORKING_NAME in name.lower()
        or WORKING_NAME.encode() in (PROJECT / name).read_bytes().lower()
    ]

    assert holding == []
