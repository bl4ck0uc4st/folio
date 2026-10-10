"""Converts ECMA-376 presetShapeDefinitions.xml (as shipped with Apache POI) into compact JSON for the app.
usage: python3 tools/presets.py presetShapeDefinitions.xml build/presets.json"""
import json, sys, xml.etree.ElementTree as ET
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
src, dst = sys.argv[1], sys.argv[2]
root = ET.parse(src).getroot()
out = {}
for shape in root:
    s = {}
    av = shape.find(A + 'avLst'); gd = shape.find(A + 'gdLst'); rect = shape.find(A + 'rect'); pl = shape.find(A + 'pathLst')
    if av is not None and len(av): s['av'] = [[g.get('name'), g.get('fmla')] for g in av]
    if gd is not None and len(gd): s['gd'] = [[g.get('name'), g.get('fmla')] for g in gd]
    if rect is not None: s['rect'] = [rect.get('l'), rect.get('t'), rect.get('r'), rect.get('b')]
    paths = []
    for p in (pl if pl is not None else []):
        q = {'cmds': []}
        for k in ('w', 'h'):
            if p.get(k): q[k] = int(p.get(k))
        if p.get('fill') and p.get('fill') != 'norm': q['fill'] = p.get('fill')
        if p.get('stroke') in ('0', 'false'): q['stroke'] = 0
        for c in p:
            tag = c.tag[len(A):]
            pts = [[pt.get('x'), pt.get('y')] for pt in c.findall(A + 'pt')]
            if tag == 'moveTo': q['cmds'].append(['M', *pts[0]])
            elif tag == 'lnTo': q['cmds'].append(['L', *pts[0]])
            elif tag == 'arcTo': q['cmds'].append(['A', c.get('wR'), c.get('hR'), c.get('stAng'), c.get('swAng')])
            elif tag == 'cubicBezTo': q['cmds'].append(['C', *[v for pt in pts for v in pt]])
            elif tag == 'quadBezTo': q['cmds'].append(['Q', *[v for pt in pts for v in pt]])
            elif tag == 'close': q['cmds'].append(['Z'])
        paths.append(q)
    s['paths'] = paths
    out[shape.tag] = s
pathlib_out = open(dst, 'w')
json.dump(out, pathlib_out, separators=(',', ':'))
pathlib_out.close()
print(len(out), 'shapes')
