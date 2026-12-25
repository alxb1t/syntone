"""The library is read and changed through `open_library`, by two apps at the same time."""

import sqlite3
import threading
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace
from datetime import UTC, datetime, timedelta, timezone
from itertools import product
from pathlib import Path

import pytest

from syntone.database import UPGRADES, open_database
from syntone.library import (
    Category,
    Library,
    Measurement,
    NoSuchTrack,
    Player,
    Preset,
    PresetExists,
    Pulse,
    Selection,
    Verdict,
    open_library,
)
from syntone.names import name_for
from tracks import LANTERN, MEASURED, NOON, another


@pytest.fixture
def library(tmp_path: Path) -> Iterator[Library]:
    with open_library(tmp_path) as library:
        yield library


# What a new library holds


def test_a_new_library_has_the_categories_the_moods_and_no_track(library: Library) -> None:
    assert library.categories() == [
        Category("Electronic", 200),
        Category("Classical", 25),
        Category("Cinematic", 285),
    ]
    assert library.moods() == ["Calm", "Steady", "Driving"]
    assert library.tracks() == []


def test_a_new_library_has_a_preset_for_each_category_and_mood(library: Library) -> None:
    presets = library.presets()

    cells = [(preset.category, preset.mood) for preset in presets]
    assert cells == list(product([c.name for c in library.categories()], library.moods()))
    assert len({preset.name for preset in presets}) == len({p.prompt for p in presets}) == 9
    for preset in presets:
        assert preset.prompt.startswith("instrumental ")
        assert "no vocals" in preset.prompt
        assert preset.length == 300
        # A whole number of pulses in each beat gives about 16 a second.
        beat = 60 / preset.tempo
        assert round(16 * beat) / beat == pytest.approx(16, rel=0.05), preset.name


def test_a_library_of_before_the_starter_presets_gets_them_and_keeps_its_own(
    tmp_path: Path,
) -> None:
    with closing(open_database(tmp_path / "syntone.db", UPGRADES[:2])) as database:
        database.execute(
            "INSERT INTO presets VALUES ('Glass grid', 'my own', 'Classical', 'Calm', 60, 300)"
        )

    with open_library(tmp_path) as library:
        presets = {preset.name: preset for preset in library.presets()}

    assert presets["Glass grid"].prompt == "my own"
    assert len(presets) == 9


def test_a_new_library_plays_everything_at_medium(library: Library) -> None:
    assert library.player() == Player(Selection(), Pulse.MEDIUM)


# Tracks


def test_a_track_added_is_there_with_a_two_word_name_and_no_verdict(library: Library) -> None:
    added = library.add(LANTERN)

    assert added.name == added.given_name == name_for(LANTERN.seed, ())
    assert {name: getattr(added, name) for name in vars(LANTERN)} == vars(LANTERN)
    assert (added.liked, added.heard, added.not_for_me_at, added.own_name) == (
        False,
        False,
        None,
        None,
    )
    assert added.measured is None
    assert library.track(LANTERN.id) == added
    assert library.tracks() == [added]


def test_a_track_is_still_there_when_the_library_is_opened_again(tmp_path: Path) -> None:
    with open_library(tmp_path) as library:
        added = library.add(LANTERN, MEASURED)
    with open_library(tmp_path) as library:
        assert library.track(LANTERN.id) == added


def test_no_track_gets_a_name_that_another_was_given_or_has_as_its_own(library: Library) -> None:
    first = name_for(LANTERN.seed, [])
    second = name_for(LANTERN.seed, [first])
    third = name_for(LANTERN.seed, [first, second])
    given = library.add(another(1, seed=LANTERN.seed))
    library.set_own_name(given.id, second)

    assert given.name == first
    assert library.add(LANTERN).name == third


