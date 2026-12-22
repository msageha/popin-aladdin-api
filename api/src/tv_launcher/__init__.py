"""
popIn Aladdin のホーム画面の「テレビ」アプリから、設定した URL をプロジェクターで開かせるプロセス。

「テレビ」アプリ (``cc.popin.aladdin.dixim``) は、LAN の DLNA の MediaServer を探して一覧にする。
friendlyName と modelName がピクセラのワイヤレスチューナー Xit AirBox のものなら、選んだときに
Pixela のアプリ (``jp.pixela.popin.xit``) を起動する。Pixela のアプリは Xit AirBox に暗号化した鍵による
pairing を求めるので、その先は再現できず、Pixela のアプリは起動に失敗して「テレビ」アプリへ戻る。
そこで Xit AirBox を装って LAN に告知し、Pixela のアプリがこのプロセスへ接続してきたら、そのアプリが
前面から退くのを待って、設定した URL を deeplink で開く。

* :mod:`.server` -- Xit AirBox の device description の配信と、接続を合図に URL を開く処理
* :mod:`.ssdp` -- SSDP による LAN への告知と検索への応答

SSDP の multicast を送受信するので、API サーバーとは別のプロセスとしてホストの network で動かす。
デバイスの操作は API サーバーがプロセスの中で直列化しているので、このプロセスはデバイスに直接つながず、
API サーバーの ``/api/remote/device`` と ``/api/deeplink`` を呼ぶ。
"""
