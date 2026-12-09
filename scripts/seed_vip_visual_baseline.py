#!/usr/bin/env python3
"""Preserve prior integrated screenshots; compose seven reviewed VIP cases.

Source: immutable PR 111 commit, run 48207642926, artifact 16237904421.
The 430px purchased credential is NOT approved because a skip-link overlay
was visible in the screenshot. The unchanged comparator must still pass it.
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

REVIEWED_SHA = "20edc5ae808b7f12d8f7e15d8f372bde4cbd0633"
REVIEWED_RUN = 48207642926
REVIEWED_ARTIFACT = 16237904421
REVIEWED_IMAGES = {
    "passport-redeemed-eligible-320": "6f6b38de6e12d8fd5111273ef9795eb18137331f444e9b3ee06a0da74824cf93",
    "passport-redeemed-eligible-1440": "45bd1db3bda2d93bd0a701e5ff60703042ce4be8e3aadf133d3b2b0882e4aa41",
    "passport-purchased-320": "44cd52ffecbed9aa9fe14eebe0e05d798956b4661c000da354bd86251fa35ac0",
    "passport-purchased-390": "c4cb9abe28d6b98a78c6864432f66f771428bab28ac97c97e66ed3911bbaeff1",
    "passport-purchased-768": "96f5ea14487fee593499ecc19be0518c5cd248e299bae86291006530f3232a21",
    "passport-purchased-1440": "38d9c4a2932d09690c124962518c1876ae0ac383418a90433ab98e34bd981a37",
    "ticket-access-desktop": "6ea7267300da85f6ee0d9f42833a34b069273c1ee66dfd525bb88a6d3432b91b",
}

def compose_vip(previous, reviewed, target, cases):
    previous,reviewed,target=[Path(x).resolve() for x in (previous,reviewed,target)]
    if len({previous,reviewed,target})!=3 or target.exists():
        raise ValueError("Refusing to overwrite an approved baseline.")
    prior=json.loads((previous/"manifest.json").read_text(encoding="utf-8"))
    names=[c["name"] for c in cases]
    old={r["name"]:r for r in prior["cases"]}
    if len(old)!=len(names) or set(old)!=set(names) or not set(REVIEWED_IMAGES).issubset(old):
        raise ValueError("Incomplete integrated baseline.")
    if {p.name for p in reviewed.iterdir()}!={n+".png" for n in REVIEWED_IMAGES}:
        raise ValueError("Unexpected reviewed VIP scope.")
    records=[]
    target.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".vip-baseline-",dir=target.parent) as tmp:
        assembled=Path(tmp)/"baseline"
        assembled.mkdir()
        for name in names:
            prior_file=previous/(name+".png")
            if image_digest(prior_file)!=old[name]["sha256"]:
                raise ValueError("Prior baseline image changed: "+name)
            approved=name in REVIEWED_IMAGES
            source=(reviewed if approved else previous)/(name+".png")
            dest=assembled/(name+".png")
            shutil.copy2(source,dest)
            digest=image_digest(dest)
            if digest!=image_digest(source):
                raise ValueError("Baseline copy integrity failed.")
            records.append({"name":name,"source":"reviewed-vip" if approved else old[name]["source"],"sha256":digest,**({"reviewedArtifactSha256":REVIEWED_IMAGES[name]} if approved else {})})
        manifest={"schemaVersion":1,"priorBaseline":prior,"reviewedSha":REVIEWED_SHA,"reviewedRun":REVIEWED_RUN,"reviewedArtifact":REVIEWED_ARTIFACT,"approvedCases":sorted(REVIEWED_IMAGES),"cases":records}
        (assembled/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf-8")
        assembled.rename(target)
    return manifest

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ("previous","reference","target"):
        p.add_argument("--"+name,type=Path,required=True)
    args=p.parse_args()
    import visual_regression as candidate
    reference=args.reference.resolve()
    verify_reference_site(reference/"site",REVIEWED_SHA)
    dirty=subprocess.check_output(["git","-C",str(reference),"status","--porcelain","--untracked-files=all","--","site","scripts"],text=True)
    if dirty:
        raise ValueError("Reviewed reference has uncommitted changes.")
    with tempfile.TemporaryDirectory(prefix="reviewed-vip-") as tmp:
        dest=Path(tmp)/"screenshots"
        program="""
import json,sys
from pathlib import Path
sys.path.insert(0,'scripts')
import visual_regression as visual
from seed_passport_visual_baseline import reference_server
names=set(json.loads(sys.argv[2]))
cases=[c for c in visual.CASES if c['name'] in names]
if len(cases)!=len(names): raise ValueError('Missing reviewed VIP cases')
with reference_server(visual,Path('site').resolve()) as url:
    visual.capture(url,Path(sys.argv[1]),cases=cases)
"""
        subprocess.run([sys.executable,"-c",program,str(dest),json.dumps(sorted(REVIEWED_IMAGES))],cwd=reference,env={**os.environ,"PYTHONDONTWRITEBYTECODE":"1"},check=True)
        manifest=compose_vip(args.previous,dest,args.target,candidate.CASES)
    candidate.OUT.mkdir(parents=True,exist_ok=True)
    shutil.copy2(args.target/"manifest.json",candidate.OUT/"vip-baseline-manifest.json")
    print(json.dumps({"reviewedSha":REVIEWED_SHA,"approvedCases":manifest["approvedCases"],"preservedCases":len(manifest["cases"])-len(REVIEWED_IMAGES)}))
    return 0
if __name__=="__main__":
    raise SystemExit(main())
