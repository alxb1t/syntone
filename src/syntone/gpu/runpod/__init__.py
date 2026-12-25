"""The real GPU: rented at RunPod, through gpunit."""

from pathlib import Path

from syntone.gpu import Offer
from syntone.gpu.runpod import prices

API = "https://api.runpod.io/v2"


class RunPodGpu:
    """`key` is the RunPod key. `folder` is the music folder."""

    def __init__(self, key: str, folder: Path, *, api: str = API) -> None:
        self._key = key
        self._folder = folder
        self._api = api

    def offers(self) -> list[Offer]:
        return prices.offers(self._key, self._api)
