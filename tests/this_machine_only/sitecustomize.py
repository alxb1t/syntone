"""Python loads this by itself at its start, in each process that has this folder in PYTHONPATH.

From then on no other machine can be reached from it. What was tried is added to the file OUTSIDE, a
line with the host for each try. Port 9 of this machine counts as another one: there the tests have
the proxy that leads nowhere.
"""

import os
import sys

HERE = {"127.0.0.1", "::1", "localhost"}
CALLS = {"socket.connect", "socket.sendto", "socket.sendmsg"}
NAMES = {"socket.getaddrinfo", "socket.gethostbyname"}


def look(event: str, given: tuple) -> None:
    if event in CALLS and isinstance(given[1], tuple):
        host, port = given[1][:2]
    elif event in NAMES:
        host, port = given[0], None
    else:
        return
    host = host.decode() if isinstance(host, bytes) else host
    if host is None or (host in HERE and port != 9):
        return
    with open(os.environ["OUTSIDE"], "a") as tried:
        tried.write(f"{host}\n")
    raise ConnectionRefusedError(f"{host} is another machine, which no test asks")


sys.addaudithook(look)
