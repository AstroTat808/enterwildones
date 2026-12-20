import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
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

if __name__=="__main__":
    unittest.main()
