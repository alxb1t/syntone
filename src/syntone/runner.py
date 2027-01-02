"""Runs a session: rents a GPU, makes the batch, copies and measures it, and gives the GPU back.

A session has three threads. The *maker* goes from step to step with the GPU. The *measurer*
measures each track as it lands, so that the GPU, which costs money, never waits for that. The
*keeper* waits for the session's end, whatever brings it: the maker is done or has failed, Stop now,
the limit, quit. It alone releases the GPU, which also ends what the maker is at, and goes on until
the provider has confirmed it. So nothing that goes wrong elsewhere keeps a GPU rented.

A release that is not confirmed is tried again without anybody asking, after pauses that get longer,
until it is confirmed or Syntone ends. That goes on once the limit is spent, too: the GPU should
have stopped itself by then, which nobody has seen, and a stopped one is still to be deleted.

A track that the disk of this computer does not take, or for which there is no library any more,
ends the session, as the next one would be paid for and lost in the same way; and no GPU is asked
for while the library is gone, or its disk has too little room for the batch. A database that is
busy ends nothing: the maker writes again for a while. Nor does a track that cannot be measured now:
it stays as it is, and the next start measures it.
"""

import logging
import sqlite3
import time
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime
from functools import partial
from math import ceil, floor
from pathlib import Path
from queue import SimpleQueue
from shutil import disk_usage
from threading import Event, Lock, Thread

from syntone.clock import Clock
from syntone.database import DatabaseRefused, NoLibrary
from syntone.gpu import (
    CannotRent,
    Gpu,
    GpuError,
    GpuFailed,
    NoStock,
    NotWritten,
    Offer,
    Order,
    Rental,
    Step,
)
from syntone.library import NewTrack, NoSuchTrack, NotAudio, find_library, open_library
from syntone.session import (
    Batch,
    Ending,
    NoSuchSession,
    Session,
    SessionEnding,
    SessionRunning,
    Sessions,
    SessionTrack,
    State,
    StepName,
    TrackState,
    open_sessions,
)
from syntone.trouble import trouble

log = logging.getLogger(__name__)

STEPS = {Step.STARTING: StepName.STARTING, Step.LOADING: StepName.LOADING}

# Seconds on the clock of the session.
NEXT_TRY = 30  # for a GPU, while there is none
# A minute at most, as `Gpu` says, and some to come to it. The page counts it too, in
# web/src/make/estimate.ts.
RELEASE_TAKES = 70
# After a release that was not confirmed. Each pause is twice the one before, as those of the GPU's
# own helper are, in `gpu/runpod/__main__.py`; when quitting each is the first one.
NEXT_RELEASE = 5
LONGEST_PAUSE = 5 * 60
DAY = 24 * 3600  # so long a GPU of which nothing is known is taken to run

RELEASES_WHEN_QUITTING = 3  # so many are tried; the next start goes on
NEXT_WRITE = 5.0  # real seconds, after the database could not be written
# Real seconds for which the maker tries a busy database again, and from one try to the next. Each
# try waits by itself, as long as `database.PATIENCE` says.
BUSY_FOR = 60.0
NEXT_BUSY_TRY = 0.1

# What a track takes on the disk at most: 48 kHz, 24 bit, stereo. As FLAC it is smaller.
BYTES_A_SECOND = 48_000 * 3 * 2

# What the id of a track begins with: when it was made, as a local time, for whoever sees the file.
# Nothing reads it back: an hour comes twice in autumn, and the computer may go to another zone.
ID_TIME = "%Y%m%d-%H%M%S"

CRASHED = "Syntone ended without releasing the GPU. The cost is the most it can have been."
NO_MORE = "No more tracks were made: they would be lost in the same way."
NOT_OVER = (
    "The GPU is released, but the end of the session cannot be written: {why}. Syntone tries again "
    "by itself."
)
NOT_MEASURED = (
    "Track {number} is copied, but could not be measured yet. Syntone tries again at its next "
    "start."
)


class Quitting(Exception):
    """No session begins any more."""


class NotGivenBack(Exception):
    """An earlier GPU is not confirmed as released, or an earlier session not known. The text says
    so, to the operator."""