def test_two_that_add_at_the_same_time_give_different_names(tmp_path: Path) -> None:
    open_library(tmp_path).close()
    ready = threading.Barrier(4)

    def add(number: int) -> None:
        with open_library(tmp_path) as library:
            ready.wait()
            for second in range(5):
                library.add(another(10 * number + second, seed=LANTERN.seed))

    adding = [threading.Thread(target=add, args=(number,)) for number in range(4)]
    for thread in adding:
        thread.start()
    for thread in adding:
        thread.join()

    with open_library(tmp_path) as library:
        assert len({track.name for track in library.tracks()}) == 20


def test_the_newest_track_comes_first(library: Library) -> None:
    for number, day in enumerate((2, 3, 1)):
        library.add(another(number, made_at=datetime(2026, 3, day, tzinfo=UTC)))

    assert [track.made_at.day for track in library.tracks()] == [3, 2, 1]


def test_a_time_keeps_its_moment_whatever_zone_it_came_in(library: Library) -> None:
    here = datetime(2026, 12, 21, 19, 25, 7, tzinfo=timezone(timedelta(hours=2)))

    assert library.add(another(1, made_at=here)).made_at == here


def test_a_time_without_a_zone_is_refused(library: Library) -> None:
    with pytest.raises(ValueError, match="zone"):
        library.add(another(1, made_at=datetime(2026, 3, 1)))

    assert library.tracks() == []


@pytest.mark.parametrize(
    "changes",
    [
        {"category": "Polka"},
        {"mood": "Frantic"},
        {"id": "../20260301-090000-electronic"},
        {"id": "20260301-090000-"},
        {"id": "lantern"},
        {"id": LANTERN.id},
    ],
    ids=str,
)
def test_a_track_that_does_not_fit_is_refused(library: Library, changes: dict) -> None:
    library.add(LANTERN)

    with pytest.raises(sqlite3.IntegrityError):
        library.add(another(1, **changes))

    assert len(library.tracks()) == 1


def test_the_audio_of_a_track_is_in_the_music_folder(library: Library, tmp_path: Path) -> None:
    assert library.audio(LANTERN.id) == tmp_path / "library/20260301-090000-electronic.flac"


# Measured facts


def test_what_was_measured_is_read_back(library: Library) -> None:
    library.add(LANTERN)
    library.set_measured(LANTERN.id, MEASURED)

    assert library.track(LANTERN.id).measured == MEASURED


def test_a_silent_track_is_measured_too(library: Library) -> None:
    silence = Measurement(
        length=10.0,
        sample_rate=48_000,
        loudness=None,
        tempo=None,
        first_beat=None,
        beats=(),
        beat_fit=None,
    )

    assert library.add(LANTERN, silence).measured == silence


def test_measuring_leaves_the_verdicts_alone(library: Library) -> None:
    library.add(LANTERN)
    library.set_liked(LANTERN.id, True)
    library.set_not_for_me(LANTERN.id, NOON)
    library.set_own_name(LANTERN.id, "Mine")
    before = library.track(LANTERN.id)

    library.set_measured(LANTERN.id, MEASURED)

    assert library.track(LANTERN.id) == replace(before, measured=MEASURED)


# Verdicts


def test_a_like_is_set_and_taken_back(library: Library) -> None:
    library.add(LANTERN)

    library.set_liked(LANTERN.id, True)
    assert library.track(LANTERN.id).liked

    library.set_liked(LANTERN.id, False)
    assert not library.track(LANTERN.id).liked


def test_not_for_me_has_its_time_and_the_track_comes_back_as_it_was(library: Library) -> None:
    library.add(LANTERN)
    library.set_liked(LANTERN.id, True)
    library.set_own_name(LANTERN.id, "Mine")
    before = library.track(LANTERN.id)

    library.set_not_for_me(LANTERN.id, NOON)
    assert library.track(LANTERN.id) == replace(before, not_for_me_at=NOON)

    library.set_not_for_me(LANTERN.id, None)
    assert library.track(LANTERN.id) == before


def test_a_track_kept_is_heard_and_that_can_be_taken_back(library: Library) -> None:
    library.add(LANTERN)

    library.set_heard(LANTERN.id, True)
    assert library.track(LANTERN.id).heard

    library.set_heard(LANTERN.id, False)
    assert not library.track(LANTERN.id).heard


