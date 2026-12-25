import importlib


def test_the_package_can_be_imported() -> None:
    assert importlib.import_module("syntone").__name__ == "syntone"
