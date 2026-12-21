import copy
import unittest
from platform_regression_evidence import make_evidence, validate_aggregate, matrix, checksum
from production_visual_qa import SUITES, viewport_groups

SHA="a"*40

def fixture(suite, browser, group):
    rows = []
    for case in SUITES[suite]:
        for viewport,width,_,_ in viewport_groups(browser,group):
            rows.append({"suite":suite,"browser":browser,"viewport":viewport,"width":width,
                         "case":case.name,"path":case.path,"status":200,"failed":False,"mobileMenuOk":True,
                         **{field:[] for field in ("pageErrors","consoleErrors","requestFailures","assetFailures","stateFailures")}})
    rows.append({"suite":suite,"browser":browser,"case":SUITES[suite][0].name,
                 "reducedMotion":True,"media":True,"activeAnimatedCandidates":0,"status":200,"failed":False})
    return rows

class RegressionEvidenceTest(unittest.TestCase):
    def setUp(self):
        self.shards=[make_evidence(SHA,*group,fixture(*group)) for group in sorted(matrix())]

    def test_complete(self):
        self.assertEqual(validate_aggregate(SHA,self.shards)["matrixShards"],17)

    def test_wrong_sha_missing_duplicate_and_changed_digest(self):
        for variant in (self.shards[:-1],self.shards+[self.shards[-1]],
                        [{**self.shards[0],"sha":"b"*40}]+self.shards[1:],
                        [{**self.shards[0],"caseCount":999}]+self.shards[1:]):
            with self.assertRaises(ValueError): validate_aggregate(SHA,variant)

    def test_regressed_or_incomplete_case_even_with_recomputed_digest(self):
        for mode in ("failure","missing","duplicate","unknown","motion"):
            rows=copy.deepcopy(self.shards)
            record=rows[0]
            if mode=="failure": record["records"][0]["failed"]=True
            elif mode=="missing": record["records"].pop(0)
            elif mode=="duplicate": record["records"].append(record["records"][0])
            elif mode=="unknown": record["records"][0].pop("stateFailures")
            else: record["records"][-1]["media"]=False
            record["caseCount"]=len(record["records"])
            record["digest"]=checksum({k:v for k,v in record.items() if k!="digest"})
            with self.assertRaises(ValueError): validate_aggregate(SHA,rows)

if __name__=="__main__": unittest.main()
