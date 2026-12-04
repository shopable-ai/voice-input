#!/usr/bin/env python3
"""Real independent receiver process and TLS client. No browser/phone/OS input claim.
Requires Python 3 + cryptography (test only). Usage: python3 tests/process_smoke.py /path/to/desktop-receiver
"""
import base64
import hashlib
import json
import secrets
import socket
import ssl
import subprocess
import sys
import urllib.error
import urllib.request
import uuid
from urllib.parse import urlsplit
from cryptography import x509
from cryptography.hazmat.primitives import serialization


def call(url, method="GET", body=None, token=None, epoch=None, ctx=None, expected=200):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if epoch:
        headers["X-Voice-Pairing-Epoch"] = epoch
    request = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    try:
        response = urllib.request.urlopen(request, context=ctx, timeout=5)
    except urllib.error.HTTPError as e:
        response = e
    with response:
        assert response.status == expected, (response.status, expected)
        return json.load(response)


def pinned_context(invite):
    """Certificate acquisition sends no credentials or HTTP body. Pin comes from trusted local UI.
    Validate SPKI out of band, then trust exactly that cert with hostname/time validation.
    Production phone must implement reviewed pinned TLS; this is a test client only.
    """
    url = urlsplit(invite["endpoint"])
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    ctx.minimum_version = ssl.TLSVersion.TLSv1_3
    with socket.create_connection((url.hostname, url.port), timeout=5) as raw:
        with ctx.wrap_socket(raw, server_hostname=url.hostname) as sock:
            der = sock.getpeercert(binary_form=True)
    cert = x509.load_der_x509_certificate(der)
    spki = cert.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    assert secrets.compare_digest(hashlib.sha256(spki).hexdigest(), invite["pin"]), "wrong SPKI pin"
    trusted = ssl.create_default_context(cadata=ssl.DER_cert_to_PEM_cert(der))
    trusted.minimum_version = ssl.TLSVersion.TLSv1_3
    with socket.create_connection((url.hostname, url.port), timeout=5) as raw:
        with trusted.wrap_socket(raw, server_hostname=url.hostname) as sock:
            assert sock.version() == "TLSv1.3"
    return trusted


