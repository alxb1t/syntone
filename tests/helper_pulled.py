"""The helper on a computer whose disk with the music folder is pulled once it has asked RunPod to
delete a pod. From then on everything that it does with a file there is an error."""

import errno
import fcntl
import os
from collections.abc import Callable
from typing import Any

from gpunit.provider import Deleted

from syntone.gpu.runpod import __main__ as helper
from syntone.gpu.runpod.provider import RunPod


def fails(*_: object, **__: object) -> None:
    raise OSError(errno.EIO, "Input/output error")


def failing_there(call: Callable[..., Any]) -> Callable[..., Any]:
    return lambda path, *more, **named: (
        fails() if ".gpunit" in str(path) else call(path, *more, **named)
    )


class Pulling(RunPod):
    def delete(self, pod_id: str) -> Deleted:
        deleted = super().delete(pod_id)
        vars(fcntl)["flock"] = fails
        vars(os).update(pread=fails, pwrite=fails)
        vars(os).update({name: failing_there(vars(os)[name]) for name in ("stat", "open")})
        return deleted


vars(helper)["RunPod"] = Pulling
helper.main()
