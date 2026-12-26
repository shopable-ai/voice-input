"""ADB operations scoped to the isolated debug package and owned reverse map."""

import asyncio
from contextlib import asynccontextmanager
import hashlib
import os
from pathlib import Path
import re
import shlex
import shutil
from tempfile import TemporaryDirectory
from time import monotonic_ns
from uuid import uuid4
import xml.etree.ElementTree as ET


DEFAULT_PACKAGE = "com.shopable.voiceinput.mobile.r25arecovery"
PACKAGE = os.getenv("VOICE_INPUT_RECOVERY_TEST_PACKAGE", DEFAULT_PACKAGE)
if PACKAGE not in {
    DEFAULT_PACKAGE,
    "com.shopable.voiceinput.mobile.r25accept20261203",
    "com.shopable.voiceinput.mobile.voicefailureqa20261203",
    "com.shopable.voiceinput.mobile.realvoiceqa20261203",
    "com.shopable.voiceinput.mobile.realvoice20261203",
    "com.shopable.voiceinput.mobile.realvoiceaccept20261203",
    "com.shopable.voiceinput.mobile.realvoicedemo20261203",
}:
    raise ValueError("unsupported Voice Input recovery application ID")
DEVICE_PORT = 28767
ENDPOINT = f"ws://127.0.0.1:{DEVICE_PORT}/"
DB = "voice-input-mobile-r1.sqlite"


class CheckFailed(Exception):
    pass


def check(condition, message):
    if not condition:
        raise CheckFailed(message)


async def command(*args, timeout=20, merge_stderr=False):
    try:
        proc = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.PIPE,
                                                    stderr=asyncio.subprocess.STDOUT if merge_stderr else asyncio.subprocess.PIPE)
    except OSError:
        raise CheckFailed("could not launch a required program") from None
    try:
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout)
    except TimeoutError:
        proc.kill()
        await proc.wait()
        raise CheckFailed("a required command timed out") from None
    return proc.returncode, stdout


async def apk_identity(aapt, apk):
    code, metadata = await command(aapt, "dump", "badging", str(apk))
    packages = re.findall(rb"^package: name='([^']+)' versionCode='([0-9]+)'", metadata, re.M)
    check(code == 0 and len(packages) == 1 and packages[0][0] == PACKAGE.encode(),
          "APK application ID or version code missing or incompatible with recovery package")
    apksigner = os.path.join(os.path.dirname(aapt), "apksigner")
    code, output = await command(apksigner, "verify", "--print-certs", str(apk), timeout=60)
    signers = re.findall(rb"^(?:V[\d.]+ )?Signer(?: #\d+)?:? certificate SHA-256 digest: ([0-9a-fA-F]{64})\r?$",
                         output, re.M)
    check(code == 0 and signers and len(signers) == output.count(b"certificate SHA-256 digest:"),
          "could not verify recovery APK signing certificate")
    return int(packages[0][1]), {signer.lower() for signer in signers}


