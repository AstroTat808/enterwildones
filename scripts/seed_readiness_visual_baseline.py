#!/usr/bin/env python3
"""Compose only four reviewed readiness screenshots from immutable PR #110 source.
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

REVIEWED_SHA = "686b56235d48306bb0be73bfa62ba65732d3b2ea"
REVIEWED_RUN = 48322826016
REVIEWED_ARTIFACT = 16297311205
REVIEWED_IMAGES = {
    "admin-event-day-desktop": "2a20dc569a0cc49dd44310f150d3fb7de7325a01e338bb65bc1742e41aa96a55",
    "admin-live-desktop": "8e1031780b28e4c362c60241cb5a84b3aa13f8289e0001c302d0ee931fbcd55d",
    "admin-launch-desktop": "edea16e03aedb8c01780ff949c17ab2d5f88b7f38c635f6277231fd547488561",
    "admin-rehearsal-desktop": "d0bef10d4f44c135cda6d48b3009dd9b745e2aeefe648d72ed76cbb0fe2ae553",
}

def compose_readiness(previous, reviewed, target, cases):
    previous,reviewed,target=[Path(x).resolve() for x in (previous,reviewed,target)]
    if len({previous,reviewed,target})!=3 or target.exists():
        raise ValueError("Refusing to overwrite an approved baseline.")
    prior=json.loads((previous/"manifest.json").read_text(encoding="utf-8"))
    names=[c["name"] for c in cases]
    old={r["name"]:r for r in prior["cases"]}
    if len(old)!=len(names) or set(old)!=set(names) or not set(REVIEWED_IMAGES).issubset(old):
        raise ValueError("Incomplete VIP baseline.")
    if {p.name for p in reviewed.iterdir()}!={n+".png" for n in REVIEWED_IMAGES}:
        raise ValueError("Unexpected reviewed readiness scope.")
    records=[]
    target.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".readiness-baseline-",dir=target.parent) as tmp:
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
            records.append({"name":name,"source":"reviewed-readiness" if approved else old[name]["source"],"sha256":digest,**({"reviewedArtifactSha256":REVIEWED_IMAGES[name],"reviewedSha":REVIEWED_SHA,"reviewedRun":REVIEWED_RUN,"reviewedArtifact":REVIEWED_ARTIFACT} if approved else {})})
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
    with tempfile.TemporaryDirectory(prefix="reviewed-readiness-") as tmp:
        dest=Path(tmp)/"screenshots"
        program="""
import json,sys
from pathlib import Path
sys.path.insert(0,'scripts')
import visual_regression as visual
from seed_passport_visual_baseline import reference_server
names=set(json.loads(sys.argv[2]))
cases=[c for c in visual.CASES if c['name'] in names]
if len(cases)!=len(names): raise ValueError('Missing reviewed readiness cases')
with reference_server(visual,Path('site').resolve()) as url:
    visual.capture(url,Path(sys.argv[1]),cases=cases)
"""
        subprocess.run([sys.executable,"-c",program,str(dest),json.dumps(sorted(REVIEWED_IMAGES))],cwd=reference,env={**os.environ,"PYTHONDONTWRITEBYTECODE":"1"},check=True)
        manifest=compose_readiness(args.previous,dest,args.target,candidate.CASES)
    candidate.OUT.mkdir(parents=True,exist_ok=True)
    shutil.copy2(args.target/"manifest.json",candidate.OUT/"readiness-baseline-manifest.json")
    print(json.dumps({"reviewedSha":REVIEWED_SHA,"approvedCases":manifest["approvedCases"],"preservedCases":len(manifest["cases"])-len(REVIEWED_IMAGES)}))
    return 0
if __name__=="__main__":
    raise SystemExit(main())
