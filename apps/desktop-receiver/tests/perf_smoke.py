#!/usr/bin/env python3
"""Linux loopback baseline only: 100 real requests, not LAN/phone/ASR performance."""
import base64
import hashlib
import os
import secrets
import subprocess
import sys
import time
import uuid
from process_smoke import call, pinned_context


def main(binary):
    p = subprocess.Popen([binary, "-dev-loopback"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        endpoint = p.stdout.readline().strip().split(": ", 1)[1]
        local, token = p.stdout.readline().strip().split(": ", 1)[1].split("/#")
        p.stdout.readline()
        def admin(path, body=None):
            return call(local + path, "GET" if body is None else "POST", body, token)
        admin("/resume", {})
        admin("/invite", {})
        invite = admin("/state")["invitation"]
        ctx = pinned_context(invite)
        sender = str(uuid.uuid4())
        peer_token = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
        claim = dict(version=1, inviteId=invite["inviteId"], inviteSecret=invite["inviteSecret"], senderId=sender, senderName="Perf test", targetDeviceId=invite["targetDeviceId"], clientToken=peer_token)
        claim_id = call(endpoint + "/v1/pairing/claim", "POST", claim, ctx=ctx, expected=202)["claimId"]
        admin("/approve", {"claimId": claim_id})
        epoch = call(endpoint + "/v1/pairing/claims/" + claim_id, token=peer_token, ctx=ctx)["pairingEpoch"]
        admin("/bind", {"epoch": epoch, "revision": admin("/state")["document"]["revision"]})
        ms = []
        text = "语音 Markdown 🕊\n" * 48
        for i in range(1, 101):
            d = dict(version=1, deliveryId=str(uuid.uuid4()), segmentId=str(uuid.uuid4()), senderId=sender, targetDeviceId=invite["targetDeviceId"], pairingEpoch=epoch, sequence=i, kind="segment", formatVersion=1, payload=text, payloadHash=hashlib.sha256(text.encode()).hexdigest())
            start = time.monotonic_ns()
            r = call(endpoint + "/v1/voice-input/segments", "POST", d, peer_token, epoch, ctx, 202)
            ms.append((time.monotonic_ns() - start) / 1e6)
            assert r["state"] == "APPLIED"
            if i % 10 == 0:
                admin("/state")
            time.sleep(0.12)
        assert admin("/state")["document"]["text"] == text * 100
        ms.sort()
        print(f"N=100 payload={len(text.encode())} bytes p50={ms[49]:.2f} ms p95={ms[94]:.2f} ms p99={ms[98]:.2f} ms max={ms[-1]:.2f} ms; failures=0 duplicate=0 lost=0")
        if os.path.exists(f"/proc/{p.pid}/status"):
            with open(f"/proc/{p.pid}/status") as f:
                rss = next(x.strip() for x in f if x.startswith("VmRSS:"))
            def cpu_ticks():
                with open(f"/proc/{p.pid}/stat") as f:
                    fields = f.read().rsplit(")", 1)[1].split()
                    return int(fields[11]) + int(fields[12])
            t0 = cpu_ticks()
            start = time.monotonic()
            time.sleep(2)
            cpu = (cpu_ticks() - t0) / os.sysconf("SC_CLK_TCK") / (time.monotonic() - start) * 100
            print(f"post-load {rss}; 2s idle one-core CPU={cpu:.2f}%")
    finally:
        p.terminate()
        p.wait(timeout=10)
        assert p.returncode == 0


if __name__ == "__main__":
    main(sys.argv[1])