class Runner:
    """Runs one session at a time on `gpu`, for the library in `folder`. Any thread may ask it.

    `clock` is the one of the session: its steps and its cost go by it.
    """

    def __init__(self, folder: Path, gpu: Gpu, clock: Clock) -> None:
        self.folder = folder
        self._gpu = gpu
        self._clock = clock
        self._lock = Lock()  # held while a run begins
        # The newest of this process. One that cannot begin is taken back, and then it is the one
        # before again: so without the lock it is read only once.
        self._run: _Run | None = None
        self._quitting = False

    def recover(self) -> None:
        """Release what an earlier process may have rented, and bring its session to an end. To be
        called before anything else. It returns at once, and goes on by itself."""
        with self._lock:
            self._run = _Run(self.folder, self._gpu, self._clock)
            self._run.start()

    def offers(self) -> list[Offer]:
        return self._gpu.offers()

    def start(self, batch: Batch) -> Session:
        """Begin a session, which then runs by itself. Raises SessionRunning while one does,
        NotGivenBack and Quitting; and as `open_library` does, when there is no whole library for
        its tracks: then none is begun."""
        with self._lock:
            if self._quitting:
                raise Quitting
            if self._run and not self._run.session:  # what an earlier process left
                if self.unconfirmed:
                    raise NotGivenBack("The release of the GPU before is not confirmed.")
                if self.releasing:
                    raise NotGivenBack("The GPU before is still being released. Try again soon.")
                if not self._run.looked:  # it would take this session for the earlier one
                    raise NotGivenBack("The session before could not be read yet. Try again soon.")
            open_library(self.folder).close()
            if self._run and self._run.session and not self._run.given_back.is_set():
                raise SessionRunning  # also when its database was put back from before it
            began = self._clock.now()
            with open_sessions(self.folder) as sessions:
                session = sessions.begin(batch)
                before = self._run
                # Its threads are at work before `start` returns, and it can be stopped by then.
                self._run = _Run(self.folder, self._gpu, self._clock, session, began)
                try:
                    self._run.start()
                except RuntimeError as wrong:  # without its keeper nothing would ever end it
                    log.exception("beginning")
                    self._run = before
                    return _not_begun(sessions, session, _sentence(wrong))
            return session

    def stop(self, id: int) -> None:
        """End the session: stop it now, or give up waiting for a GPU. One that has ended already
        stays as it is. Raises LookupError when it is not the newest one."""
        run = self._run
        if not run or not run.session or run.session.id != id:
            raise LookupError(id)
        run.stop()

    def release_again(self) -> None:
        """After a release that was not confirmed, have the next try come at once."""
        run = self._run
        if run:
            run.again.set()

    @property
    def unconfirmed(self) -> bool:
        """Whether the last release was not confirmed, and none has been since."""
        run = self._run
        return bool(run and run.unconfirmed)

    @property
    def knows_release(self) -> bool:
        """Whether a no of `unconfirmed` counts: not while an earlier session could not be read yet,
        which may have a GPU."""
        run = self._run
        return not run or run.looked or run.unconfirmed or run.session is not None

    @property
    def why_not_released(self) -> str | None:
        """Why the last release was not confirmed, as a sentence; None once one is."""
        run = self._run
        return run.why_not_released if run else None

    @property
    def should_have_stopped(self) -> bool:
        """While a release is not confirmed: whether its GPU should have stopped itself by now."""
        run = self._run
        return bool(run and run.unconfirmed and run.should_have_stopped)

    @property
    def releasing(self) -> bool:
        """Whether the provider is being asked for a release now."""
        run = self._run
        return bool(run and (run.releasing or run.unconfirmed and run.again.is_set()))

    def quit(self) -> None:
        """End the session, and begin none any more. It returns at once: see `given_back`."""
        with self._lock:
            self._quitting = True
            if self._run:
                self._run.quit()

    def given_back(self, seconds: float) -> bool:
        """Block until the GPU is released, or after `quit` until that was tried often enough; at
        most so many real seconds. Says whether that is so; `unconfirmed` says which."""
        run = self._run
        return not run or run.given_back.wait(seconds)

    def clock(self, session: Session) -> float:
        """The session's clock, now or as it was at the end."""
        run = self._run
        if run and run.session and run.session.id == session.id:
            return session.clock(run.now())
        return session.clock()

    def known(self, session: Session) -> Session:
        """The session as it was read, but released when that is confirmed and not written yet."""
        run = self._run
        if run and run.session and run.session.id == session.id:
            return run.known(session)
        return session

    def why_none(self, session: Session) -> str | None:
        """While it tries to rent a GPU: why the last try failed, when it was not, or may not have
        been, for lack of stock."""
        run = self._run
        if run and run.session and run.session.id == session.id:
            return run.why_none
        return None

    def why_not_over(self, session: Session) -> str | None:
        """Once its GPU is released: why the last try to write its end failed, as a sentence. None
        when it did not, and when it is over."""
        run = self._run
        if run and run.session and run.session.id == session.id:
            return run.why_not_over
        return None

    def wait(self, seconds: float | None = None) -> bool:
        """Block until no session runs, at most so many real seconds. Says whether none does."""
        with self._lock:  # a keeper that has not begun cannot be waited for
            run = self._run
        if not run:
            return True
        run.keeper.join(seconds)
        return not run.keeper.is_alive()