class Android:
    def __init__(self, adb, serial):
        self.prefix = (adb, "-s", serial)
        self.dump_path = f"/data/local/tmp/r25a-ui-{uuid4().hex}.xml"
        self.activity = None

    async def call(self, *args, timeout=20, required=True, merge_stderr=False):
        code, raw = await command(*self.prefix, *args, timeout=timeout, merge_stderr=merge_stderr)
        check(not required or code == 0, f"ADB command failed ({args[0]})")
        return raw

    async def shell(self, *args, timeout=20):
        return (await self.call("shell", *args, timeout=timeout)).decode().strip()

    async def check_target(self, device_kind):
        check(self.prefix[-1].strip(), "expected explicit ADB serial")
        check(await self.shell("am", "get-current-user") == "0", "expected Android user 0")
        qemu = await self.shell("getprop", "ro.kernel.qemu")
        check((qemu == "1") == (device_kind == "emulator"), "ADB target type differs from --device-kind")

    async def apk_paths(self):
        lines = (await self.shell("pm", "path", "--user", "0", PACKAGE)).splitlines()
        check(all(re.fullmatch(r"package:/[A-Za-z0-9._+=~/-]+\.apk", line) for line in lines),
              "invalid installed APK paths")
        entries = [line.removeprefix("package:") for line in lines]
        check(sum(path.endswith("/base.apk") for path in entries) == 1 and len(entries) == len(set(entries)),
              "expected one installed recovery base APK for user 0")
        return sorted(entries, key=lambda path: (not path.endswith("/base.apk"), path))

    async def install_base(self, device_kind):
        # Android shares APK code across users, even with install --user 0.
        info = await self.shell("dumpsys", "package", PACKAGE)
        users = re.findall(r"(?m)^[ \t]*User (\d+):.*\binstalled=true\b", info)
        if device_kind == "emulator" and not users:
            # A failed pm path query is never evidence of a fresh emulator.
            if not await self.shell("pm", "list", "packages", "-u", "--user", "0", PACKAGE):
                return None
        check(users == ["0"], "recovery package must already be installed exclusively for user 0")
        return (await self.apk_paths())[0]

    async def install(self, args):
        base = await self.install_base(args.device_kind)
        check(not base or args.allow_replace, "isolated package already installed, use --allow-replace to update")
        with TemporaryDirectory(prefix="recovery-apk-") as directory:
            # Verify and install the same bytes even if the build output changes.
            candidate = Path(directory) / "candidate.apk"
            shutil.copyfile(args.apk, candidate)
            version, signers = await apk_identity(args.aapt, candidate)
            if base:
                current = Path(directory) / "installed.apk"
                await self.call("pull", base, str(current), timeout=180)
                old_version, old_signers = await apk_identity(args.aapt, current)
                check(signers == old_signers, "recovery APK signing certificate mismatch")
                check(version >= old_version, "recovery APK version downgrade refused")
            await self.check_target(args.device_kind)
            check(await self.install_base(args.device_kind) == base, "recovery installation changed during verification")
            flags = ("-r",) if base else ()
            installed = await self.call("install", "--user", "0", *flags, str(candidate), timeout=180, merge_stderr=True)
            check(installed.strip().splitlines()[-1:] == [b"Success"], "isolated APK install did not report success")
            await self.check_target(args.device_kind)
            installed_base = (await self.apk_paths())[0]
            result = await self.shell("sha256sum", installed_base, timeout=60)
            with candidate.open("rb") as file:
                check(result.split() == [hashlib.file_digest(file, "sha256").hexdigest(), installed_base],
                      "installed recovery APK differs from verified candidate")

    async def preflight(self, args):
        await self.check_target(args.device_kind)
        if args.apk:
            await self.install(args)
        else:
            await self.apk_paths()
        identity = await self.shell("run-as", PACKAGE, "id", "-u")
        check(identity.isdecimal() and 10000 <= int(identity) < 100000, "expected run-as for user 0")
        component = await self.shell("cmd", "package", "resolve-activity", "--brief", "--user", "0", "-a",
                                     "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", PACKAGE)
        activity = component.splitlines()[-1] if component else ""
        check(re.fullmatch(re.escape(PACKAGE) + r"/[.A-Za-z0-9_$]+", activity),
              "launcher did not resolve to isolated package")
        self.activity = activity

    async def mappings(self):
        raw = (await self.call("reverse", "--list")).decode()
        return {parts[-2]: parts[-1] for line in raw.splitlines()
                if len(parts := line.split()) >= 2}

    @asynccontextmanager
    async def reverse(self, host_port):
        device, host = f"tcp:{DEVICE_PORT}", f"tcp:{host_port}"
        check(device not in await self.mappings(), "device recovery reverse port is occupied")
        await self.call("reverse", "--no-rebind", device, host)
        try:
            check((await self.mappings()).get(device) == host, "could not verify owned reverse map")
            yield
        finally:
            if (await self.mappings()).get(device) == host:
                await self.call("reverse", "--remove", device)

    async def start(self):
        check(self.activity is not None, "isolated launcher unavailable")
        result = await self.shell("am", "start", "--user", "0", "-W", "-n", self.activity)
        check("Status: ok" in result, "isolated app did not start")

    async def force_stop(self):
        await self.shell("am", "force-stop", "--user", "0", PACKAGE)

    async def foreground(self):
        window = await self.shell("dumpsys", "window")
        line = next((line for line in window.splitlines() if "mCurrentFocus=" in line), "")
        check(re.search(r"\s" + re.escape(PACKAGE) + r"/", line), "isolated app lacks window focus")

    async def ui(self):
        stamp = monotonic_ns()
        dump = f"uiautomator dump {self.dump_path} >/dev/null && cat {self.dump_path}; "
        cleanup = f"rm -f {self.dump_path}"
        try:
            raw = await self.call("exec-out", f"{dump} result=$?; {cleanup}; exit $result", timeout=10)
            return UiTree(ET.fromstring(raw), stamp, monotonic_ns())
        except ET.ParseError:
            raise CheckFailed("could not parse Android accessibility hierarchy") from None
        except CheckFailed:
            await self.call("shell", "rm", "-f", self.dump_path, required=False)
            raise

    async def tap(self, point, times=1):
        await self.foreground()
        x, y = point
        await self.shell("; ".join([f"input tap {x} {y}"] * times))

    async def move(self, phase, point):
        await self.shell("input", "motionevent", phase, *(str(n) for n in point))

    async def db_bundle(self):
        # Keep the base DB and WAL together. No SHM or private files leave the package.
        inner = f"cd files/SQLite && if [ -f {DB}-wal ]; then tar -cf - {DB} {DB}-wal; else tar -cf - {DB}; fi"
        remote = f"run-as {PACKAGE} sh -c {shlex.quote(inner)}"
        return await self.call("exec-out", remote)

    async def screenshot(self, path: Path):
        await self.foreground()
        raw = await self.call("exec-out", "screencap", "-p")
        check(raw.startswith(b"\x89PNG\r\n\x1a\n"), "invalid Android screenshot")
        with path.open("xb") as file:
            file.write(raw)
        path.chmod(0o600)


class UiTree:
    def __init__(self, root, started_ns=0, completed_ns=0):
        self.nodes = [node for node in root.iter("node") if node.get("package") == PACKAGE]
        self.started_ns = started_ns
        self.completed_ns = completed_ns

    def find(self, values, *, label=False, click=False, substring=False):
        for item in self.nodes:
            if click and (item.get("clickable") != "true" or item.get("enabled") != "true"):
                continue
            attribute = ("text", "content-desc") if label else ("text", "content-desc", "resource-id")
            for name in attribute:
                found = item.get(name, "")
                if any((found == value or found.endswith(":id/" + value)
                        or (substring and value in found)) for value in values):
                    return item
        return None

    @staticmethod
    def center(node):
        bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        check(bounds, "accessibility node has invalid screen coordinates")
        left, top, right, bottom = map(int, bounds.groups())
        check(right > left and bottom > top, "accessibility node is off-screen")
        return (left + right) // 2, (top + bottom) // 2
