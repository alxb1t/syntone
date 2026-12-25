"""What the page Make asks in practice mode only: which scenario the pretend GPU plays."""

from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from syntone.gpu.pretend import SCENARIOS, PretendGpu


class Choice(BaseModel):
    chosen: str


def add_practice(app: FastAPI, gpu: PretendGpu) -> None:
    @app.get("/api/practice")
    def practice() -> dict[str, Any]:
        return {
            "scenarios": [{"name": one.name, "says": one.says} for one in SCENARIOS],
            "chosen": gpu.scenario.name,
        }

    @app.put("/api/practice")
    def choose(choice: Choice) -> dict[str, Any]:
        """For the sessions from now on."""
        for scenario in SCENARIOS:
            if scenario.name == choice.chosen:
                gpu.play(scenario)
                return practice()
        raise HTTPException(422, "There is no such scenario.")
