#!/usr/bin/env python3
"""Test the release gate against synthetic partial, stale and incorrect evidence."""
import importlib.util
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path

loader = importlib.util.spec_from_file_location('gate',Path(__file__).with_name('validate-admin-qa-evidence.py'))
gate = importlib.util.module_from_spec(loader)
loader.loader.exec_module(gate)
SHA='a'*40
ROUTES=['/admin','/admin/interface-health','/admin/users','/check-in','/bar']

class Evidence(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        for engine in gate.ENGINES:
            p=self.root/('admin-interface-qa-'+engine)
            p.mkdir()
            rows=[dict(path=route,width=width,height=gate.VIEWPORT_HEIGHTS[width],menuChecks=gate.menu_contract(route,width),overflow=0,controls=5,cramped=[],short=[],errors=[],missingMenu=False) for width in gate.WIDTHS for route in ROUTES]
            (p/'report.json').write_text(json.dumps(dict(schemaVersion=gate.SCHEMA_VERSION,engine=engine,sha=SHA,expectedCases=len(rows),cases=len(rows),results=rows,failures=[])))
    def tearDown(self):self.tmp.cleanup()
    def edit(self,engine,fn):
        p=self.root/('admin-interface-qa-'+engine)/'report.json'
        report=json.loads(p.read_text());fn(report);p.write_text(json.dumps(report))
    def verify(self,result='success'):
        with redirect_stdout(StringIO()): return gate.verify(self.root,SHA,result,ROUTES)
    def test_complete(self):self.assertTrue(self.verify())
    def test_skipped(self):self.assertFalse(self.verify('skipped'))
    def test_wrong_sha(self):
        self.edit('webkit',lambda d:d.update(sha='b'*40));self.assertFalse(self.verify())
    def test_missing_report(self):
        (self.root/'admin-interface-qa-webkit'/'report.json').unlink();self.assertFalse(self.verify())
    def test_missing_route_even_when_both_counts_agree(self):
        for engine in gate.ENGINES:
            def omit(d):
                d['results']=[r for r in d['results'] if r['path']!='/admin/users'];d['cases']=d['expectedCases']=len(d['results'])
            self.edit(engine,omit)
        self.assertFalse(self.verify())
    def test_case_error(self):
        self.edit('chromium',lambda d:d['results'][0].update(errors=['synthetic failure']));self.assertFalse(self.verify())
    def test_duplicate(self):
        self.edit('webkit',lambda d:d['results'].__setitem__(0,d['results'][1]));self.assertFalse(self.verify())
    def test_missing_landscape_even_when_both_counts_agree(self):
        for engine in gate.ENGINES:
            def omit(d):
                d['results']=[r for r in d['results'] if r['width']!=568];d['cases']=d['expectedCases']=len(d['results'])
            self.edit(engine,omit)
        self.assertFalse(self.verify())
    def test_wrong_landscape_height(self):
        self.edit('webkit',lambda d:next(r for r in d['results'] if r['width']==844).update(height=844));self.assertFalse(self.verify())
    def test_missing_menu_metrics(self):
        self.edit('chromium',lambda d:next(r for r in d['results'] if r['path']=='/admin').pop('menuChecks'));self.assertFalse(self.verify())
    def test_failed_rotation(self):
        self.edit('webkit',lambda d:next(r for r in d['results'] if r['path']=='/admin' and r['width']==568)['menuChecks'].update(orientationChange=False));self.assertFalse(self.verify())
    def test_skip_menu_on_admin(self):
        self.edit('chromium',lambda d:next(r for r in d['results'] if r['path']=='/admin').update(menuChecks=gate.menu_contract('/bar',320)));self.assertFalse(self.verify())
    def test_integer_not_boolean(self):
        self.edit('webkit',lambda d:next(r for r in d['results'] if r['path']=='/admin')['menuChecks'].update(modal=1));self.assertFalse(self.verify())
    def test_old_schema(self):
        self.edit('webkit',lambda d:d.update(schemaVersion=1));self.assertFalse(self.verify())
    def test_failure(self):
        self.edit('chromium',lambda d:d['failures'].append({'error':'synthetic crash'}));self.assertFalse(self.verify())

if __name__=='__main__':unittest.main()
