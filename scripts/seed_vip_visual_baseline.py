#!/usr/bin/env python3
"""Preserve prior integrated screenshots; compose eight individually reviewed VIP cases.

Source: immutable PR 111 commit, run 48207642926, artifact 16237904421.
The corrected 430px purchased credential was separately reviewed in run
48208950237, artifact 16240022078. Each approved case is captured from
its own immutable reviewed source, except the historically unstable 390px
reference, which is replayed from the original hash-verified approval artifact.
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
CORRECTED_SHA = "8d746a2ee90dccd6f322b93f1aa2377ce2f46850"
CORRECTED_RUN = 48208950237
CORRECTED_ARTIFACT = 16240022078
CORRECTED_CASE = "passport-purchased-430"
REVIEWED_IMAGES = {
    "passport-redeemed-eligible-320": "6f6b38de6e12d8fd5111273ef9795eb18137331f444e9b3ee06a0da74824cf93",
    "passport-redeemed-eligible-1440": "45bd1db3bda2d93bd0a701e5ff60703042ce4be8e3aadf133d3b2b0882e4aa41",
    "passport-purchased-320": "44cd52ffecbed9aa9fe14eebe0e05d798956b4661c000da354bd86251fa35ac0",
    "passport-purchased-390": "c4cb9abe28d6b98a78c6864432f66f771428bab28ac97c97e66ed3911bbaeff1",
    "passport-purchased-430": "5ba3eb9ca874d5ca45e9636c04ef914abf05bd1ae4018f8ec07db9b6abea20de",
    "passport-purchased-768": "96f5ea14487fee593499ecc19be0518c5cd248e299bae86291006530f3232a21",
    "passport-purchased-1440": "38d9c4a2932d09690c124962518c1876ae0ac383418a90433ab98e34bd981a37",
    "ticket-access-desktop": "6ea7267300da85f6ee0d9f42833a34b069273c1ee66dfd525bb88a6d3432b91b",
}

# The reviewed 390px locator capture is timing-sensitive at masthead compaction.
# Preserve the exact originally approved artifact bytes; never take this
# reference from the candidate or update the digest to match a new capture.
PINNED_CASE = "passport-purchased-390"
PINNED_REFERENCE = Path(__file__).resolve().parent / "approved-visual-references" / (PINNED_CASE + ".png")


def restore_pinned_reference(reviewed: Path):
    if image_digest(PINNED_REFERENCE) != REVIEWED_IMAGES[PINNED_CASE]:
        raise ValueError("Pinned VIP approval artifact hash mismatch: " + PINNED_CASE)
    destination = reviewed / (PINNED_CASE + ".png")
    if destination.exists() or destination.is_symlink():
        raise ValueError("Refusing to overwrite a reviewed screenshot: " + PINNED_CASE)
    shutil.copy2(PINNED_REFERENCE, destination)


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
    # A reference checkout is necessary but not sufficient: its renderer may
    # produce different pixels. Every approved image must match its recorded
    # review artifact, not merely its own newly generated manifest.
    for name, approved_hash in REVIEWED_IMAGES.items():
        if image_digest(reviewed / (name + ".png")) != approved_hash:
            raise ValueError("VIP approval artifact hash mismatch: " + name)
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
            records.append({"name":name,"source":"reviewed-vip" if approved else old[name]["source"],"sha256":digest,**({"reviewedArtifactSha256":REVIEWED_IMAGES[name],"reviewedSha":CORRECTED_SHA if name==CORRECTED_CASE else REVIEWED_SHA,"reviewedRun":CORRECTED_RUN if name==CORRECTED_CASE else REVIEWED_RUN,"reviewedArtifact":CORRECTED_ARTIFACT if name==CORRECTED_CASE else REVIEWED_ARTIFACT} if approved else {})})
        manifest={"schemaVersion":1,"priorBaseline":prior,"reviewedSha":REVIEWED_SHA,"reviewedRun":REVIEWED_RUN,"reviewedArtifact":REVIEWED_ARTIFACT,"approvedCases":sorted(REVIEWED_IMAGES),"cases":records}
        (assembled/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf-8")
        assembled.rename(target)
    return manifest

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ("previous","reference","corrected-reference","target"):
        p.add_argument("--"+name,type=Path,required=True)
    args=p.parse_args()
    import visual_regression as candidate
    reference=args.reference.resolve()
    corrected=args.corrected_reference.resolve()
    for source,sha in ((reference,REVIEWED_SHA),(corrected,CORRECTED_SHA)):
        verify_reference_site(source/"site",sha)
        dirty=subprocess.check_output(["git","-C",str(source),"status","--porcelain","--untracked-files=all","--","site","scripts"],text=True)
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
        for source,names in ((reference,sorted(set(REVIEWED_IMAGES)-{CORRECTED_CASE,PINNED_CASE})),(corrected,[CORRECTED_CASE])):
            subprocess.run([sys.executable,"-c",program,str(dest),json.dumps(names)],cwd=source,env={**os.environ,"PYTHONDONTWRITEBYTECODE":"1"},check=True)
        restore_pinned_reference(dest)
        manifest=compose_vip(args.previous,dest,args.target,candidate.CASES)
    candidate.OUT.mkdir(parents=True,exist_ok=True)
    shutil.copy2(args.target/"manifest.json",candidate.OUT/"vip-baseline-manifest.json")
    print(json.dumps({"reviewedSha":REVIEWED_SHA,"approvedCases":manifest["approvedCases"],"preservedCases":len(manifest["cases"])-len(REVIEWED_IMAGES)}))
    return 0
if __name__=="__main__":
    raise SystemExit(main())
