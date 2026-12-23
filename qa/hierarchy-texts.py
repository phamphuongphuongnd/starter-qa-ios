"""Visible texts of a `maestro hierarchy` dump, one per line with its bounds: python3 -I hierarchy-texts.py dump.json"""
import json
import sys

raw = open(sys.argv[1], encoding='utf-8', errors='replace').read()
start = raw.find('{')
if start < 0:
    print('(no hierarchy)', raw[:400])
    sys.exit(0)
tree = json.loads(raw[start:])
seen = []


def walk(node):
    a = node.get('attributes') or {}
    for key in ('text', 'accessibilityText', 'hintText', 'resource-id'):
        v = (a.get(key) or '').strip()
        if v:
            line = f"{key}: {v} @ {a.get('bounds', '')}"
            if line not in seen:
                seen.append(line)
    for c in node.get('children') or []:
        walk(c)


walk(tree)
sys.stdout.buffer.write(('\n'.join(seen) if seen else '(no texts)').encode('utf-8') + b'\n')
