import signal
import sys
import threading

from tv_launcher import server, ssdp

# 告知した device description を返せない状態で告知しないよう、先に待ち受けを始める
http_server = server.bind()
threading.Thread(target=http_server.serve_forever, daemon=True).start()
# compose の停止 (SIGTERM) でも、ssdp.serve_forever を抜けて告知を取り消す
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
ssdp.serve_forever()
