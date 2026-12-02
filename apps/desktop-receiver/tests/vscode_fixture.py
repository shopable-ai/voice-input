#!/usr/bin/env python3
"""Isolated real TLS sender fixture for actual VS Code extension-host tests.
All credentials stay in private subprocess pipes; no real phone claim.
"""
import base64
import hashlib
import json
import os
import secrets
import subprocess
import sys
import uuid
from process_smoke import call, pinned_context

def main(binary):
    receiver = subprocess.Popen([binary, "-dev-loopback", "-enable-vscode-candidate"],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        endpoint = receiver.stdout.readline().strip().split(": ", 1)[1]
        local = receiver.stdout.readline().strip().split(": ", 1)[1]
        admin_url, admin_token = local.split("/#")
        assert "DEVELOPMENT" in receiver.stdout.readline()
        adapter = receiver.stdout.readline().strip().split(": ", 1)[1]
        assert adapter.startswith("http://127.0.0.1:")
        def admin(path, body=None):
            return call(admin_url + path, "GET" if body is None else "POST", body, admin_token)
        admin("/resume", {})
        sender = str(uuid.uuid4())
        sender_name = "Isolated VS Code test sender"
        if pair_sender := os.environ.get("VOICE_INPUT_PAIR_SENDER"):
            admin("/pairing-code", {})
            state = admin("/state")
            active = json.loads(subprocess.check_output(
                [pair_sender, endpoint, "-", "-", sender, sender_name],
                input=state["pairingCode"] + "\n", text=True, timeout=18,
            ))
            device, epoch, token = active["targetDeviceId"], active["pairingEpoch"], active["clientToken"]
            assert device == state["deviceId"]
            ctx = pinned_context({"endpoint": endpoint, "pin": active["pin"]})
        else:
            admin("/invite", {})
            invite = admin("/state")["invitation"]
            ctx = pinned_context(invite)
            token = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
            device = invite["targetDeviceId"]
            pending = call(endpoint + "/v1/pairing/claim", "POST", {
                "version": 1, "inviteId": invite["inviteId"], "inviteSecret": invite["inviteSecret"],
                "senderId": sender, "senderName": sender_name, "targetDeviceId": device,
                "clientToken": token}, ctx=ctx, expected=202)
            admin("/approve", {"claimId": pending["claimId"]})
            epoch = call(endpoint + "/v1/pairing/claims/" + pending["claimId"], token=token, ctx=ctx)["pairingEpoch"]
        print(json.dumps({"adapter": adapter, "sender": sender, "device": device, "epoch": epoch}), flush=True)
        records, undos = {}, {}
        route = endpoint + "/v1/voice-input/segments"
        for line in sys.stdin:
            try:
                q = json.loads(line)
                action = q["action"]
                if action == "send":
                    payload = q["payload"]
                    d = {"version": 1, "deliveryId": q["id"], "segmentId": str(uuid.uuid4()),
                         "senderId": sender, "targetDeviceId": device, "pairingEpoch": epoch,
                         "sequence": q["sequence"], "kind": q.get("kind", "segment"),
                         "formatVersion": 1, "payload": payload,
                         "payloadHash": hashlib.sha256(payload.encode()).hexdigest()}
                    records[d["deliveryId"]] = d
                    result = call(route, "POST", d, token, epoch, ctx, 202)
                elif action == "query":
                    result = call(route + "/" + q["id"], token=token, epoch=epoch, ctx=ctx)
                elif action == "duplicate":
                    result = call(route, "POST", records[q["id"]], token, epoch, ctx)
                elif action == "undo":
                    receipt = q["receipt"]
                    u = {"version": 1, "operationId": str(uuid.uuid4()), "deliveryId": receipt["deliveryId"],
                         "targetDeviceId": device, "pairingEpoch": epoch,
                         "expectedReceiptRevision": receipt["revision"], "payloadHash": receipt["payloadHash"],
                         "appliedAnchor": receipt["appliedAnchor"]}
                    undos[u["deliveryId"]] = u
                    result = call(route + "/" + u["deliveryId"] + "/undo", "POST", u, token, epoch, ctx, 202)
                elif action == "duplicateUndo":
                    u = undos[q["id"]]
                    result = call(route + "/" + u["deliveryId"] + "/undo", "POST", u, token, epoch, ctx)
                else:
                    raise ValueError("unknown test action")
                print(json.dumps({"ok": True, "value": result}), flush=True)
            except Exception as e:
                print(json.dumps({"ok": False, "error": type(e).__name__}), flush=True)
    finally:
        receiver.terminate()
        receiver.wait(timeout=10)
        assert receiver.returncode == 0

if __name__ == "__main__":
    main(sys.argv[1])
