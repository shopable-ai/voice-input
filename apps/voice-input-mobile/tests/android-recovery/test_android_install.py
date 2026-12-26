"""Recovery installation checks. All external commands are replaced with local fixtures."""

from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from android import Android, CheckFailed, PACKAGE


BASE = "/data/app/~~abc/test-1==/base.apk"
CURRENT = "am get-current-user"
DEVICE = "getprop ro.kernel.qemu"
USERS = f"dumpsys package {PACKAGE}"
PATHS = f"pm path --user 0 {PACKAGE}"
LIST = f"pm list packages -u --user 0 {PACKAGE}"
ACTIVITY = PACKAGE + "/.MainActivity"
USER_ZERO = "    User 0: ceDataInode=123 installed=true hidden=false"
SIGNER = "Signer #1 certificate SHA-256 digest: " + "a" * 64


def badging(version, package=PACKAGE):
    return f"package: name='{package}' versionCode='{version}' versionName='1.0'"


class AndroidInstallTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = self.enterContext(TemporaryDirectory())
        apk = Path(directory) / "local.apk"
        apk.write_bytes(b"candidate")
        self.args = SimpleNamespace(device_kind="physical", apk=apk, aapt="sdk/aapt", allow_replace=True)
        self.android = Android("fixture-adb", "selected")
        self.installs = []
        self.replies = {
            CURRENT: "0", DEVICE: "", USERS: USER_ZERO, LIST: "", PATHS: f"package:{BASE}",
            f"sha256sum {BASE}": sha256(b"candidate").hexdigest() + "  " + BASE,
            f"run-as {PACKAGE} id -u": "10100",
            "cmd package resolve-activity --brief --user 0 -a android.intent.action.MAIN "
            f"-c android.intent.category.LAUNCHER {PACKAGE}": ACTIVITY,
            f"am start --user 0 -W -n {ACTIVITY}": "Status: ok",
            "candidate.badging": badging(10), "installed.badging": badging(9),
            "candidate.signers": SIGNER, "installed.signers": SIGNER,
            "install": "Performing Streamed Install\nSuccess\n",
        }
        self.enterContext(patch("android.command", side_effect=self.command))

    def command(self, *args, **options):
        if args[0] in ("sdk/aapt", "sdk/apksigner"):
            name = Path(args[-1]).read_text()
            key = name + {("sdk/aapt", "dump", "badging"): ".badging",
                          ("sdk/apksigner", "verify", "--print-certs"): ".signers"}[args[:-1]]
        else:
            self.assertEqual(args[:3], ("fixture-adb", "-s", "selected"))
            if args[3] == "pull":
                self.assertEqual(args[4], BASE)
                Path(args[5]).write_bytes(b"installed")
                return 0, b""
            if args[3] == "install":
                self.installs.append(args[4:-1])
                self.assertEqual(options, dict(timeout=180, merge_stderr=True))
                self.assertEqual(Path(args[-1]).read_bytes(), b"candidate")
                key = "install"
            else:
                self.assertEqual(args[3], "shell")
                key = " ".join(args[4:])
        reply = self.replies[key]
        if isinstance(reply, list):
            reply = reply.pop(0)
        return reply if isinstance(reply, tuple) else (0, reply.encode())

    async def rejected(self):
        with self.assertRaises(CheckFailed):
            await self.android.preflight(self.args)
        self.assertEqual(self.installs, [])

    async def test_physical_never_installs_missing_or_shared_package(self):
        other = "    User 10: installed=true"
        for users in ("", "User 0: installed=false", other, USER_ZERO + "\n" + other):
            for replace in (False, True):
                with self.subTest(users=users, replace=replace):
                    self.args.allow_replace = replace
                    self.replies[USERS] = users
                    await self.rejected()

    async def test_rejects_unconfirmed_user_device_and_base_before_install(self):
        for key, reply in ((CURRENT, "10"), (CURRENT, ["0", "10"]), (DEVICE, "1"),
                           (PATHS, (1, b"")), (PATHS, ""), (PATHS, "Error: unknown package"),
                           (PATHS, f"package:{BASE}\npackage:{BASE}"), (USERS, [USER_ZERO, ""]),
                           (PATHS, [f"package:{BASE}", "package:/data/app/changed/base.apk"])):
            with self.subTest(key=key, reply=reply), patch.dict(self.replies, {key: reply}):
                await self.rejected()

    async def test_blank_serial_rejected_before_query(self):
        self.android = Android("fixture-adb", " ")
        await self.rejected()

    async def test_rejects_wrong_package_downgrade_and_unverified_or_changed_signers(self):
        for key, reply in (("candidate.badging", badging(10, "com.shopable.voiceinput.mobile")),
                           ("installed.badging", badging(9, PACKAGE + ".other")),
                           ("candidate.badging", badging(8)), ("installed.badging", badging("")),
                           ("candidate.signers", (1, SIGNER.encode())), ("installed.signers", ""),
                           ("candidate.signers", SIGNER[:-1] + "b"),
                           ("candidate.signers", SIGNER + "\nSigner #2 certificate SHA-256 digest: incomplete"),
                           ("installed.signers", SIGNER + "\nSigner #2 certificate SHA-256 digest: " + "b" * 64)):
            with self.subTest(key=key, reply=reply), patch.dict(self.replies, {key: reply}):
                await self.rejected()

    async def test_only_explicit_equal_or_newer_update_for_user_zero(self):
        for kind in ("physical", "emulator"):
            self.args.device_kind = kind
            self.replies[DEVICE] = "1" if kind == "emulator" else "0"
            self.args.allow_replace = False
            await self.rejected()
            self.args.allow_replace = True
            for version in (9, 10):
                self.replies["candidate.badging"] = badging(version)
                await self.android.preflight(self.args)
                self.assertEqual(self.installs, [("--user", "0", "-r")])
                self.installs.clear()

    async def test_only_confirmed_emulator_can_install_fresh_and_final_status_must_succeed(self):
        self.args.device_kind = "emulator"
        self.args.allow_replace = False
        self.replies[USERS] = ""
        await self.rejected()  # Physical device labelled as emulator.
        self.replies[DEVICE] = "1"
        with patch.dict(self.replies, {"candidate.badging": badging(10, "com.shopable.voiceinput.mobile")}):
            await self.rejected()
        for reply in ((1, b""), f"package:{PACKAGE}"):
            with patch.dict(self.replies, {LIST: reply}):
                await self.rejected()
        for failure in ("Success\nFailure [INSTALL_FAILED]\n", "", (1, b"Success")):
            with patch.dict(self.replies, install=failure), self.assertRaises(CheckFailed):
                await self.android.preflight(self.args)
            self.assertEqual(self.installs, [("--user", "0")])
            self.installs.clear()
        await self.android.preflight(self.args)
        self.assertEqual(self.installs, [("--user", "0")])
        self.assertEqual(self.android.activity, ACTIVITY)

    async def test_failed_readback_stops_without_retry(self):
        self.replies[f"sha256sum {BASE}"] = "unexpected"
        with self.assertRaises(CheckFailed):
            await self.android.preflight(self.args)
        self.assertEqual(self.installs, [("--user", "0", "-r")])
        self.assertIsNone(self.android.activity)

    async def test_no_apk_reuses_existing_isolated_package(self):
        self.args = SimpleNamespace(device_kind="physical", apk=None)
        self.replies[PATHS] = f"package:/data/app/example/split.apk\npackage:{BASE}"
        await self.android.preflight(self.args)
        await self.android.start()
        self.assertEqual(self.installs, [])

    async def test_no_apk_rejects_missing_package_or_another_user(self):
        self.args = SimpleNamespace(device_kind="physical", apk=None)
        for key, reply in ((PATHS, ""), (CURRENT, "10"), (f"run-as {PACKAGE} id -u", "1010100")):
            with self.subTest(key=key), patch.dict(self.replies, {key: reply}):
                await self.rejected()