def run(binary):
    process = subprocess.Popen([binary, "-dev-loopback"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        endpoint = process.stdout.readline().strip().split(": ", 1)[1]
        local = process.stdout.readline().strip().split(": ", 1)[1]
        admin_url, admin_token = local.split("/#")
        assert "DEVELOPMENT" in process.stdout.readline()
        def admin(path, body=None):
            return call(admin_url + path, "GET" if body is None else "POST", body, admin_token)
        admin("/resume", {})
        admin("/invite", {})
        invite = admin("/state")["invitation"]
        assert invite["endpoint"] == endpoint
        try:
            pinned_context(dict(invite, pin="0" * 64))
        except AssertionError as e:
            assert "wrong SPKI" in str(e)
        else:
            raise AssertionError("wrong pin accepted")
        ctx = pinned_context(invite)
        print("PASS actual process / TLS1.3 / trusted SPKI / wrong pin refused before credentials")
        token = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
        sender = str(uuid.uuid4())
        claim = {"version": 1, "inviteId": invite["inviteId"], "inviteSecret": invite["inviteSecret"], "senderId": sender, "senderName": "Desktop test sender", "targetDeviceId": invite["targetDeviceId"], "clientToken": token}
        pending = call(endpoint + "/v1/pairing/claim", "POST", claim, ctx=ctx, expected=202)
        admin("/approve", {"claimId": pending["claimId"]})
        active = call(endpoint + "/v1/pairing/claims/" + pending["claimId"], token=token, ctx=ctx)
        epoch = active["pairingEpoch"]
        admin("/bind", {"epoch": epoch, "revision": admin("/state")["document"]["revision"]})
        print("PASS trusted claim / explicit local approval / bound controlled document")
        config = admin("/manage/commands")
        assert len(config["rules"]) == 12 and all(not r["enabled"] and not r["grantEpoch"] for r in config["rules"])
        rule = dict(next(r for r in config["rules"] if r["id"] == "legacy-google"), enabled=True)
        admin("/manage/commands", {"op": "save", "revision": config["revision"], "id": rule["id"], "rule": rule})
        config = admin("/manage/commands")
        admin("/manage/commands", {"op": "grant", "revision": config["revision"], "id": rule["id"], "epoch": epoch})
        config = admin("/manage/commands")
        dry = admin("/manage/commands", {"op": "test", "revision": config["revision"], "text": "电脑指令，谷歌搜索中文 & x=1"})
        assert dry["matched"] and not dry["executed"] and "www.google.com" in dry["target"]
        call(endpoint + "/v1/voice-input/actions", "POST", {}, token, epoch, ctx, 404)
        print("PASS actual receiver / local rule persistence and grant / non-executing preview / no LAN action route")
        parts = ["# 语音笔记\n\n", "- [ ] Hello 中文 🕊\r\n", "> **甲乙甲**\n"]
        records, receipts = [], []
        for seq, text in enumerate(parts, 1):
            d = {"version": 1, "deliveryId": str(uuid.uuid4()), "segmentId": str(uuid.uuid4()), "senderId": sender, "targetDeviceId": invite["targetDeviceId"], "pairingEpoch": epoch, "sequence": seq, "kind": "segment", "formatVersion": 1, "payload": text, "payloadHash": hashlib.sha256(text.encode()).hexdigest()}
            r = call(endpoint + "/v1/voice-input/segments", "POST", d, token, epoch, ctx, 202)
            assert r["state"] == "APPLIED"
            records.append(d)
            receipts.append(r)
            assert admin("/state")["document"]["text"] == "".join(parts[:seq])
        assert call(endpoint + "/v1/voice-input/segments", "POST", records[-1], token, epoch, ctx) == receipts[-1]
        assert admin("/state")["document"]["text"] == "".join(parts)
        print("PASS 3 automatic durable document appends / CRLF / Markdown / duplicate retry")
        r = receipts[-1]
        undo = {"version": 1, "operationId": str(uuid.uuid4()), "deliveryId": r["deliveryId"], "targetDeviceId": invite["targetDeviceId"], "pairingEpoch": epoch, "expectedReceiptRevision": r["revision"], "payloadHash": r["payloadHash"], "appliedAnchor": r["appliedAnchor"]}
        result = call(endpoint + "/v1/voice-input/segments/" + r["deliveryId"] + "/undo", "POST", undo, token, epoch, ctx)
        assert result["state"] == "UNDONE"
        assert admin("/state")["document"]["text"] == "".join(parts[:2])
        assert call(endpoint + "/v1/voice-input/segments/" + r["deliveryId"] + "/undo", "POST", undo, token, epoch, ctx) == result
        print("PASS conditional undo / idempotent undo")
        admin("/unbind", {})
        admin("/save", {"text": "用户修改\n", "revision": admin("/state")["document"]["revision"]})
        admin("/bind", {"epoch": epoch, "revision": admin("/state")["document"]["revision"]})
        r = receipts[1]
        undo.update(operationId=str(uuid.uuid4()), deliveryId=r["deliveryId"], expectedReceiptRevision=r["revision"], payloadHash=r["payloadHash"], appliedAnchor=r["appliedAnchor"])
        call(endpoint + "/v1/voice-input/segments/" + r["deliveryId"] + "/undo", "POST", undo, token, epoch, ctx, 409)
        assert admin("/state")["document"]["text"] == "用户修改\n"
        print("PASS manual edit preserved against stale undo")
        admin("/revoke", {"epoch": epoch})
        call(endpoint + "/v1/health", token=token, epoch=epoch, ctx=ctx, expected=403)
        print("PASS revocation / no further authenticated access")
    finally:
        process.terminate()
        process.wait(timeout=10)
        assert process.returncode == 0, "receiver did not exit cleanly"
        print("PASS graceful independent process exit")


if __name__ == "__main__":
    run(sys.argv[1])
