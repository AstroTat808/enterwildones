#!/usr/bin/env python3
"""Compose only the reviewed homepage finale and footer screenshots.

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


REVIEWED_SHA = "15c47f0483027c8187fc1484b1c4951fe4b97e2a"
REVIEWED_RUN = 50633525653
REVIEWED_ARTIFACT = 17369203051
REVIEWED_IMAGES = {
    "home-footer-desktop": "2cbec374769a91b32741dee843e8f71eebbe9e6138eeea72f1aad2c4814356a1",
    "home-footer-phone": "da44399ba0d8699172610ae091e7c495049005d936c94925dab816b31c530c5b",
    "home-footer-wide": "036f230b7764eef5e2894bc918bba7e8a797030fd5881ce75bda6b7dbcda3de1",
    "home-passport-close-desktop": "2cbec374769a91b32741dee843e8f71eebbe9e6138eeea72f1aad2c4814356a1"
}


def compose_home_finale(previous: Path, reviewed: Path, target: Path, cases: list[dict]) -> dict:
    previous, reviewed, target = [Path(value).resolve() for value in (previous, reviewed, target)]
    if len({previous, reviewed, target}) != 3 or target.exists():
        raise ValueError("Refusing to overwrite an approved baseline.")

    prior = json.loads((previous / "manifest.json").read_text(encoding="utf-8"))
    names = [case["name"] for case in cases]
    old = {record["name"]: record for record in prior["cases"]}
    if len(old) != len(names) or set(old) != set(names) or not set(REVIEWED_IMAGES).issubset(old):
        raise ValueError("Incomplete VIP upgrades baseline.")
    if {path.name for path in reviewed.iterdir()} != {name + ".png" for name in REVIEWED_IMAGES}:
        raise ValueError("Unexpected reviewed homepage finale and footer scope.")

    records = []
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".home-finale-baseline-", dir=target.parent) as temporary:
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
                "source": "reviewed-home-finale" if approved else old[name]["source"],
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

    with tempfile.TemporaryDirectory(prefix="reviewed-home-finale-") as temporary:
        destination = Path(temporary) / "screenshots"
        program = """
import json,sys
from pathlib import Path
sys.path.insert(0,'scripts')
import visual_regression as visual
from seed_passport_visual_baseline import reference_server
names=set(json.loads(sys.argv[2]))
cases=[case for case in visual.CASES if case['name'] in names]
if len(cases)!=len(names): raise ValueError('Missing reviewed homepage finale and footer case')
with reference_server(visual,Path('site').resolve()) as url:
    visual.capture(url,Path(sys.argv[1]),cases=cases)
"""
        subprocess.run(
            [sys.executable, "-c", program, str(destination), json.dumps(sorted(REVIEWED_IMAGES))],
            cwd=reference,
            env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
            check=True,
        )
        manifest = compose_home_finale(args.previous, destination, args.target, candidate.CASES)

    candidate.OUT.mkdir(parents=True, exist_ok=True)
    shutil.copy2(args.target / "manifest.json", candidate.OUT / "home-finale-baseline-manifest.json")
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
