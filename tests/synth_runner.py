"""The image's runner, with the synthesiser in the place of the model: `synth_runner.py <folder>
<why the model does not load, or nothing> <its last words when it ends at once, or nothing>
<seconds until it answers> <"never" when the model loads for ever, or nothing> <"nothing" when it
is the runner from before there was a secret, which answers anyone, or nothing>`. A `$NAME` in its
last words is from its environment. It says first on which port it will be."""

import os
import socket
import sys
import time
from pathlib import Path
from threading import Event

import runner


def load() -> runner.Make:
    from syntone.synth import synthesise, write_flac  # its audio packages take time to load

    if sys.argv[2]:
        raise RuntimeError(sys.argv[2])
    if sys.argv[5]:
        Event().wait()

    def make(order: runner.Order, to: Path) -> None:
        if order["prompt"] == "cannot be made":
            raise RuntimeError("the model ran out of memory")
        if order["prompt"] == "takes a minute":
            print("this one takes a minute", file=sys.stderr, flush=True)
            time.sleep(60)
        beat = 60 / order["tempo"]
        beats = [number * beat for number in range(int(order["length"] / beat))]
        write_flac(to, synthesise(beats, order["length"], loudness=-16))

    return make


if sys.argv[6]:
    with_door = runner._handler
    vars(runner)["_handler"] = lambda *asked: type(
        "Handler", (with_door(*asked),), {"_why_not": lambda _: ""}
    )
last_words, late = os.path.expandvars(sys.argv[3]), float(sys.argv[4])
port = 0
if last_words or late or not os.environ.get(runner.SECRET):  # without one it ends, too
    with socket.socket() as held:  # so that no other program is given this port meanwhile
        held.bind(("127.0.0.1", 0))
        port = held.getsockname()[1]
        print(f"the runner will be on port {port}", flush=True)
        time.sleep(late)
if last_words:
    sys.exit(last_words)
runner.serve(load, Path(sys.argv[1]), port)