class _Run:
    """One session, from its first step to its last track measured; or without one that `began`,
    what is left of an earlier process."""

    def __init__(
        self,
        folder: Path,
        gpu: Gpu,
        clock: Clock,
        session: Session | None = None,
        began: float | None = None,
    ) -> None:
        self.session = session
        self.looked = False  # whether there is an earlier session is known
        self.again = Event()  # the release is to be tried once more
        self.unconfirmed = False
        self.why_not_released: str | None = None  # see the one of `Runner`, as the next
        self.releasing = began is None
        # When the last release was confirmed: on the clock of the runner, and which time of day.
        self.released: tuple[float, datetime] | None = None
        self.why_none: str | None = None  # see the one of `Runner`, as the next
        self.why_not_over: str | None = None
        self.given_back = Event()
        self.keeper = Thread(target=self._keep, name="keeper", daemon=True)
        self._folder = folder
        self._gpu = gpu
        self._clock = clock
        self._began = began
        self._lock = Lock()  # held while the ending is set
        self._ending: tuple[Ending, str | None] | None = None  # the first one stays
        self._ended = Event()  # nothing more is to be made
        self._quitting = Event()
        self._maybe_rented = False  # until a GPU is asked for, and when none was rented
        # An earlier process has written down a rental that nobody released. See `Gpu.release`.
        self._maybe_lost = False
        self._rental: tuple[Rental, float] | None = None  # and since when, on the session's clock
        # When its release was first tried, on the clock of the runner; until then, since now.
        self._releasing_since = clock.now()
        self._no_alarm: Callable[[], None] = lambda: None  # takes back the one for the limit
        self._copied: SimpleQueue[SessionTrack | None] = SimpleQueue()  # to be measured
        self._maker = Thread(target=self._make, name="maker", daemon=True)
        self._measurer = Thread(target=self._measure_all, name="measurer", daemon=True)

    def start(self) -> None:
        self.keeper.start()

    def now(self) -> float:
        """The session's clock. It stands still once the release is confirmed."""
        return self._at(self.released[0] if self.released else self._clock.now())

    def _at(self, moment: float) -> float:
        """What the session's clock is at a moment on the one of the runner. It goes no further than
        the limit pays for: the GPU has stopped itself by then."""
        session = self.session
        assert session
        stops = self._stops()
        if self._began is not None:
            at = moment - self._began
        elif stops is None:
            return session.clock()
        else:  # of an earlier process: when it ended is not known, nor when its GPU did
            at = self._clock.since(session.started_at) - (self._clock.now() - moment)
        if stops is not None:
            at = min(at, stops)
        return max(session.clock(), at)

    def _stops(self) -> float | None:
        """When the limit is spent, on the session's clock: the GPU has stopped itself by then. None
        when no GPU is known."""
        session = self.session
        if not session:
            return None
        price, rented_at = session.price, session.rented_at
        if self._rental:
            rental, rented_at = self._rental
            price = rental.price
        if rented_at is None or price is None:
            return None
        return rented_at + session.limit / price * 3600

    def known(self, session: Session) -> Session:
        if not self.released or not self._ending or session.state == State.RELEASED:
            return session
        moment, on = self.released
        *steps, last = session.steps
        return replace(
            session,
            state=State.RELEASED,
            released_at=on,
            ending=session.ending or self._ending[0],
            steps=(*steps, replace(last, ended=self._at(moment))),
        )

    def stop(self) -> None:
        self._end(Ending.STOPPED if self._rental else Ending.GIVEN_UP)

    def quit(self) -> None:
        self._quitting.set()
        self._end(Ending.QUIT)
        self.again.set()

    def _end(self, ending: Ending, why: str | None = None) -> None:
        with self._lock:
            if not self._ending:
                self._ending = ending, why
        self._ended.set()

    # The keeper: it begins the session, or finds the earlier one; waits for the ending; gives the
    # GPU back; and only then brings the tracks in order

    def _keep(self) -> None:
        try:
            if self._began is None:
                self._try_to(self._find_earlier)
                self._end(Ending.QUIT)
            else:
                self._start_others()
            self._ended.wait()
            self._no_alarm()
            self.releasing = True
            if self.session:
                self._try_to(self._write_ending)
            self._give_back()
            if self._began is None and not self.looked and not self.unconfirmed:
                self._look_again()
        finally:
            self.given_back.set()
        self._finish()

    def _start_others(self) -> None:
        for thread in self._measurer, self._maker:
            try:
                thread.start()
            except RuntimeError as wrong:  # there are no more threads to have
                self._end(Ending.FAILED, _sentence(wrong))

    def _find_earlier(self, sessions: Sessions) -> None:
        newest = sessions.newest()
        if newest and not newest.ended_at:
            self.session = newest
            rented = newest.maybe_rented or newest.state != State.WAITING
            self._maybe_lost = rented and newest.state != State.RELEASED
            self.unconfirmed = newest.state == State.UNCONFIRMED  # until this one's own release
        self.looked = True

    def _look_again(self) -> None:
        """The earlier session could not be read before the release. When it says now that a GPU
        may be rented, the release is asked for once more, as for one that may be lost."""
        self._until_done(self._find_earlier)
        if self._maybe_lost:
            self.released = None
            self._give_back()
        elif self.session and self.released:
            self._until_done(partial(self._write_released, self.released))

    def _give_back(self) -> None:
        """Release the GPU, again after each pause until the provider has confirmed it. When
        quitting, only a few times."""
        tries, pause = 0, NEXT_RELEASE
        self._releasing_since = self._clock.now()
        while True:
            # A release that came just before the maker called `rent` has released nothing.
            making, quitting = self._maker.is_alive(), self._quitting.is_set()
            rented = self._rental is not None
            if self._release():
                released = self._clock.now(), datetime.now(UTC)
                if not making:
                    self.released = released
                    if self.session:
                        self._until_done(partial(self._write_released, released))
                    return
                if rented:  # else a GPU may still be asked for, and `released` is not taken back
                    self._try_to(partial(self._write_released, released))
                self._maker.join(1)
            elif quitting:
                tries += 1
                if tries == RELEASES_WHEN_QUITTING:
                    return
                self._clock.wait(NEXT_RELEASE, until=Event())
            elif not self._quitting.is_set():
                self._clock.wait(pause, until=self.again)
                pause = min(2 * pause, LONGEST_PAUSE)

    @property
    def should_have_stopped(self) -> bool:
        """Whether the GPU should have stopped itself by now. Of one that is not known that is said
        a day after its release was first tried."""
        stops = self._stops()
        if stops is None:
            return self._clock.now() >= self._releasing_since + DAY
        return self.now() >= stops

    def _release(self) -> bool:
        self.releasing = True
        self.again.clear()
        try:
            self._gpu.release(lost=self._maybe_lost)
        except Exception as wrong:
            expected = isinstance(wrong, GpuError)
            why = str(wrong) if expected else _sentence(wrong)
            if why != self.why_not_released:  # not at every try, which go on without an end
                log.warning(
                    "the release is not confirmed: %s", why, exc_info=None if expected else wrong
                )
            self.why_not_released = why
            self.unconfirmed = True
            if self.session:
                self._try_to(self._write_unconfirmed)
            return False
        else:
            self.unconfirmed = False
            self.why_not_released = None
            return True
        finally:
            self.releasing = False

    def _finish(self) -> None:
        """Bring the session to its end. While the release is not confirmed it has none: then only
        what is being measured is waited for, and the next start does the rest."""
        if self._began is None:
            self._try_to(self._measure_left)
        if not self.unconfirmed and self.session:
            self._until_done(self._sort_tracks)
        self._copied.put(None)
        if self._measurer.is_alive():
            self._measurer.join()
        if not self.unconfirmed and self.session:
            self._until_done(self._measure_rest)

    def _sort_tracks(self, sessions: Sessions) -> None:
        """What was copied is to be measured, and the rest is not made. A file there is whole: it
        counts, also when the maker did not come to say so."""
        assert self.session
        with open_library(self._folder) as library:
            for state in TrackState.QUEUED, TrackState.MAKING, TrackState.COPYING:
                for track in _in_state(state, sessions):
                    if track.track and self._is_there(library.audio(track.track)):
                        sessions.set_track(self.session.id, track.number, TrackState.MEASURING)
                    else:
                        sessions.set_not_made(self.session.id, track.number)

    def _measure_rest(self, sessions: Sessions) -> None:
        """Measure what is left, and end the session. When quitting, the next start does that. So
        it does for a track that cannot be measured now: the session is over without it."""
        assert self.session
        left = [(self.session, track) for track in _in_state(TrackState.MEASURING, sessions)]
        if self._measure_each(sessions, left):
            sessions.set_over(self.session.id)

    def _measure_left(self, sessions: Sessions) -> None:
        """At a start: measure what sessions that are over have copied and could not measure."""
        self._measure_each(sessions, sessions.not_measured())

    def _measure_each(self, sessions: Sessions, tracks: list[tuple[Session, SessionTrack]]) -> bool:
        """Says whether each was tried: when quitting, the next start does the rest. Of a session
        with one that is still to be measured that is said, when nothing else in it has failed."""
        left = []
        for session, track in tracks:
            if self._quitting.is_set():
                return False
            if not self._measure(sessions, session, track):
                left.append((session, track))
        for session, track in left:
            sessions.add_failure(session.id, NOT_MEASURED.format(number=track.number))
        return True

    # The maker

    def _make(self) -> None:
        try:
            with open_library(self._folder) as library:
                audio = library.audio  # where each goes, for which nothing has to stay open
            if self._rent():
                assert self.session
                for track in self.session.tracks:
                    with self._open() as sessions:
                        self._make_track(sessions, track, audio)
            self._end(Ending.DONE)
        except SessionEnding:  # it was ended meanwhile, and that is what counts
            self._end(Ending.QUIT)
        except GpuError as wrong:
            self._end(Ending.FAILED, str(wrong))
        except BaseException as wrong:
            log.exception("making")
            self._end(Ending.FAILED, self._said_of(wrong))

    def _open(self) -> Sessions:
        """The sessions, for the maker: anew for what it writes until there is a GPU, and for each
        track. Another file may be at the path by then, as a copy from a backup, and what is written
        into one that is gone is lost."""
        return self._write(open_sessions, self._folder)

    def _rent(self) -> bool:
        """Try until there is a GPU. Says whether there is one, or the session has ended first.

        What goes wrong at the first try ends the session, so that the operator sees it at once.
        Later that is one more try in vain: they go on for hours, and the network may be away. What
        it was is told, as it may also be there to stay."""
        assert self.session
        id, waited = self.session.id, False
        while not self._ended.is_set():
            try:
                if self._try_to_rent():
                    return True
                with self._open() as sessions:
                    self._write(sessions.add_try, id)
            except (CannotRent, NoLibrary, DatabaseRefused, sqlite3.DatabaseError) as wrong:
                if not waited:
                    raise
                self._tell(str(wrong) if isinstance(wrong, CannotRent) else self._said_of(wrong))
                self._try_to(lambda sessions: sessions.add_try(id))
            waited = True
            self._clock.wait(NEXT_TRY, until=self._ended)
        return False

    def _try_to_rent(self) -> bool:
        """Says whether there is a GPU, or none is free. None is asked for while the library is
        gone or does not have this session, or the disk has too little room for the batch."""
        session = self.session
        assert session
        self._look_for_room(session)
        with self._open() as sessions:
            self._write(sessions.set_maybe_rented, session.id, True)
        self._maybe_rented = True
        try:
            self._gpu.rent(session.highest_price, session.limit, self._report)
        except NoStock as none:  # this and CannotRent say that none was rented; nothing else does
            self._maybe_rented = False
            self._tell(none.said)
            return False
        except CannotRent:
            self._maybe_rented = False
            raise
        return True

    def _tell(self, why_none: str | None) -> None:
        if why_none and why_none != self.why_none:  # not every 30 seconds
            log.warning("no GPU could be rented: %s", why_none)
        self.why_none = why_none

    def _look_for_room(self, session: Session) -> None:
        """Raises CannotRent when the library is gone, or the disk that `library/` is on does not
        take the whole batch: what it does not take would be made, paid for and lost. It can be
        another one than that of the music folder, by a link."""
        if gone := self._library_gone():
            raise CannotRent(f"{gone} No GPU is rented until it is back.")
        count = len(session.tracks)
        needs = sum(track.asked.length for track in session.tracks) * BYTES_A_SECOND
        try:
            free = disk_usage(self._folder / "library").free
        except OSError:  # nobody can say: a copy that fails ends the session
            return
        if free < needs:
            raise CannotRent(
                f"This computer's disk has too little room for the batch: {_size(free, floor)} are "
                f"free, and {count} {'track' if count == 1 else 'tracks'} can take "
                f"{_size(needs, ceil)}. No GPU is rented until there is room."
            )

    def _report(self, step: Step, rental: Rental) -> None:
        """What `rent` calls at each step. It raises nothing."""
        assert self.session
        at = self.now()
        if step == Step.STARTING:
            self._rental = rental, at
            self.why_none = None
            if not self._ended.is_set():
                self._no_alarm = self._clock.at(
                    self._clock.now() + rental.lasts - RELEASE_TAKES,
                    lambda: self._end(Ending.LIMIT),
                )
        try:
            with self._open() as sessions:
                self._write(self._write_rental, sessions)
                self._write(sessions.next_step, self.session.id, STEPS[step], at)
        except SessionEnding:
            pass
        except Exception as wrong:
            log.exception("renting")
            self._end(Ending.FAILED, self._said_of(wrong))

    def _make_track(
        self, sessions: Sessions, track: SessionTrack, audio: Callable[[str], Path]
    ) -> None:
        assert self.session and self._rental
        session, number = self.session.id, track.number
        now = datetime.now().astimezone()
        # Its place in the batch is in the id: two may be made within one second.
        id = f"{now:{ID_TIME}}-{track.asked.category.lower()}-{number}"
        self._write(sessions.next_step, session, StepName.MAKING, self.now(), number)
        self._write(sessions.set_track, session, number, TrackState.MAKING, id)
        self._gpu.make(
            Order(
                id=id,
                prompt=track.asked.prompt,
                tempo=track.asked.tempo,
                length=track.asked.length,
                seed=track.seed,
            )
        )
        self._write(sessions.next_step, session, StepName.COPYING, self.now(), number)
        self._write(sessions.set_track, session, number, TrackState.COPYING)
        try:
            try:
                self._gpu.copy(id, audio(id))
            except NotWritten:
                raise
            except GpuFailed:
                self._gpu.copy(id, audio(id))
        except NotWritten as wrong:  # the next track would be paid for and lost too
            why = self._library_gone() or wrong
            raise GpuFailed(f"Track {number} was not copied. {why} {NO_MORE}") from wrong
        except GpuFailed as wrong:  # the rental goes on
            self._write(sessions.set_track, session, number, TrackState.FAILED)
            self._write(sessions.add_failure, session, f"Track {number} was not copied. {wrong}")
        else:
            self._write(sessions.set_track, session, number, TrackState.MEASURING)
            self._copied.put(replace(track, track=id))

    def _write[**Asked, Given](
        self, write: Callable[Asked, Given], *asked: Asked.args, **more: Asked.kwargs
    ) -> Given:
        """Write what the maker has to say: `write`, called with what comes after it. A database
        that is busy is tried again for a while: the GPU is paid for, and a session that ends for
        it loses what is not copied. Anything else, like a full disk, is raised as it is. Raises
        SessionEnding when the session has ended meanwhile."""
        give_up = time.monotonic() + BUSY_FOR
        while True:
            try:
                return write(*asked, **more)
            except sqlite3.OperationalError as wrong:
                busy = getattr(wrong, "sqlite_errorcode", None) == sqlite3.SQLITE_BUSY
                if not busy or time.monotonic() > give_up:
                    raise
                log.warning("the database is busy, and the maker tries again")
            if self._ended.wait(NEXT_BUSY_TRY):
                raise SessionEnding

    # The measurer

    def _measure_all(self) -> None:
        while (track := self._copied.get()) and not self._quitting.is_set():
            # What cannot be written or measured now is found again at the end.
            self._try_to(lambda sessions, track=track: self._measure_own(sessions, track))

    def _measure_own(self, sessions: Sessions, track: SessionTrack) -> None:
        assert self.session
        self._measure(sessions, self.session, track)

    def _measure(self, sessions: Sessions, session: Session, track: SessionTrack) -> bool:
        """Its audio is there: measure it, and give it a name and a place in the library. Says
        whether that is settled. It is not when measuring went wrong though there is audio: a fault
        that can pass, as too little memory. Then the track stays as it is, to be measured another
        time. It has failed only when its file is no audio, or is gone from a library that is there;
        when that is gone, NoLibrary is raised. Once it is settled, nothing says any more that it is
        to be measured."""
        assert track.track
        id, number = session.id, track.number
        model = self._rental[0].model if self._rental else session.model
        with open_library(self._folder) as library:
            try:
                library.track(track.track)
            except NoSuchTrack:
                # Or it is deleted since it came there: `mark_deleted` has written that it was made.
                if sessions.track_state(id, number) != TrackState.MEASURING:
                    return True
                audio = library.audio(track.track)
                try:
                    from syntone.measure import measure  # its audio packages take time to load

                    measured = measure(audio, track.asked.tempo)
                    made_at = self._clock.after(
                        session.started_at, sessions.making_began(id, number)
                    )
                    new = _new_track(track, track.track, model or "unknown", made_at)
                    library.add(new, measured)
                except sqlite3.OperationalError:  # the database is busy, or the disk is full
                    raise
                except Exception as wrong:
                    log.exception("measuring %s", track.track)
                    if self._is_there(audio) and not isinstance(wrong, NotAudio):
                        return False
                    # The first failure is kept: this one counts before what can still pass.
                    for one in session.tracks:
                        sessions.take_back(id, NOT_MEASURED.format(number=one.number))
                    sessions.set_track(id, number, TrackState.FAILED)
                    sessions.add_failure(id, f"Track {number} could not be measured.")
                    return True
        sessions.take_back(id, NOT_MEASURED.format(number=number))
        sessions.set_track(id, number, TrackState.MADE)
        return True

    # What is wrong with the library, in the words that the whole server has for it

    def _library_gone(self) -> str | None:
        """That it is not there, or not all of it, or that its disk does not say. None when it is.
        It waits for nobody: a GPU can be rented meanwhile."""
        try:
            find_library(self._folder)
        except (NoLibrary, OSError) as gone:
            return self._said_of(gone)
        return None

    def _is_there(self, audio: Path) -> bool:
        """Whether this file is in the library. Raises NoLibrary when nobody can say that, as the
        library itself is gone: it may well be there once that is back."""
        if audio.is_file():
            return True
        find_library(self._folder)
        return False

    def _said_of(self, wrong: BaseException) -> str:
        return trouble(self._folder, wrong) or _sentence(wrong)

    # What the threads write into the database

    def _try_to(self, write: Callable[[Sessions], None]) -> bool:
        """Write it, if that can be done now. Says whether it was."""
        return self._not_written(write) is None

    def _not_written(self, write: Callable[[Sessions], None]) -> Exception | None:
        """Write it, if that can be done now. Gives what kept it from that."""
        try:
            with open_sessions(self._folder) as sessions:
                write(sessions)
        except Exception as wrong:  # whatever it is, the GPU comes first
            log.exception("the session could not be written")
            return wrong
        return None

    def _until_done(self, write: Callable[[Sessions], None]) -> None:
        """Write it, as often as it takes: the disk may be full for a while, the database busy.
        Meanwhile `why_not_over` says what is wrong, for nothing else tells the operator to make
        room. When quitting there is no time for that, and the next start does it. It gives up when
        another database is there, without the session: the next one may get the same number."""
        while wrong := self._not_written(write):
            if isinstance(wrong, NoSuchSession):
                break
            self.why_not_over = NOT_OVER.format(why=_reason(wrong))
            if self._quitting.wait(NEXT_WRITE):
                self._try_to(write)
                return
        self.why_not_over = None

    def _write_ending(self, sessions: Sessions) -> None:
        assert self.session and self._ending
        self._write_rental(sessions)
        if self._began is not None:
            sessions.set_maybe_rented(self.session.id, self._maybe_rented)
        if self._began is None and self.session.gpu and self.session.steps[-1].ended is None:
            sessions.add_failure(self.session.id, CRASHED)
        sessions.set_ending(self.session.id, *self._ending, self.now())

    def _write_unconfirmed(self, sessions: Sessions) -> None:
        assert self.session
        self._write_ending(sessions)
        sessions.set_unconfirmed(self.session.id)

    def _write_released(self, released: tuple[float, datetime], sessions: Sessions) -> None:
        assert self.session
        self._write_ending(sessions)
        moment, on = released
        sessions.set_released(self.session.id, self._at(moment), on)

    def _write_rental(self, sessions: Sessions) -> None:
        if self.session and self._rental:
            rental, at = self._rental
            sessions.set_rented(self.session.id, rental.gpu, rental.price, rental.model, at)


