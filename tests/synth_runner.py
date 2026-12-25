"""The image's runner, with the synthesiser in the place of the model: `synth_runner.py <folder>
<why the model does not load, or nothing>`. It says on which port it is."""

import sys
from pathlib import Path

import runner


def load() -> runner.Make:
    from syntone.synth import synthesise, write_flac  # its audio packages take time to load

    if sys.argv[2]:
        raise RuntimeError(sys.argv[2])

    def make(order: runner.Order, to: Path) -> None:
        if order["prompt"] == "cannot be made":
            raise RuntimeError("the model ran out of memory")
        beat = 60 / order["tempo"]
        beats = [number * beat for number in range(int(order["length"] / beat))]
        write_flac(to, synthesise(beats, order["length"], loudness=-16))

    return make


runner.serve(load, Path(sys.argv[1]), port=0)
