"""Render approved brand assets and verify production-served public artwork."""
import argparse
import base64
import hashlib
import io
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, build_opener, HTTPRedirectHandler

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "scripts/logo-integrity-manifest.json"
MAX_BYTES = 2_000_000
ORIGIN = os.environ.get("PRODUCTION_BASE_URL") or "https://enterwildones.com"
if ORIGIN != "https://enterwildones.com":
    import re
    if not re.fullmatch(r"https://[a-f0-9]{24}--enterwildones\.netlify\.app", ORIGIN):
        raise ValueError("Unexpected hosted logo audit target")
MIME = {".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def production_bytes(asset):
    url = ORIGIN + asset["path"]
    req = Request(url, headers={"Cache-Control": "no-cache", "Accept-Encoding": "identity"})
    with build_opener(NoRedirect).open(req, timeout=15) as res:
        if res.status != 200 or res.geturl() != url:
            raise ValueError("Unexpected production URL or HTTP status")
        if res.headers.get_content_type() != MIME[Path(asset["file"]).suffix]:
            raise ValueError("Unexpected production content type")
        return res.read(MAX_BYTES + 1)


def inspect_asset(page, asset, data):
    if not data or len(data) > MAX_BYTES:
        raise ValueError("Invalid asset length")
    if hashlib.sha256(data).hexdigest() != asset["sha256"]:
        raise ValueError("Asset differs from reviewed artwork")
    suffix = Path(asset["file"]).suffix
    if suffix != ".svg":
        with Image.open(io.BytesIO(data)) as img:
            img.verify()
        with Image.open(io.BytesIO(data)) as img:
            img.load()
            if img.size != (asset["width"], asset["height"]):
                raise ValueError("Incorrect decoded bitmap dimensions")
    result = page.evaluate("""async ({url, width, height}) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (img.naturalWidth !== width || img.naturalHeight !== height)
        throw Error('Incorrect natural dimensions: '+img.naturalWidth+' × '+img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(img,0,0);
      const pixels=ctx.getImageData(0,0,width,height).data;
      let left=width,top=height,right=-1,bottom=-1;
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        if(pixels[(y*width+x)*4+3]>24){
          left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
        }
      }
      if(right<0)throw Error('No visible artwork');
      return {width,height,insets:{left,top,right:width-right-1,bottom:height-bottom-1}};
    }""", {"url": f"data:{MIME[suffix]};base64," + base64.b64encode(data).decode("ascii"),
            "width": asset["width"], "height": asset["height"]})
    if min(result["insets"].values()) < asset["padding"]:
        raise ValueError(f"Required transparent clearance {asset['padding']}px; observed {result['insets']}")
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--hosted", action="store_true", help="Also verify live public assets against this exact commit")
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text())
    report = {"sha": os.environ.get("GITHUB_SHA"), "scannedAt": datetime.now(timezone.utc).isoformat(),
              "hosted": args.hosted, "assets": []}
    output = ROOT / "visual-results/logo-integrity/report.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(offline=True)
            page = context.new_page()
            for asset in manifest["assets"]:
                row = {"file": asset["file"], "label": asset["label"], "kind": asset["kind"], "status": "failed"}
                try:
                    data = (ROOT / asset["file"]).read_bytes()
                    row.update(inspect_asset(page, asset, data))
                    if args.hosted and asset["kind"] == "public":
                        row["production"] = inspect_asset(page, asset, production_bytes(asset))
                    row["status"] = "passed"
                except Exception as exc:
                    # Do not emit URLs, image bytes or multiline annotation injection.
                    row["reason"] = str(exc).splitlines()[0][:300]
                    print(f"::error title=Logo integrity::LOGO_INTEGRITY: {asset['file']}: {row['reason']}")
                report["assets"].append(row)
            browser.close()
    except Exception as exc:
        report["scanError"] = str(exc).splitlines()[0][:300]
        print("::error title=Logo integrity::LOGO_INTEGRITY: scanner could not complete")
    passed = sum(a["status"] == "passed" for a in report["assets"])
    total = len(manifest["assets"])
    report.update({"passed": passed, "expected": total, "status": "passed" if passed == total and not report.get("scanError") else "failed"})
    output.write_text(json.dumps(report, indent=2) + "\n")
    summary = f"## Logo integrity — {passed}/{total} passed\n"
    summary += "Production public artwork plus repository Wallet package.\n" if args.hosted else "Release candidate artwork and Wallet package.\n"
    summary += "\n| Asset | Status |\n| --- | --- |\n"
    summary += "".join(f"| {a['label']} | {a['status']} |\n" for a in report["assets"])
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
            stream.write(summary)
    print(f"Logo integrity: {passed}/{total}; {report['status']}")
    return 0 if report["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
