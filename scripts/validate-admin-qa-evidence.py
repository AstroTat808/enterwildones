#!/usr/bin/env python3
"""Fail-closed aggregation of the two exact-commit offline browser reports."""
import argparse
import json
import re
from pathlib import Path

from admin_qa_contract import SCHEMA_VERSION, ENGINES, VIEWPORT_HEIGHTS, menu_contract
WIDTHS = frozenset(VIEWPORT_HEIGHTS)


def annotation(message):
    # Evidence is generated solely from synthetic fixtures. Escape workflow commands.
    escaped = message[:800].replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    print('::error title=Admin interface QA::ADMIN_INTERFACE_QA: ' + escaped)


def verify(root, sha, matrix_result, expected_routes):
    failures = []
    route_sets = []
    if not re.fullmatch('[a-f0-9]{40}', sha):
        failures.append('Invalid exact checkout SHA.')
    if not isinstance(expected_routes, list) or not expected_routes or len(set(expected_routes)) != len(expected_routes) or not {'/admin','/admin/interface-health','/bar','/check-in'}.issubset(expected_routes):
        failures.append('Invalid source route inventory.')
    if matrix_result != 'success':
        failures.append('Browser matrix did not succeed: ' + matrix_result)
    for engine in ENGINES:
        report = root / ('admin-interface-qa-' + engine) / 'report.json'
        try:
            data = json.loads(report.read_text())
            if not isinstance(data, dict) or data.get('schemaVersion') != SCHEMA_VERSION or data.get('engine') != engine or data.get('sha') != sha:
                raise ValueError('Incorrect evidence schema, engine or SHA.')
            rows, issues = data['results'], data['failures']
            expected = data['expectedCases']
            if not isinstance(rows, list) or not isinstance(issues, list) or type(expected) is not int or expected <= 0:
                raise ValueError('Invalid or empty result inventory.')
            if expected != len(expected_routes)*len(WIDTHS) or data.get('cases') != expected or len(rows) != expected:
                failures.append(f'{engine}: incomplete coverage ({len(rows)}/{expected}).')
            for issue in issues:
                failures.append(engine + ' · ' + json.dumps(issue, ensure_ascii=False))
            seen = set()
            width_routes = {width:set() for width in WIDTHS}
            for row in rows:
                path, width = row['path'], row['width']
                if not isinstance(path,str) or (not re.fullmatch(r'/admin(?:/[a-z0-9-]+)?',path) and path not in ('/bar','/check-in')) or width not in WIDTHS or (path,width) in seen:
                    raise ValueError('Duplicate or invalid route/width.')
                seen.add((path,width))
                width_routes[width].add(path)
                if type(row.get('height')) is not int or row['height']!=VIEWPORT_HEIGHTS[width]:
                    failures.append(f'{engine} · {path} · {width}px: Missing or incorrect viewport height.')
                menu=row.get('menuChecks')
                required_menu=menu_contract(path,width)
                # Strict types: JSON 1 is not proof of a completed boolean check.
                if not isinstance(menu,dict) or set(menu)!=set(required_menu) or any(type(menu[k]) is not type(v) or menu[k]!=v for k,v in required_menu.items()):
                    failures.append(f'{engine} · {path} · {width}px: Missing or failed menu/rotation evidence.')
                if (type(row.get('overflow')) is not int or row['overflow'] > 2 or row['overflow'] < 0 or
                    row.get('cramped') != [] or row.get('short') != [] or row.get('errors') != [] or row.get('missingMenu') is not False or
                    type(row.get('controls')) is not int or row['controls'] < 0):
                    failures.append(f'{engine} · {path} · {width}px: Failed or incomplete case metrics.')
            reference = width_routes[320]
            if reference != set(expected_routes) or any(routes != reference for routes in width_routes.values()):
                failures.append(f'{engine}: route inventory differs across required viewports.')
            route_sets.append(reference)
        except (OSError, ValueError, KeyError, TypeError) as exc:
            failures.append(engine + ': missing or invalid report: ' + str(exc))
    if len(route_sets) != 2 or route_sets[0] != route_sets[1]:
        failures.append('Browser route inventories do not match.')
    if failures:
        for msg in failures[:80]: annotation(msg)
        return False
    print(f'PASS: both exact-SHA browser reports cover {len(route_sets[0])} routes × {len(WIDTHS)} portrait/landscape/tablet/desktop viewports.')
    return True


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--reports',type=Path,required=True)
    parser.add_argument('--sha',required=True)
    parser.add_argument('--matrix-result',required=True)
    parser.add_argument('--routes',type=Path,required=True)
    args = parser.parse_args()
    try:
        routes = json.loads(args.routes.read_text())
    except (OSError, ValueError) as exc:
        annotation('Missing or invalid source inventory: ' + str(exc))
        raise SystemExit(1)
    raise SystemExit(0 if verify(args.reports,args.sha,args.matrix_result,routes) else 1)
