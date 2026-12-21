#!/usr/bin/env python3
"""Preserve v16 and re-render only six screenshots from the reviewed PR #104 SHA.

Reviewed artifact: Actions run 47623816987, artifact 15976713324.
The candidate cannot select its own approval SHA, cases, or fixture code.
No comparison thresholds, routes, viewports or browser coverage are changed.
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

from seed_passport_visual_baseline import image_digest, verify_baseline, verify_reference_site

REVIEWED_SHA = "8ab3d6e539aff6bd548b2211d0f00c09857c22ea"
PASSPORT_SHA = "498eacb407dbda2a98896cdcbb07de2e51e0c2a5"
REVIEWED_RUN = 47623816987
REVIEWED_ARTIFACT = 15976713324
REVIEWED_IMAGES = {
    "passport-auth-desktop": "50abe6638fd5636b78a78074c4e3838e1f75de9e794b04196cf6f713821df216",
    "ticket-access-desktop": "abbc7b7ab1b5bff554055b27ba5a15179005a653bd8da92a0ebb1762ebfee8a7",
    "ticket-addons-desktop": "7bd4f6a8ab9b9b614076c9a93b4f5afd65c80db44a394697dc2951ccfacc2d4a",
    "admin-overview-desktop": "c641e2d0a10c1e7d6e0bd9d4a5d3d34e307b81dd53426396590860121bcb310a",
    "admin-launch-desktop": "d92dfab4e7b1ea47ab44cc337279f17aed26d152561285f915dfb06912029840",
    "check-in-phone": "d292a486f07bcde73c6d58e399babf976076eb2acb7349010c7d7e7a61fbc874",
}

def compose_integrated(previous, reviewed, target, cases):
    previous, reviewed, target = [Path(p).resolve() for p in (previous, reviewed, target)]
    if len({previous, reviewed, target}) != 3 or target.exists():
        raise ValueError("Refusing to overwrite or alias a baseline source.")
    prior = verify_baseline(previous, cases, PASSPORT_SHA)
    names = [case["name"] for case in cases]
    if not set(REVIEWED_IMAGES).issubset(names):
        raise ValueError("Missing reviewed integrated case.")
    expected = {name + ".png" for name in REVIEWED_IMAGES}
    actual = {p.name for p in reviewed.iterdir()}
    if actual != expected:
        raise ValueError("Reviewed directory must contain exactly the six approved screenshots.")
    old_records = {record["name"]:record for record in prior["cases"]}
    records = []
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".integrated-", dir=target.parent) as tmp:
        assembled = Path(tmp) / "baseline"
        assembled.mkdir()
        for name in names:
            approved = name in REVIEWED_IMAGES
            source = (reviewed if approved else previous) / (name + ".png")
            digest = image_digest(source)
            if not approved and digest != old_records[name]["sha256"]:
                raise ValueError("Unrelated approved screenshot changed.")
            destination = assembled / (name + ".png")
            shutil.copy2(source, destination)
            if image_digest(destination) != digest:
                raise ValueError("Baseline copy integrity failed.")
            records.append({
                "name":name, "source":"reviewed-integrated" if approved else old_records[name]["source"],
                "sha256":digest,
                **({"reviewedArtifactSha256":REVIEWED_IMAGES[name]} if approved else {})
            })
        manifest = {"schemaVersion":1,"priorBaseline":prior,"reviewedSha":REVIEWED_SHA,
                    "reviewedRun":REVIEWED_RUN,"reviewedArtifact":REVIEWED_ARTIFACT,
                    "approvedCases":sorted(REVIEWED_IMAGES),"cases":records}
        (assembled / "manifest.json").write_text(json.dumps(manifest, indent=2)+"\n", encoding="utf-8")
        assembled.rename(target)
    return manifest

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--previous",required=True,type=Path)
    parser.add_argument("--reference",required=True,type=Path)
    parser.add_argument("--target",required=True,type=Path)
    args=parser.parse_args()
    import visual_regression as candidate
    reference=args.reference.resolve()
    verify_reference_site(reference / "site", REVIEWED_SHA)
    # Require pristine reviewed source and fixture scripts, not candidate copies.
    dirty=subprocess.check_output(["git","-C",str(reference),"status","--porcelain","--untracked-files=all","--","site","scripts"],text=True)
    if dirty:
        raise ValueError("Reviewed reference contains uncommitted site or fixture changes.")
    verify_baseline(args.previous,candidate.CASES,PASSPORT_SHA)
    if args.target.exists():
        raise ValueError("Refusing to overwrite an existing integrated baseline.")
    with tempfile.TemporaryDirectory(prefix="reviewed-integrated-") as tmp:
        dest=Path(tmp).resolve()/"screenshots"
        # Execute the immutable reference's capture and fixture implementations.
        # Capture only the explicitly reviewed cases with the original viewports.
        program = """
import json, sys
from pathlib import Path
sys.path.insert(0, 'scripts')
import visual_regression as visual
from seed_passport_visual_baseline import reference_server
names = set(json.loads(sys.argv[2]))
cases = [c for c in visual.CASES if c['name'] in names]
if len(cases) != len(names):
    raise ValueError('Reviewed cases missing from pinned reference')
with reference_server(visual, Path('site').resolve()) as url:
    visual.capture(url, Path(sys.argv[1]), cases=cases)
"""
        subprocess.run([sys.executable,"-c",program,str(dest),json.dumps(sorted(REVIEWED_IMAGES))],
                       cwd=reference,env={**os.environ,"PYTHONDONTWRITEBYTECODE":"1"},check=True)
        manifest=compose_integrated(args.previous,dest,args.target,candidate.CASES)
    candidate.OUT.mkdir(parents=True,exist_ok=True)
    shutil.copy2(args.target/"manifest.json",candidate.OUT/"integrated-baseline-manifest.json")
    print(json.dumps({"reviewedSha":REVIEWED_SHA,"approvedCases":manifest["approvedCases"],
                      "preservedCases":len(manifest["cases"])-len(REVIEWED_IMAGES)}))
    return 0

if __name__=="__main__":
    raise SystemExit(main())
