"""
OS の呼び出しの失敗を起こしながら `python -m tv_launcher` を動かす。

ネットワークの切断とスレッドの枯渇は、CI の runner の権限では tv_launcher のプロセスだけに起こせないので、
その失敗を知らせる標準ライブラリの呼び出しを、次の環境変数で指定したときに失敗させる。

* ``FAULT_NETWORK_DOWN`` -- このパスのファイルがある間、multicast を送れない (告知の取り消しは、告知と別の OSError で失敗する)
* ``FAULT_THREAD_START`` -- プロセスの中でこの番目のスレッドを起動できない
"""

import errno
import itertools
import os
import runpy
import socket
import threading
from collections.abc import Buffer
from ipaddress import ip_address
from pathlib import Path
from typing import Any, override
from unittest.mock import patch

_network_down = os.environ.get("FAULT_NETWORK_DOWN")
_failing_start = int(os.environ.get("FAULT_THREAD_START", "0"))
_starts = itertools.count(1)
_start = threading.Thread.start


class _Socket(socket.socket):
    @override
    def sendto(self, data: Buffer, *args: Any) -> int:
        host, _ = args[-1]
        if (
            _network_down is not None
            and Path(_network_down).exists()
            and ip_address(host).is_multicast
        ):
            code = (
                errno.ENETDOWN if b"ssdp:byebye" in bytes(data) else errno.ENETUNREACH
            )
            raise OSError(code, os.strerror(code))
        return super().sendto(data, *args)


def _start_or_fail(thread: threading.Thread) -> None:
    if next(_starts) == _failing_start:
        raise RuntimeError("can't start new thread")
    _start(thread)


with (
    patch.object(socket, "socket", _Socket),
    patch.object(threading.Thread, "start", _start_or_fail),
):
    runpy.run_module("tv_launcher", run_name="__main__")
