import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import seed_vip_visual_baseline as vip
from seed_passport_visual_baseline import APPROVED_PASSPORT_CASES, compose_baseline
from seed_integrated_visual_baseline import REVIEWED_IMAGES, PASSPORT_SHA, compose_integrated

class IntegratedBaselineTest(unittest.TestCase):
    def setUp(self):
        self.tmp=TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root=Path(self.tmp.name)
        self.old,self.passport,self.prior,self.reviewed,self.target=[root/n for n in ("old","passport","prior","reviewed","target")]
        for folder in (self.old,self.passport,self.reviewed):
            folder.mkdir()
        self.names=sorted(set(APPROVED_PASSPORT_CASES)|set(REVIEWED_IMAGES)|{"home-desktop"})
        self.cases=[{"name":n} for n in self.names]
        for n in self.names:
            (self.old/(n+".png")).write_bytes(("old:"+n).encode())
            (self.passport/(n+".png")).write_bytes(("passport:"+n).encode())
        for n in REVIEWED_IMAGES:
            (self.reviewed/(n+".png")).write_bytes(("reviewed:"+n).encode())
        compose_baseline(self.prior,self.old,self.passport,self.cases,PASSPORT_SHA)

    def compose(self):
        return compose_integrated(self.prior,self.reviewed,self.target,self.cases)

    def test_only_six_approved_cases_change(self):
        manifest=self.compose()
        self.assertEqual(len(REVIEWED_IMAGES),6)
        self.assertEqual(manifest["approvedCases"],sorted(REVIEWED_IMAGES))
        for n in self.names:
            source=self.reviewed if n in REVIEWED_IMAGES else self.prior
            self.assertEqual((self.target/(n+".png")).read_bytes(),(source/(n+".png")).read_bytes())

    def test_missing_or_extra_reviewed_images_fail_closed(self):
        (self.reviewed/"home-desktop.png").write_bytes(b"unreviewed")
        with self.assertRaises(ValueError):self.compose()
        (self.reviewed/"home-desktop.png").unlink()
        (self.reviewed/"check-in-phone.png").unlink()
        with self.assertRaises(ValueError):self.compose()
        self.assertFalse(self.target.exists())

    def test_prior_tampering_is_rejected(self):
        (self.prior/"home-desktop.png").write_bytes(b"tampered")
        with self.assertRaises(ValueError):self.compose()
        self.assertFalse(self.target.exists())

    def test_existing_baseline_not_overwritten(self):
        self.compose()
        prior=(self.target/"manifest.json").read_bytes()
        with self.assertRaises(ValueError):self.compose()
        self.assertEqual((self.target/"manifest.json").read_bytes(),prior)

class VipApprovalArtifactTest(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.prior, self.reviewed, self.target = [root/n for n in ("prior", "reviewed", "target")]
        self.prior.mkdir()
        self.reviewed.mkdir()
        self.names = sorted(set(vip.REVIEWED_IMAGES) | {"home-desktop"})
        self.cases = [{"name": name} for name in self.names]
        records = []
        for name in self.names:
            data = ("prior:" + name).encode()
            (self.prior / (name + ".png")).write_bytes(data)
            records.append({"name": name, "source": "prior", "sha256": hashlib.sha256(data).hexdigest()})
        (self.prior / "manifest.json").write_text(json.dumps({"cases": records}))
        vip.restore_pinned_reference(self.reviewed)
        self.hashes = dict(vip.REVIEWED_IMAGES)
        for name in set(self.hashes) - {vip.PINNED_CASE}:
            data = ("fixture:" + name).encode()
            (self.reviewed / (name + ".png")).write_bytes(data)
            self.hashes[name] = hashlib.sha256(data).hexdigest()

    def test_original_approval_is_immutable_and_preserves_unrelated_cases(self):
        approved = self.reviewed / (vip.PINNED_CASE + ".png")
        self.assertEqual(hashlib.sha256(approved.read_bytes()).hexdigest(),
                         vip.REVIEWED_IMAGES[vip.PINNED_CASE])
        with patch.object(vip, "REVIEWED_IMAGES", self.hashes):
            manifest = vip.compose_vip(self.prior, self.reviewed, self.target, self.cases)
        row = next(r for r in manifest["cases"] if r["name"] == vip.PINNED_CASE)
        self.assertEqual(row["sha256"], row["reviewedArtifactSha256"])
        self.assertEqual((self.target / approved.name).read_bytes(), approved.read_bytes())
        self.assertEqual((self.target / "home-desktop.png").read_bytes(),
                         (self.prior / "home-desktop.png").read_bytes())

    def test_regenerated_reference_drift_is_rejected(self):
        for name in (vip.PINNED_CASE, "passport-purchased-430"):
            with self.subTest(name=name):
                image = self.reviewed / (name + ".png")
                original = image.read_bytes()
                image.write_bytes(b"unapproved pixels")
                with patch.object(vip, "REVIEWED_IMAGES", self.hashes):
                    with self.assertRaisesRegex(ValueError, "VIP approval artifact hash mismatch"):
                        vip.compose_vip(self.prior, self.reviewed, self.target, self.cases)
                self.assertFalse(self.target.exists())
                image.write_bytes(original)

    def test_pinned_source_tampering_and_overwrite_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "Refusing to overwrite"):
            vip.restore_pinned_reference(self.reviewed)
        corrupt = Path(self.tmp.name) / "corrupt.png"
        corrupt.write_bytes(b"unapproved pixels")
        (self.reviewed / (vip.PINNED_CASE + ".png")).unlink()
        with patch.object(vip, "PINNED_REFERENCE", corrupt):
            with self.assertRaisesRegex(ValueError, "Pinned VIP approval artifact hash mismatch"):
                vip.restore_pinned_reference(self.reviewed)
        self.assertFalse((self.reviewed / (vip.PINNED_CASE + ".png")).exists())


if __name__=="__main__":
    unittest.main()
