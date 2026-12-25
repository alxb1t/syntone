"""The pretend GPU keeps every promise of the GPU interface."""

import pytest

from gpu_contract import GpuContract, NewGpu
from syntone.gpu.pretend import PretendGpu


class TestPretendGpu(GpuContract):
    @pytest.fixture
    def new_gpu(self) -> NewGpu:
        return PretendGpu
