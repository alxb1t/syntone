"""Which GPU the app makes its tracks on. The one place that knows."""

from syntone.clock import Clock
from syntone.gpu import Gpu
from syntone.gpu.pretend import SCENARIOS, PretendGpu
from syntone.gpu.runpod import RunPodGpu
from syntone.settings import Settings


def choose_gpu(settings: Settings, clock: Clock) -> Gpu:
    """In practice a pretend one, whatever else is set. Else the real one: as long as it is switched
    off or has no key, it says so and rents nothing. Either counts a rental's time on `clock`, as
    the session does: the time of day can be set in the middle of one."""
    if settings.practice:
        gpu = PretendGpu(clock=clock)
        gpu.play(SCENARIOS[0])
        return gpu
    return RunPodGpu(
        settings.runpod_key, settings.folder, may_rent=settings.may_rent, clock=clock.now
    )