def _not_begun(sessions: Sessions, session: Session, why: str) -> Session:
    """End a session for which nothing was done yet, and no GPU asked for."""
    sessions.set_ending(session.id, Ending.FAILED, why, 0)
    sessions.set_released(session.id, 0, datetime.now(UTC))
    for track in session.tracks:
        sessions.set_not_made(session.id, track.number)
    sessions.set_over(session.id)
    ended = sessions.newest()
    assert ended
    return ended


def _in_state(state: TrackState, sessions: Sessions) -> list[SessionTrack]:
    """These tracks of the newest session, which is the one that runs."""
    newest = sessions.newest()
    return [track for track in newest.tracks if track.state == state] if newest else []


def _new_track(track: SessionTrack, id: str, model: str, made_at: datetime) -> NewTrack:
    asked = track.asked
    return NewTrack(
        id=id,
        category=asked.category,
        mood=asked.mood,
        preset=asked.preset,
        prompt=asked.prompt,
        seed=track.seed,
        model=model,
        asked_tempo=asked.tempo,
        asked_length=asked.length,
        made_at=made_at,
    )


def _size(bytes: float, whole: Callable[[float], int]) -> str:
    """`9 MB`, `3.9 GB`"""
    megabytes = whole(bytes / 1e6)
    return f"{megabytes} MB" if megabytes < 1000 else f"{whole(bytes / 1e8) / 10} GB"


def _sentence(wrong: BaseException) -> str:
    return f"Something went wrong in Syntone: {str(wrong) or type(wrong).__name__}."


def _reason(wrong: Exception) -> str:
    """What went wrong, to stand in a sentence. Of the system's own errors, the words only: not the
    number, nor the file."""
    if isinstance(wrong, OSError) and wrong.strerror:
        return wrong.strerror
    return str(wrong) or type(wrong).__name__
