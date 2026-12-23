import sys, zipfile, struct, re, subprocess, io

def rv(b, i):
    r = 0; s = 0
    while True:
        c = b[i]; i += 1
        r |= (c & 0x7f) << s; s += 7
        if not c & 0x80: return r, i

def fields(b):
    i = 0; out = []
    while i < len(b):
        k, i = rv(b, i); f, w = k >> 3, k & 7
        if w == 0: v, i = rv(b, i)
        elif w == 2:
            l, i = rv(b, i); v = b[i:i+l]; i += l
        elif w == 1: v = b[i:i+8]; i += 8
        elif w == 5: v = b[i:i+4]; i += 4
        else: raise ValueError(w)
        out.append((f, v))
    return out

def attr(a):
    name = ''; val = ''; prim = None
    for f, v in fields(a):
        if f == 2: name = v.decode()
        elif f == 3: val = v.decode()
        elif f == 6:
            for f2, v2 in fields(v):
                if f2 == 7:
                    for f3, v3 in fields(v2):
                        if f3 in (6, 7, 8): prim = v3
    return name, (val if val else prim)

def walk(node, res, depth=0):
    for f, v in fields(node):
        if f == 1:
            name = ''; attrs = {}; kids = []
            for f2, v2 in fields(v):
                if f2 == 3: name = v2.decode()
                elif f2 == 4:
                    n, val = attr(v2); attrs[n] = val
                elif f2 == 5: kids.append(v2)
            res.append((name, attrs))
            for k in kids: walk(k, res, depth+1)

def elf_align(data):
    # min/max p_align of PT_LOAD for 64-bit ELF
    if data[:4] != b'\x7fELF': return None
    is64 = data[4] == 2
    if is64:
        phoff = struct.unpack_from('<Q', data, 0x20)[0]; phentsize, phnum = struct.unpack_from('<HH', data, 0x36)
    else:
        phoff = struct.unpack_from('<I', data, 0x1c)[0]; phentsize, phnum = struct.unpack_from('<HH', data, 0x2a)
    al = []
    for n in range(phnum):
        o = phoff + n * phentsize
        t = struct.unpack_from('<I', data, o)[0]
        if t != 1: continue
        al.append(struct.unpack_from('<Q', data, o + 0x30)[0] if is64 else struct.unpack_from('<I', data, o + 0x1c)[0])
    return min(al) if al else None

p = sys.argv[1]
z = zipfile.ZipFile(p)
names = z.namelist()
print('entries', len(names))
bad = [n for n in names if re.search(r'\.(jks|keystore|env|pem|p12)$|google-services|secret', n, re.I)]
print('secret-like files:', bad or 'none')
abis = sorted({n.split('/')[2] for n in names if n.startswith('base/lib/')})
print('ABIs:', abis)
# 16 KB
small = []
for n in names:
    if n.startswith('base/lib/') and n.endswith('.so') and ('arm64-v8a' in n or 'x86_64' in n):
        a = elf_align(z.read(n))
        if a is not None and a < 16384: small.append((n.split('/')[-2] + '/' + n.split('/')[-1], a))
print('64-bit .so with align < 16KB:', small or 'none')
res = []
walk(z.read('base/manifest/AndroidManifest.xml'), res)
for name, a in res:
    if name == 'manifest': print('package', a.get('package'), 'versionCode', a.get('versionCode'), 'versionName', a.get('versionName'))
    if name == 'uses-sdk': print('uses-sdk', a)
perms = sorted(a.get('name') for n, a in res if n in ('uses-permission', 'uses-permission-sdk-23'))
print('permissions:', perms)
print('debuggable:', [a.get('debuggable') for n, a in res if n == 'application'])
# cert
r = subprocess.run(['keytool', '-printcert', '-jarfile', p], capture_output=True, text=True)
print('\n'.join(l for l in r.stdout.splitlines() if re.search(r'Owner|SHA256|Valid from', l)) or r.stderr[:300])
