#!/usr/bin/env python3
"""Compose only the reviewed VIP upgrade and reporting screenshots.

Every unrelated approved case, comparison threshold, browser shard and fixture
remains byte-for-byte inherited from the previously approved baseline.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from seed_passport_visual_baseline import image_digest, verify_reference_site


REVIEWED_SHA = "208155ec543a7c5652a912ca85a0c1194fcc91cb"
REVIEWED_RUN = 50604681542
REVIEWED_ARTIFACT = 17357950364
REVIEWED_IMAGES = {
    "admin-overview-desktop": "2a3e293ba0822f9e2077e53f8ac5d5ed6d9a397c824d111459682a2aa390f73b",
    "ticket-addons-desktop": "3be502c9f0675cd374457a28829dfb4b81642fb3353bb7db33a7c233cdad1c03",
}


def compose_vip_upgrades(previous: Path, reviewed: Path, target: Path, cases: list[dict]) -> dict:
    previous, reviewed, target = [Path(value).resolve() for value in (previous, reviewed, target)]
    if len({previous, reviewed, target}) != 3 or target.exists():
        raise ValueError("Refusing to overwrite an approved baseline.")

    prior = json.loads((previous / "manifest.json").read_text(encoding="utf-8"))
    names = [case["name"] for case in cases]
    old = {record["name"]: record for record in prior["cases"]}
    if len(old) != len(names) or set(old) != set(names) or not set(REVIEWED_IMAGES).issubset(old):
        raise ValueError("Incomplete Launch Control baseline.")
    if {path.name for path in reviewed.iterdir()} != {name + ".png" for name in REVIEWED_IMAGES}:
        raise ValueError("Unexpected reviewed VIP upgrade and reporting scope.")

    records = []
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".vip-upgrades-baseline-", dir=target.parent) as temporary:
        assembled = Path(temporary) / "baseline"
        assembled.mkdir()
        for name in names:
            prior_file = previous / (name + ".png")
            if image_digest(prior_file) != old[name]["sha256"]:
                raise ValueError("Prior baseline image changed: " + name)
            approved = name in REVIEWED_IMAGES
            source = (reviewed if approved else previous) / (name + ".png")
            destination = assembled / (name + ".png")
            shutil.copy2(source, destination)
            digest = image_digest(destination)
            if digest != image_digest(source):
                raise ValueError("Baseline copy integrity failed.")
            record = {
                "name": name,
                "source": "reviewed-vip-upgrades" if approved else old[name]["source"],
                "sha256": digest,
            }
            if approved:
                if digest != REVIEWED_IMAGES[name]:
                    raise ValueError("Recreated screenshot differs from reviewed artifact: " + name)
                record.update(
                    reviewedArtifactSha256=REVIEWED_IMAGES[name],
                    reviewedSha=REVIEWED_SHA,
                    reviewedRun=REVIEWED_RUN,
                    reviewedArtifact=REVIEWED_ARTIFACT,
                )
            records.append(record)
        manifest = {
            "schemaVersion": 1,
            "priorBaseline": prior,
            "reviewedSha": REVIEWED_SHA,
            "reviewedRun": REVIEWED_RUN,
            "reviewedArtifact": REVIEWED_ARTIFACT,
            "approvedCases": sorted(REVIEWED_IMAGES),
            "cases": records,
        }
        (assembled / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        assembled.rename(target)
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("previous", "reference", "target"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()

    import visual_regression as candidate

    reference = args.reference.resolve()
    verify_reference_site(reference / "site", REVIEWED_SHA)
    dirty = subprocess.check_output(
        ["git", "-C", str(reference), "status", "--porcelain", "--untracked-files=all", "--", "site", "scripts"],
        text=True,
    )
    if dirty:
        raise ValueError("Reviewed reference has uncommitted changes.")

    with tempfile.TemporaryDirectory(prefix="reviewed-vip-upgrades-") as temporary:
        destination = Path(temporary) / "screenshots"
        program = """
import json,sys
from pathlib import Path
sys.path.insert(0,'scripts')
import visual_regression as visual
from seed_passport_visual_baseline import reference_server
names=set(json.loads(sys.argv[2]))
cases=[case for case in visual.CASES if case['name'] in names]
if len(cases)!=len(names): raise ValueError('Missing reviewed VIP upgrade and reporting case')
with reference_server(visual,Path('site').resolve()) as url:
    visual.capture(url,Path(sys.argv[1]),cases=cases)
"""
        subprocess.run(
            [sys.executable, "-c", program, str(destination), json.dumps(sorted(REVIEWED_IMAGES))],
            cwd=reference,
            env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
            check=True,
        )
        manifest = compose_vip_upgrades(args.previous, destination, args.target, candidate.CASES)

    candidate.OUT.mkdir(parents=True, exist_ok=True)
    shutil.copy2(args.target / "manifest.json", candidate.OUT / "vip-upgrades-baseline-manifest.json")
    print(
        json.dumps(
            {
                "reviewedSha": REVIEWED_SHA,
                "approvedCases": manifest["approvedCases"],
                "preservedCases": len(manifest["cases"]) - len(REVIEWED_IMAGES),
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
