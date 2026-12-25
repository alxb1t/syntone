"""Runs a session: rents a GPU, makes the batch, copies and measures it, and gives the GPU back.

A session has two threads. One goes from step to step with the GPU. The other measures each track as
it lands, so that the GPU, which costs money, never waits for that.
"""

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from threading import Lock, Thread

from syntone.clock import Clock
from syntone.gpu import Gpu, GpuError, Offer, Order, Rental, Step
from syntone.library import NewTrack, open_library
from syntone.session import (
    Batch,
    Ending,
    Session,
    Sessions,
    SessionTrack,
    StepName,
    TrackState,
    open_sessions,
)

log = logging.getLogger(__name__)

STEPS = {Step.STARTING: StepName.STARTING, Step.LOADING: StepName.LOADING}


class Runner:
    """Runs one session at a time on `gpu`, for the library in `folder`. Any thread may ask it.

    `clock` is the one of the session: its steps and its cost go by it.
    """

    def __init__(self, folder: Path, gpu: Gpu, clock: Clock) -> None:
        self.folder = folder
        self._gpu = gpu
        self._clock = clock
        self._lock = Lock()  # held while a session is begun
        self._run: _Run | None = None  # the newest session of this process

    def offers(self) -> list[Offer]:
        return self._gpu.offers()

    def start(self, batch: Batch) -> Session:
        """Begin a session, which then runs by itself. Raises SessionRunning while one does."""
        with self._lock:
            began = self._clock.now()
            with open_sessions(self.folder) as sessions:
                session = sessions.begin(batch)
            self._run = _Run(self.folder, self._gpu, self._clock, began, session)
            self._run.start()
            return session

    def clock(self, session: Session) -> float:
        """The session's clock, now or as it was at the end."""
        run = self._run
        return session.clock(run.now() if run and run.session.id == session.id else None)

    def wait(self, seconds: float | None = None) -> bool:
        """Block until no session runs, at most so many real seconds. Says whether none does."""
        if not self._run:
            return True
        self._run.join(seconds)
        return not self._run.is_alive()


class _Run(Thread):
    """One session, from its first step to its last track measured."""

    def __init__(
        self, folder: Path, gpu: Gpu, clock: Clock, began: float, session: Session
    ) -> None:
        super().__init__(name=f"session {session.id}", daemon=True)
        self.session = session
        self._folder = folder
        self._gpu = gpu
        self._clock = clock
        self._began = began

    def now(self) -> float:
        return self._clock.now() - self._began

    def run(self) -> None:
        with open_sessions(self._folder) as sessions:
            with ThreadPoolExecutor(1, "measuring") as measuring:
                try:
                    self._make_all(sessions, measuring)
                    sessions.set_ending(self.session.id, Ending.DONE)
                except Exception as wrong:
                    if not isinstance(wrong, GpuError):  # it has no sentence for the page
                        log.exception("session %d", self.session.id)
                    sessions.set_ending(self.session.id, Ending.FAILED, str(wrong) or repr(wrong))
                finally:  # whatever happened: until this has returned, it costs money
                    self._release(sessions)
            sessions.set_over(self.session.id)

    def _make_all(self, sessions: Sessions, measuring: ThreadPoolExecutor) -> None:
        id = self.session.id

        def report(step: Step, rental: Rental) -> None:
            if step == Step.STARTING:
                sessions.set_rented(id, rental.gpu, rental.price)
            sessions.next_step(id, STEPS[step], self.now())

        rental = self._gpu.rent(self.session.highest_price, self.session.limit, report)
        with open_library(self._folder) as library:
            for track in self.session.tracks:
                new = _new_track(track, rental.model)
                sessions.set_track(id, track.number, TrackState.MAKING, new.id)
                sessions.next_step(id, StepName.MAKING, self.now(), track.number)
                self._gpu.make(_order(new))
                sessions.set_track(id, track.number, TrackState.COPYING)
                sessions.next_step(id, StepName.COPYING, self.now(), track.number)
                self._gpu.copy(new.id, library.audio(new.id))
                sessions.set_track(id, track.number, TrackState.MEASURING)
                measuring.submit(self._measure, track.number, new)

    def _measure(self, number: int, new: NewTrack) -> None:
        """Its audio is there: measure it, and give it a name and a place in the library."""
        from syntone.measure import measure  # its audio packages take time to load

        with open_library(self._folder) as library, open_sessions(self._folder) as sessions:
            try:
                library.add(new, measure(library.audio(new.id), new.asked_tempo))
            except Exception:
                log.exception("measuring %s", new.id)
                sessions.set_track(self.session.id, number, TrackState.FAILED)
            else:
                sessions.set_track(self.session.id, number, TrackState.MADE)

    def _release(self, sessions: Sessions) -> None:
        try:
            sessions.next_step(self.session.id, StepName.RELEASING, self.now())
        finally:
            self._gpu.release()
        sessions.set_released(self.session.id, self.now())


def _new_track(track: SessionTrack, model: str) -> NewTrack:
    now, asked = datetime.now(UTC), track.asked
    return NewTrack(
        # Its place in the batch is in the id: two may be made within one second.
        id=f"{now.astimezone():%Y%m%d-%H%M%S}-{asked.category.lower()}-{track.number}",
        category=asked.category,
        mood=asked.mood,
        preset=asked.preset,
        prompt=asked.prompt,
        seed=track.seed,
        model=model,
        asked_tempo=asked.tempo,
        asked_length=asked.length,
        made_at=now,
    )


def _order(new: NewTrack) -> Order:
    return Order(
        id=new.id, prompt=new.prompt, tempo=new.asked_tempo, length=new.asked_length, seed=new.seed
    )
