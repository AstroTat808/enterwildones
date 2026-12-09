#!/usr/bin/env python3
"""Compose only the reviewed Launch Control screenshot from immutable PR #112 source.
All other approved cases, thresholds, browser coverage and fixture code are preserved.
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

REVIEWED_SHA = "d4b2aec0554801de6d98bd6add8936e955382dd2"
REVIEWED_RUN = 48331665809
REVIEWED_ARTIFACT = 16300216974
REVIEWED_IMAGES = {
    "admin-launch-desktop": "c84038a34e39fdf9df5913415c17ee957523456b5b7f127039bde5cbc43cc55c",
}

def compose_commissioning(previous, reviewed, target, cases):
    previous,reviewed,target=[Path(x).resolve() for x in (previous,reviewed,target)]
    if len({previous,reviewed,target})!=3 or target.exists():
        raise ValueError("Refusing to overwrite an approved baseline.")
    prior=json.loads((previous/"manifest.json").read_text(encoding="utf-8"))
    names=[c["name"] for c in cases]
    old={r["name"]:r for r in prior["cases"]}
    if len(old)!=len(names) or set(old)!=set(names) or not set(REVIEWED_IMAGES).issubset(old):
        raise ValueError("Incomplete readiness baseline.")
    if {p.name for p in reviewed.iterdir()}!={n+".png" for n in REVIEWED_IMAGES}:
        raise ValueError("Unexpected reviewed commissioning scope.")
    records=[]
    target.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".commissioning-baseline-",dir=target.parent) as tmp:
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
            records.append({"name":name,"source":"reviewed-commissioning" if approved else old[name]["source"],"sha256":digest,**({"reviewedArtifactSha256":REVIEWED_IMAGES[name],"reviewedSha":REVIEWED_SHA,"reviewedRun":REVIEWED_RUN,"reviewedArtifact":REVIEWED_ARTIFACT} if approved else {})})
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
    verify_reference_site(reference/"site", REVIEWED_SHA)
    dirty=subprocess.check_output(["git","-C",str(reference),"status","--porcelain","--untracked-files=all","--","site","scripts"],text=True)
    if dirty:
        raise ValueError("Reviewed reference has uncommitted changes.")
    with tempfile.TemporaryDirectory(prefix="reviewed-commissioning-") as tmp:
        dest=Path(tmp)/"screenshots"
        program="""
import json,sys
from pathlib import Path
sys.path.insert(0,'scripts')
import visual_regression as visual
from seed_passport_visual_baseline import reference_server
names=set(json.loads(sys.argv[2]))
cases=[c for c in visual.CASES if c['name'] in names]
if len(cases)!=len(names): raise ValueError('Missing reviewed commissioning cases')
with reference_server(visual,Path('site').resolve()) as url:
    visual.capture(url,Path(sys.argv[1]),cases=cases)
"""
        subprocess.run([sys.executable,"-c",program,str(dest),json.dumps(sorted(REVIEWED_IMAGES))],cwd=reference,env={**os.environ,"PYTHONDONTWRITEBYTECODE":"1"},check=True)
        manifest=compose_commissioning(args.previous,dest,args.target,candidate.CASES)
    candidate.OUT.mkdir(parents=True,exist_ok=True)
    shutil.copy2(args.target/"manifest.json",candidate.OUT/"commissioning-baseline-manifest.json")
    print(json.dumps({"reviewedSha":REVIEWED_SHA,"approvedCases":manifest["approvedCases"],"preservedCases":len(manifest["cases"])-len(REVIEWED_IMAGES)}))
    return 0
if __name__=="__main__":
    raise SystemExit(main())
