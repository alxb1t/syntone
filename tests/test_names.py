"""A track's seed gives it a two-word name, as in the design: "Slow Lantern"."""

import os
import subprocess
import sys
from collections.abc import Callable, Iterable
from itertools import pairwise

import pytest

from syntone.names import ADJECTIVES, NOUNS, name_for

# The seeds of the operator's first three tracks.
FIRST_SEEDS = (530178416, 482180281, 2054019833)

EVERY_NAME = {f"{adjective} {noun}" for adjective in ADJECTIVES for noun in NOUNS}


def test_the_first_three_tracks_get_three_different_two_word_names() -> None:
    names = [name_for(seed, ()) for seed in FIRST_SEEDS]

    assert len(set(names)) == 3
    assert all(len(name.split()) == 2 for name in names), names


@pytest.mark.parametrize("words", [ADJECTIVES, NOUNS], ids=["adjectives", "nouns"])
def test_a_list_has_at_least_100_single_capitalised_words_and_none_twice(
    words: tuple[str, ...],
) -> None:
    assert len(words) >= 100
    assert len(set(words)) == len(words)
    assert [word for word in words if not (word.isalpha() and word == word.capitalize())] == []


def test_no_name_is_longer_than_24_characters_without_its_number() -> None:
    assert len(f"{max(ADJECTIVES, key=len)} {max(NOUNS, key=len)}") <= 24


def test_no_word_is_in_both_lists_so_no_name_says_it_twice() -> None:
    assert set(ADJECTIVES) & set(NOUNS) == set()


@pytest.mark.parametrize("name", ["Slow Lantern", "Glass Harbour", "Night Freight", "Iron Tide"])
def test_the_names_in_the_design_can_be_given(name: str) -> None:
    adjective, noun = name.split()

    assert adjective in ADJECTIVES
    assert noun in NOUNS


@pytest.mark.parametrize("seed", [0, 2**31 - 1])
def test_the_ends_of_the_seed_range_give_a_name(seed: int) -> None:
    adjective, noun = name_for(seed, ()).split()

    assert adjective in ADJECTIVES
    assert noun in NOUNS


def test_neighbouring_seeds_share_no_word() -> None:
    names = [name_for(seed, ()).split() for seed in range(1_000)]

    assert [pair for pair in pairwise(names) if set(pair[0]) & set(pair[1])] == []


def test_as_many_seeds_in_a_row_as_there_are_names_give_every_name() -> None:
    names = {name_for(seed, ()) for seed in range(len(EVERY_NAME))}

    assert names == EVERY_NAME


def test_a_taken_name_gives_the_next_in_the_fixed_order() -> None:
    first, second, third = (name_for(seed, ()) for seed in (7, 8, 9))

    assert name_for(7, [first]) == second
    assert name_for(7, [first, second]) == third
    assert name_for(7, [second]) == first


def test_1000_names_made_one_after_another_are_all_different() -> None:
    taken: list[str] = []
    for _ in range(1_000):
        taken.append(name_for(FIRST_SEEDS[0], taken))

    assert len(set(taken)) == 1_000


def test_the_only_name_left_is_found_from_any_seed() -> None:
    assert {name_for(seed, EVERY_NAME - {"Iron Tide"}) for seed in FIRST_SEEDS} == {"Iron Tide"}


def test_with_every_name_taken_a_number_is_added() -> None:
    seed = FIRST_SEEDS[0]
    first, second = name_for(seed, ()), name_for(seed + 1, ())
    every_2 = {f"{name} 2" for name in EVERY_NAME}

    assert name_for(seed, EVERY_NAME) == f"{first} 2"
    assert name_for(seed, EVERY_NAME | {f"{first} 2"}) == f"{second} 2"
    assert name_for(seed, EVERY_NAME | every_2) == f"{first} 3"


@pytest.mark.parametrize("container", [list, tuple, set, frozenset, dict.fromkeys, iter])
def test_the_order_and_the_container_of_the_taken_names_do_not_matter(
    container: Callable[[list[str]], Iterable[str]],
) -> None:
    taken = [name_for(seed, ()) for seed in range(20)]

    assert name_for(0, container(taken)) == name_for(20, ())
    assert name_for(0, container(taken[::-1])) == name_for(20, ())


def test_another_python_process_gives_the_same_names() -> None:
    taken = {name_for(seed, ()) for seed in FIRST_SEEDS}
    code = (
        "from syntone.names import name_for\n"
        f"for seed in {FIRST_SEEDS}: print(name_for(seed, {taken}))"
    )

    printed = {
        subprocess.run(
            [sys.executable, "-c", code],
            env=os.environ | {"PYTHONHASHSEED": hash_seed},
            capture_output=True,
            text=True,
            check=True,
        ).stdout
        for hash_seed in ("1", "2")
    }

    assert printed == {"".join(f"{name_for(seed, taken)}\n" for seed in FIRST_SEEDS)}
