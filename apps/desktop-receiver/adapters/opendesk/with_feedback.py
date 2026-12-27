"""Run Go tests or builds against the OpenDesk panel host without editing its checkout.

    python3 adapters/opendesk/with_feedback.py test -race -run Feedback ./internal/voiceinputingress

The Go overlay uses the same receiver feedback package as desktop-receiver.
Set OPENDESK_ROOT to select a different OpenDesk source checkout.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("test", "build"):
        raise SystemExit(__doc__)
    here = Path(__file__).resolve().parent
    receiver = here.parents[1]
    root = Path(os.environ.get("OPENDESK_ROOT", receiver.parents[2] / "clawdesk")).resolve()
    host = root / "internal/voiceinputingress"
    with tempfile.TemporaryDirectory(prefix="voice-input-feedback-") as scratch:
        stage = Path(scratch)
        for name in ("ingress.go", "pairing.go", "draft_delivery.go"):
            shutil.copyfile(host / name, stage / name)
        # Fail closed on an incompatible host. The patch only ever sees copies.
        subprocess.run(["patch", "-p1", "-f", "-F0", "-i", str(here / "ingress.patch")],
                       cwd=stage, check=True)
        sources = {host / src.name: src for src in stage.glob("*.go")}
        extra = {host / src.name: src for src in (here / "_overlay").glob("*.go")}
        for path in extra:
            if path.exists():
                raise SystemExit(f"Host already provides {path.name}")
        sources.update(extra)
        manifest = stage / "overlay.json"
        manifest.write_text(json.dumps({"Replace": {str(k): str(v) for k, v in sources.items()}}))
        # Go vet needs a physical directory for each new package. Keep both
        # the module override and the package outside the host checkout.
        package = "opendesk/internal/voiceinputingress/feedback"
        shared = stage / "feedback"
        shutil.copytree(receiver / "internal/feedback", shared)
        (shared / "go.mod").write_text(f"module {package}\n\ngo 1.23\n")
        mod = stage / "host.mod"
        mod.write_text((root / "go.mod").read_text() + f"\nrequire {package} v0.0.0\n"
                       f"replace {package} => {json.dumps(str(shared))}\n")
        shutil.copyfile(root / "go.sum", stage / "host.sum")
        return subprocess.call(["go", sys.argv[1], "-mod=readonly", f"-modfile={mod}",
                                f"-overlay={manifest}", *sys.argv[2:]], cwd=root)


if __name__ == "__main__":
    sys.exit(main())
