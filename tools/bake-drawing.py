"""Pack the CAD model (whole.glb + whole.json from amber-cad/page/model) into one small file for the drawing on the site.

    python3 tools/bake-drawing.py ~/ai/amber-cad/page/model site/img/drawing.bin

Run it again when the model changes. Layout: uint32 length of the JSON head, the head, then int16 points and uint16 triangles.
Everything is in model millimetres, z along the disc's axis, centred.
"""
import json, struct, sys, zlib
from pathlib import Path
import numpy as np

src, out = Path(sys.argv[1]).expanduser(), Path(sys.argv[2])
b = (src / 'whole.glb').read_bytes(); n = struct.unpack('<I', b[12:16])[0]
g, buf = json.loads(b[20:20 + n]), b[28 + n:]
info = json.loads((src / 'whole.json').read_text())
KIND = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}

def acc(i):
    a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; w = {'SCALAR': 1, 'VEC3': 3}[a['type']]
    assert not v.get('byteStride') or v['byteStride'] == w * np.dtype(KIND[a['componentType']]).itemsize
    return np.frombuffer(buf, KIND[a['componentType']], a['count'] * w, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, w)

def local(o):
    if 'matrix' in o: return np.array(o['matrix'], float).reshape(4, 4).T
    m = np.eye(4); x, y, z, w = o.get('rotation', [0, 0, 0, 1])
    m[:3, :3] = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]]) @ np.diag(o.get('scale', [1, 1, 1]))
    m[:3, 3] = o.get('translation', [0, 0, 0]); return m

def meshes(i, m):
    o = g['nodes'][i]; m = m @ local(o)
    if 'mesh' in o:
        for p in g['meshes'][o['mesh']]['primitives']:
            yield (acc(p['attributes']['POSITION']) @ m[:3, :3].T + m[:3, 3]) * 1000, acc(p['indices']).reshape(-1, 3).astype(int)
    for c in o.get('children', []): yield from meshes(c, m)

root = next(o for o in g['nodes'] if o.get('name') == 'amber')
S = 1000      # points per millimetre
pts, tris, segs, parts = [], [], [], []
at = lambda a: np.round(np.asarray(a, float) * S).astype(int)
allz = []
for i in root['children']:
    name = g['nodes'][i]['name']; P, T, L, k = [], [], [], 0
    for v, t in meshes(i, np.eye(4)):
        P.append(v); T.append(t + k); k += len(v)
        if name == 'leds':        # no saved lines: draw each light as its box
            a, z = v.min(0), v.max(0); c = [np.where([j & 1, j & 2, j & 4], z, a) for j in range(8)]
            L += [(c[p], c[q]) for p in range(8) for q in range(p + 1, 8) if bin(p ^ q).count('1') == 1]
    P, T = np.concatenate(P), np.concatenate(T)
    L += [(l[j - 1], l[j]) for l in info[name]['lines'] for j in range(1, len(l))]
    allz += [P[:, 2].min(), P[:, 2].max()]
    parts.append([name, P, T, np.array(L, float).reshape(-1, 3)])
mid = (min(allz) + max(allz)) / 2
size = [float(max(p[1][:, 0].max() for p in parts) - min(p[1][:, 0].min() for p in parts)), float(max(allz) - min(allz))]
lead = parts[[p[0] for p in parts].index('mute_switch')][1]; lead = (lead.min(0) + lead.max(0))[:2] / 2
head, V, I = [], [], []
base = 0
for name, P, T, L in parts:
    box = np.array([P.min(0), P.max(0)])
    # faces only hide what is behind them, so points closer than .04 mm become one
    q, inv = np.unique(np.round((P - [0, 0, mid]) / .04).astype(int), axis=0, return_inverse=True)
    t = inv.reshape(-1)[T]; t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    c = box.mean(0)[:2]; out_ = [0, 0]
    if name.startswith('mic_') or name in ('mute_switch', 'spring_tab', 'switch_seal'):
        r = c if name.startswith('mic_') else lead; d = float(np.hypot(*r)) or 1; out_ = [float(v) * max(0, 30 - d) / d for v in r]
    if name in ('modem', 'esim'): out_ = [9, -16]
    lv = at(L - [0, 0, mid]) if len(L) else np.zeros((0, 3), int)
    fv = at(q * .04)
    assert len(fv) < 65536 and abs(fv).max(initial=0) < 32768 and abs(lv).max(initial=0) < 32768
    head.append(dict(n=name, step=info[name]['step'], out=[round(v, 2) for v in out_], f=[base, len(fv)], t=[sum(len(x) for x in I) * 3, len(t) * 3], l=[base + len(fv), len(lv)],
                     r=round(float(np.hypot(P[:, 0], P[:, 1]).max()), 2), z=[round(float(v - mid), 2) for v in box[:, 2]]))
    V += [fv, lv]; I.append(t); base += len(fv) + len(lv)
j = json.dumps(dict(scale=S, size=[round(v, 1) for v in size], points=base, parts=head), separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
v = np.concatenate(V).astype('<i2').tobytes(); v += b'\0' * (-len(v) % 4)
data = struct.pack('<I', len(j)) + j + v + np.concatenate(I).astype('<u2').tobytes()
out.write_bytes(data)
print(size, 'mm,', base, 'points,', sum(len(x) for x in I), 'triangles,', len(data) // 1024, 'KB,', len(zlib.compress(data, 9)) // 1024, 'KB gzipped')