def test_a_like_and_not_for_me_count_as_heard_and_taking_them_back_does_not_change_that(
    library: Library,
) -> None:
    liked, removed, named = (library.add(another(number)).id for number in range(3))

    library.set_liked(liked, True)
    library.set_liked(liked, False)
    library.set_not_for_me(removed, NOON)
    library.set_not_for_me(removed, None)
    library.set_own_name(named, "Mine")

    assert library.track(liked).heard
    assert library.track(removed).heard
    assert not library.track(named).heard


def test_a_new_track_gets_each_verdict_of_the_audition_and_is_new_again(library: Library) -> None:
    library.add(LANTERN)
    library.set_own_name(LANTERN.id, "Mine")
    new = library.track(LANTERN.id)
    assert new.verdict == Verdict.NEW

    library.set_verdict(LANTERN.id, Verdict.LIKED, NOON)
    assert library.track(LANTERN.id) == replace(new, heard=True, liked=True)
    assert library.track(LANTERN.id).verdict == Verdict.LIKED

    library.set_verdict(LANTERN.id, Verdict.KEPT, NOON)
    assert library.track(LANTERN.id) == replace(new, heard=True)
    assert library.track(LANTERN.id).verdict == Verdict.KEPT

    library.set_verdict(LANTERN.id, Verdict.NOT_FOR_ME, NOON)
    assert library.track(LANTERN.id) == replace(new, heard=True, not_for_me_at=NOON)
    assert library.track(LANTERN.id).verdict == Verdict.NOT_FOR_ME

    library.set_verdict(LANTERN.id, Verdict.NEW, NOON)
    assert library.track(LANTERN.id) == new


def test_a_verdict_given_elsewhere_is_one_of_the_audition_too(library: Library) -> None:
    liked, removed, both, brought_back = (library.add(another(number)).id for number in range(4))
    library.set_liked(liked, True)
    library.set_not_for_me(removed, NOON)
    library.set_liked(both, True)
    library.set_not_for_me(both, NOON)
    library.set_not_for_me(brought_back, NOON)
    library.set_not_for_me(brought_back, None)

    verdicts = [library.track(id).verdict for id in (liked, removed, both, brought_back)]
    assert verdicts == [Verdict.LIKED, Verdict.NOT_FOR_ME, Verdict.NOT_FOR_ME, Verdict.KEPT]


def test_the_new_tracks_are_counted_until_they_are_judged(library: Library) -> None:
    assert library.new_tracks() == 0
    for number in range(6):
        library.add(another(number), MEASURED)
    library.add(another(6))  # it is measured still, and cannot be judged yet
    library.set_heard(another(0).id, True)
    library.set_liked(another(1).id, True)
    library.set_not_for_me(another(2).id, NOON)
    library.set_own_name(another(3).id, "Thin Wire")
    assert library.new_tracks() == 3

    library.set_liked(another(1).id, False)
    library.set_not_for_me(another(2).id, None)
    assert library.new_tracks() == 3
    library.set_verdict(another(0).id, Verdict.NEW, NOON)
    assert library.new_tracks() == 4


def test_an_own_name_is_shown_in_place_of_the_given_one(library: Library) -> None:
    given = library.add(LANTERN).name

    library.set_own_name(LANTERN.id, "Mine")
    assert library.track(LANTERN.id).name == "Mine"
    assert library.track(LANTERN.id).given_name == given

    library.set_own_name(LANTERN.id, None)
    assert library.track(LANTERN.id).name == given


def test_an_empty_own_name_is_refused(library: Library) -> None:
    library.add(LANTERN)

    with pytest.raises(sqlite3.IntegrityError):
        library.set_own_name(LANTERN.id, "  ")


def test_a_track_that_is_not_there_is_said(library: Library) -> None:
    for ask in (
        lambda: library.track("20260301-090000-none"),
        lambda: library.set_measured("20260301-090000-none", MEASURED),
        lambda: library.set_liked("20260301-090000-none", True),
        lambda: library.set_not_for_me("20260301-090000-none", None),
        lambda: library.set_verdict("20260301-090000-none", Verdict.KEPT, NOON),
    ):
        with pytest.raises(NoSuchTrack, match="20260301-090000-none"):
            ask()


