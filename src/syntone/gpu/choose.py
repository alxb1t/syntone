"""Which GPU the app makes its tracks on. The one place that knows."""

from syntone.clock import Clock
from syntone.gpu import Gpu
from syntone.gpu.nothing import NoGpu
from syntone.gpu.pretend import SCENARIOS, PretendGpu
from syntone.settings import Settings


def choose_gpu(settings: Settings, clock: Clock) -> Gpu:
    if settings.practice:
        gpu = PretendGpu(clock=clock)
        gpu.play(SCENARIOS[0])
        return gpu
    return NoGpu("This Syntone cannot rent a GPU yet. `make practice` runs Make on a pretend one.")
