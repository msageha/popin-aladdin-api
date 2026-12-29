"""
OS の失敗と時間の経過を起こしながら `python -m tv_launcher` を動かす。

ネットワークの切断とスレッドの枯渇は、CI の runner の権限では tv_launcher のプロセスだけに起こせず、次の告知の
時刻までは待てない。そこで、次の環境変数が指すファイルがある間、標準ライブラリの呼び出しの結果を変える。

* ``FAULT_NETWORK_DOWN`` -- multicast を送れない (告知の取り消しは、告知と別の OSError で失敗する)
* ``FAULT_THREAD_START`` -- HTTP の接続を処理するスレッドから、別のスレッドを起動できない。1 回失敗したらファイルを消す
* ``FAULT_HOUR_LATER`` -- 時計が 1 時間進んでいる
"""

import errno
import os
import runpy
import socket
import threading
import time
from collections.abc import Buffer
from ipaddress import ip_address
from pathlib import Path
from typing import Any, override
from unittest.mock import patch

_start = threading.Thread.start
_monotonic = time.monotonic


def _occurs(fault: str) -> bool:
    path = os.environ.get(fault)
    return path is not None and Path(path).exists()


class _Socket(socket.socket):
    @override
    def sendto(self, data: Buffer, *args: Any) -> int:
        host, _ = args[-1]
        if ip_address(host).is_multicast and _occurs("FAULT_NETWORK_DOWN"):
            code = (
                errno.ENETDOWN if b"ssdp:byebye" in bytes(data) else errno.ENETUNREACH
            )
            raise OSError(code, os.strerror(code))
        return super().sendto(data, *args)


def _start_or_fail(thread: threading.Thread) -> None:
    # ThreadingHTTPServer が接続ごとに動かすスレッドの既定の名前は、動かす関数 (process_request_thread) の名前を含む。
    handling = "process_request_thread" in threading.current_thread().name
    if handling and _occurs("FAULT_THREAD_START"):
        Path(os.environ["FAULT_THREAD_START"]).unlink()
        raise RuntimeError("can't start new thread")
    _start(thread)


def _monotonic_or_hour_later() -> float:
    return _monotonic() + (3600 if _occurs("FAULT_HOUR_LATER") else 0)


with (
    patch.object(socket, "socket", _Socket),
    patch.object(threading.Thread, "start", _start_or_fail),
    patch.object(time, "monotonic", _monotonic_or_hour_later),
):
    runpy.run_module("tv_launcher", run_name="__main__")
