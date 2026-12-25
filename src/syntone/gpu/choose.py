"""Which GPU the app makes its tracks on. The one place that knows."""

from syntone.gpu import Gpu
from syntone.gpu.runpod import RunPodGpu
from syntone.settings import Settings


def choose_gpu(settings: Settings) -> Gpu:
    """The real one. As long as it is switched off or has no key, it says so and rents nothing."""
    return RunPodGpu(settings.runpod_key, settings.folder, may_rent=settings.may_rent)