# Presets, selection and pulse


def test_a_preset_is_saved_and_removed(library: Library) -> None:
    starters = library.presets()
    preset = Preset("Rain drive", "soft kick, warm pads", "Electronic", "Steady", 120, 300)

    library.save_preset(preset)
    assert library.presets() == [*starters, preset]

    library.remove_preset(preset.name)
    library.remove_preset(preset.name)  # it is gone already
    assert library.presets() == starters


def test_a_preset_never_replaces_the_one_that_has_its_name(library: Library) -> None:
    starters = library.presets()

    with pytest.raises(PresetExists, match="Glass grid"):
        library.save_preset(replace(starters[0], name="Glass grid"))

    assert library.presets() == starters


@pytest.mark.parametrize(
    "selection",
    [
        Selection(favourites=True),
        Selection(category="Cinematic"),
        Selection(mood="Calm"),
        Selection(category="Cinematic", mood="Calm"),
        Selection(),
    ],
    ids=str,
)
def test_the_last_selection_is_kept(library: Library, selection: Selection) -> None:
    library.set_selection(Selection(category="Classical", mood="Driving"))
    library.set_selection(selection)

    assert library.player() == Player(selection, Pulse.MEDIUM)


def test_favourites_goes_with_no_category_and_no_mood(library: Library) -> None:
    with pytest.raises(sqlite3.IntegrityError):
        library.set_selection(Selection(favourites=True, mood="Calm"))

    assert library.player().selection == Selection()


@pytest.mark.parametrize("pulse", Pulse)
def test_the_pulse_strength_is_kept(library: Library, pulse: Pulse) -> None:
    library.set_selection(Selection(mood="Calm"))
    library.set_pulse(pulse)

    assert library.player() == Player(Selection(mood="Calm"), pulse)


def test_nothing_is_left_of_what_was_said_of_a_track_that_is_deleted(
    library: Library, tmp_path: Path
) -> None:
    library.add(LANTERN)
    library.set_liked(LANTERN.id, True)

    with closing(open_database(tmp_path / "syntone.db")) as database:
        database.execute("DELETE FROM tracks")

        assert database.execute("SELECT count(*) FROM verdicts").fetchone() == (0,)


# Two apps on one file, and the threads of one of them


def test_a_library_can_be_opened_on_one_thread_and_used_and_closed_on_others(
    tmp_path: Path,
) -> None:
    """As FastAPI does with one that a dependency opens for a request."""
    with ThreadPoolExecutor(1) as one, ThreadPoolExecutor(1) as other:
        library = one.submit(open_library, tmp_path).result()
        other.submit(library.add, LANTERN).result()
        assert [track.id for track in one.submit(library.tracks).result()] == [LANTERN.id]
        other.submit(library.close).result()


def test_one_app_writes_while_the_other_is_reading(library: Library, tmp_path: Path) -> None:
    library.add(LANTERN)
    with sqlite3.connect(tmp_path / "syntone.db") as other:
        other.execute("BEGIN")
        assert other.execute("SELECT count(*) FROM verdicts").fetchone() == (0,)
        library.set_liked(LANTERN.id, True)
        # The other goes on reading what was there when it began.
        assert other.execute("SELECT count(*) FROM verdicts").fetchone() == (0,)
    other.close()


def test_a_write_waits_for_the_one_of_the_other_app(library: Library, tmp_path: Path) -> None:
    library.add(LANTERN)
    other = sqlite3.connect(tmp_path / "syntone.db", autocommit=True, check_same_thread=False)
    other.execute("BEGIN IMMEDIATE")
    end = threading.Timer(0.3, other.execute, ["COMMIT"])
    end.start()

    library.set_liked(LANTERN.id, True)

    end.join()
    other.close()
    assert library.track(LANTERN.id).liked
