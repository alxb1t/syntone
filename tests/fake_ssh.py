"""Stand-ins for the tools of OpenSSH, as far as gpunit calls them:
`fake_ssh.py <port> <folder> <tool> …`.

They reach the pods of the fake RunPod, where the port of the SSH is the runner's own. `<port>` is
the one where the runner is on a real GPU, and the only one that a tunnel may lead to. As long as
there is a file `stall` in `<folder>`, what comes from a pod stops, which is answered with a file
`stalled`; with a file `break` there the tunnel ends instead.
"""

import asyncio
import os
import sys
from base64 import b64decode, b64encode
from hashlib import sha256
from pathlib import Path

STALLS_AFTER = 100_000  # bytes, more than any answer but a track
HOST_KEY = b64encode(b"the host key of every fake pod").decode()


def fingerprint(key: str) -> str:
    return "SHA256:" + b64encode(sha256(b64decode(key)).digest()).decode().rstrip("=")


FINGERPRINT = fingerprint(HOST_KEY)


def ssh(args: list[str]) -> None:
    """The tunnel, for each `-L<address>:<port>:localhost:<the pod's port>`, until it is killed, or
    left alone: no test is to leave it behind. (The real one ends when the pod does.)"""
    pod = int(args[args.index("-p") + 1])
    asyncio.run(_forward([arg[2:].rsplit(":", 3) for arg in args if arg.startswith("-L")], pod))


async def _forward(forwards: list[list[str]], pod: int) -> None:
    async def connected(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            there, back = await asyncio.open_connection("127.0.0.1", pod)
        except OSError:
            writer.close()
            return
        await asyncio.gather(_pipe(reader, back), _pipe(there, writer))
        back.close()
        writer.close()

    for address, port, _, remote in forwards:
        if remote != sys.argv[1]:
            sys.exit(f"nothing listens on port {remote} of the pod")
        await asyncio.start_server(connected, address.strip("[]"), int(port))
    parent = os.getppid()
    while os.getppid() == parent:
        await asyncio.sleep(0.1)


async def _pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    sent, folder = 0, Path(sys.argv[2])
    try:
        while data := await reader.read(1 << 16):
            writer.write(data)
            await writer.drain()
            sent += len(data)
            if sent > STALLS_AFTER and (folder / "break").exists():
                os._exit(255)
            while sent > STALLS_AFTER and (folder / "stall").exists():
                (folder / "stalled").touch()
                await asyncio.sleep(0.02)
        writer.write_eof()
    except OSError:
        writer.close()


def ssh_keyscan(args: list[str]) -> None:
    port, host = args[args.index("-p") + 1], args[-1]
    print(f"[{host}]:{port} ssh-ed25519 {HOST_KEY}")


def ssh_keygen(args: list[str]) -> None:
    if args == ["-lf", "-"]:
        print(f"256 {fingerprint(sys.stdin.read().split()[2])} no comment (ED25519)")
        return
    key = args[args.index("-f") + 1]
    Path(key).write_text("a private key\n")
    Path(f"{key}.pub").write_text("ssh-ed25519 a-public-key\n")


if __name__ == "__main__":
    tools = {"ssh": ssh, "ssh-keygen": ssh_keygen, "ssh-keyscan": ssh_keyscan}
    tools[sys.argv[3]](sys.argv[4:])
