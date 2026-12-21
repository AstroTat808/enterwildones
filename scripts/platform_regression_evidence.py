#!/usr/bin/env python3
"""Create and validate exact-head fixture-browser evidence.

This verifies the existing hosted-suite case matrix when run offline on a
candidate. It does not claim coverage of every platform route/workflow:
admin-interface-qa and other feature suites remain independently mandatory.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
from production_visual_qa import SUITES, viewport_groups

SCHEMA = "platform-fixture-browser-v1"
def matrix():
    return {(suite, browser, group)
            for suite in SUITES
            for browser in ("chromium", "webkit")
            for group in (("0", "1", "2", "3") if browser == "webkit" and suite != "staff" else ("all",))}

def identity(row):
    return (row["suite"], row["browser"], row["group"])

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)

def checksum(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()

def check_sha(sha):
    if not isinstance(sha, str) or not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Valid full candidate SHA required")
    return sha

def validate_report(suite, browser, group, records):
    if (suite, browser, group) not in matrix():
        raise ValueError("Unexpected matrix shard")
    expected = {(case.name, viewport[0]): (case.path, viewport[1])
                for case in SUITES[suite] for viewport in viewport_groups(browser, group)}
    seen = set()
    reduced_motion = 0
    if not isinstance(records, list):
        raise ValueError("Missing browser evidence")
    for row in records:
        if not isinstance(row, dict) or row.get("suite") != suite or row.get("browser") != browser:
            raise ValueError("Mismatched suite or engine")
        if row.get("failed") is not False or type(row.get("status")) is not int or not 200 <= row["status"] < 400:
            raise ValueError("Mandatory browser case did not pass")
        if row.get("reducedMotion") is True:
            reduced_motion += 1
            if row.get("case") != SUITES[suite][0].name or row.get("media") is not True or row.get("activeAnimatedCandidates") != 0:
                raise ValueError("Reduced-motion evidence failed or incomplete")
            continue
        key = (row.get("case"), row.get("viewport"))
        if key in seen or key not in expected or expected[key] != (row.get("path"), row.get("width")):
            raise ValueError("Missing, duplicate or unexpected case/viewport")
        # An absent evidence field is not equivalent to an empty failure list.
        for field in ("pageErrors", "consoleErrors", "requestFailures", "assetFailures", "stateFailures"):
            if row.get(field) != []:
                raise ValueError("Required browser evidence incomplete or failed")
        if row.get("mobileMenuOk") is False:
            raise ValueError("Mobile navigation failed")
        seen.add(key)
    if seen != set(expected) or reduced_motion != 1:
        raise ValueError("Incomplete exact viewport/case coverage")
    return len(seen) + reduced_motion

def make_evidence(sha, suite, browser, group, records):
    count = validate_report(suite, browser, group, records)
    body = {"schema":SCHEMA,"sha":check_sha(sha),"suite":suite,"browser":browser,
            "group":group,"caseCount":count,"records":records}
    return {**body,"digest":checksum(body)}

def validate_aggregate(sha, shards):
    check_sha(sha)
    counts = Counter()
    total = 0
    for row in shards:
        if not isinstance(row, dict) or row.get("schema") != SCHEMA or row.get("sha") != sha:
            raise ValueError("Incorrect SHA or evidence schema")
        body = {k:v for k,v in row.items() if k != "digest"}
        if row.get("digest") != checksum(body):
            raise ValueError("Artifact digest mismatch")
        group = identity(row)
        count = validate_report(*group, row.get("records"))
        if type(row.get("caseCount")) is not int or row["caseCount"] != count:
            raise ValueError("Manifest count mismatch")
        total += count
        counts[group] += 1
    if counts != Counter({entry:1 for entry in matrix()}):
        raise ValueError("Missing, duplicated or unexpected matrix artifacts")
    return {"sha":sha,"schema":SCHEMA,"matrixShards":len(counts),"caseCount":total,"decision":"PASS",
            "scope":"Existing responsive suite matrix; additional route/workflow and screenshot gates are separate."}

def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("--sha", required=True)
    sub = cli.add_subparsers(dest="mode", required=True)
    create = sub.add_parser("create")
    create.add_argument("--suite", required=True); create.add_argument("--browser", required=True)
    create.add_argument("--group", required=True); create.add_argument("--report", type=Path, required=True)
    create.add_argument("--output", type=Path, required=True)
    merge = sub.add_parser("aggregate")
    merge.add_argument("--artifacts", type=Path, required=True)
    args = cli.parse_args()
    actual = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if check_sha(args.sha) != actual:
        raise ValueError("Checkout differs from the expected PR head")
    if args.mode == "create":
        row = make_evidence(args.sha,args.suite,args.browser,args.group,json.loads(args.report.read_text()))
        args.output.write_text(json.dumps(row,indent=2)+"\n")
    else:
        shards = [json.loads(p.read_text()) for p in sorted(args.artifacts.rglob("platform-evidence.json"))]
        print(json.dumps(validate_aggregate(args.sha, shards), indent=2))

if __name__ == "__main__":
    main()
