"""
Renders the app icon, splash, header mark and screentone PNGs from the mockup's own drawing functions.

    python -X utf8 assets/build/brand.py      (needs Pillow + Chrome; no network)

Android adaptive icon: the launcher shows a 72 dp window of the 108 dp canvas and may cut it to a circle; only the
66 dp circle is always visible. The drawing (face + pencil) is scaled so its smallest enclosing circle IS that 66 dp
circle: the pencil is never cut. The gradient + dots are the background layer, mapped to the 72 dp window.
"""
import math
import os
import re
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
OUT = os.path.join(ROOT, 'assets/images')
CHROME = os.environ.get('CHROME', 'C:/Program Files/Google/Chrome/Application/chrome.exe')
BUNDLE = open(os.path.join(ROOT, 'design/chibisketch-v1/components/bundle.js'), encoding='utf8').read()
TMP = tempfile.mkdtemp()


def shot(body, w, h, name, scale=1):
    """PNG (transparent ground) of an HTML body; `body` may call the mockup's functions in <script>."""
    page = os.path.join(TMP, name + '.html')
    png = os.path.join(TMP, name + '.png')
    open(page, 'w', encoding='utf8').write(f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:transparent}}</style><script>{BUNDLE}</script><body>{body}')
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', f'--user-data-dir={TMP}/chrome', '--default-background-color=00000000',
                    f'--force-device-scale-factor={scale}', f'--window-size={w},{h}', f'--screenshot={png}', 'file:///' + page.replace('\\', '/')], capture_output=True, check=True)
    return Image.open(png).convert('RGBA').crop((0, 0, round(w * scale), round(h * scale)))


def icon_layer(mode, size=1024, transform=''):
    """mode: full · art (drawing only) · ground (gradient + dots) · mono (drawing in black, every fill white)."""
    js = """
      var s = ChibiSketch.appIcon({ r: 0 });
      var defs = s.match(/<defs>.*?<\\/defs>/)[0], ground = s.slice(s.indexOf('</defs>') + 7, s.indexOf('<g stroke="#1E1B3A"')), art = s.slice(s.indexOf('<g stroke="#1E1B3A"')).replace('</svg>', '');
      if (MODE === 'mono') art = art.replace(/fill="#(?!1E1B3A)[0-9A-Fa-f]{3,6}"/g, 'fill="#fff"').replace(/#1E1B3A/g, '#000').replace(/<path[^>]*stroke-opacity[^>]*>/, '');
      var inner = defs + (MODE === 'full' || MODE === 'ground' ? ground : '') + (MODE === 'ground' ? '' : '<g transform="TRANSFORM">' + art + '</g>');
      document.body.insertAdjacentHTML('beforeend', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="SIZE" height="SIZE" style="display:block">' + inner + '</svg>');
    """
    js = re.sub(r'\bMODE\b', f"'{mode}'", js).replace('TRANSFORM', transform).replace('SIZE', str(size))
    return shot(f'<script>{js}</script>', size, size, f'{mode}{size}')


def enclosing_circle(img):
    """Smallest circle around the opaque pixels (Ritter's method, then shrunk by iteration)."""
    a = img.getchannel('A').resize((256, 256))
    k = img.width / 256
    pts = [(x, y) for y in range(256) for x in range(256) if a.getpixel((x, y)) > 8]
    edge = [p for p in pts if any((p[0] + dx, p[1] + dy) not in set_pts for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))] if (set_pts := set(pts)) else pts
    cx, cy = sum(p[0] for p in edge) / len(edge), sum(p[1] for p in edge) / len(edge)
    step = 0.5
    for _ in range(4000):
        far = max(edge, key=lambda p: (p[0] - cx) ** 2 + (p[1] - cy) ** 2)
        cx, cy = cx + (far[0] - cx) * step * 0.02, cy + (far[1] - cy) * step * 0.02
        step *= 0.999
    r = max(math.dist(p, (cx, cy)) for p in edge) + 1
    return cx * k, cy * k, r * k


def save(img, name, mode='RGBA'):
    img = img.convert(mode)
    img.save(os.path.join(OUT, name), optimize=True)
    print(name, img.size, mode, os.path.getsize(os.path.join(OUT, name)), 'bytes')


def main():
    full = icon_layer('full')
    save(full, 'icon.png', 'RGB')
    save(icon_layer('full', 512), 'play-icon-512.png', 'RGB')

    cx, cy, r = enclosing_circle(icon_layer('art'))
    safe = 1024 * 33 / 108  # radius of the 66 dp circle
    k = safe / r
    t = f'translate(512 512) scale({k:.4f}) translate({-cx:.1f} {-cy:.1f})'
    fg = icon_layer('art', 1024, t)
    save(fg, 'adaptive-icon.png')
    mono = icon_layer('mono', 1024, t)
    # ink -> opaque white, every fill -> clear
    ink = ImageChops.multiply(mono.getchannel('A'), ImageChops.invert(mono.convert('L')))
    white = Image.new('RGBA', mono.size, (255, 255, 255, 0))
    white.putalpha(ink)
    save(white, 'adaptive-icon-monochrome.png')
    # ground: the icon's square sits in the 72 dp window, the gradient runs on outside it
    ground = shot("""<script>
      var s = ChibiSketch.appIcon({ r: 0 }), k = 72 / 108, o = 1024 * (1 - k) / 2;
      var defs = s.match(/<defs>.*?<\\/defs>/)[0].replace('x1="0" y1="0" x2="1" y2="1"', 'gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1024" y2="1024"');
      var g = s.slice(s.indexOf('</defs>') + 7, s.indexOf('<g stroke="#1E1B3A"')).replace('<rect width="1024" height="1024" rx="0"', '<rect x="-512" y="-512" width="2048" height="2048"');
      document.body.insertAdjacentHTML('beforeend', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" style="display:block">' + defs + '<g transform="translate(' + o + ' ' + o + ') scale(' + k + ')">' + g + '</g></svg>');
    </script>""", 1024, 1024, 'ground')
    save(ground, 'adaptive-icon-background.png', 'RGB')

    # splash: rounded icon (Android 12+ shows only a centred icon) and icon + wordmark (iOS, mockup layout: 120 / 22 / 200 x 38)
    icon = "ChibiSketch.appIcon({ r: 224 })"
    save(shot(f'<div id=i style="width:120px;height:120px"></div><script>i.innerHTML={icon}</script>', 120, 120, 'spl', 4), 'splash-icon.png')
    for theme, ink, pink in (('light', '#1E1B3A', '#E52F82'), ('dark', '#F2EEFF', '#FF4F9A')):
        body = f'<div style="width:200px;height:180px;position:relative"><div id=i style="position:absolute;left:40px;top:0;width:120px;height:120px"></div><div id=w style="position:absolute;left:0;top:142px;width:200px;height:38px"></div></div><script>i.innerHTML={icon};w.innerHTML=ChibiSketch.wordmark({{ink:"{ink}",pink:"{pink}"}})</script>'
        save(shot(body, 200, 180, 'splw' + theme, 4), f'splash-logo-{theme}.png')

    # header mark (32 dp, radius 9) and the screentone corner (74 dp) at 1x / 2x / 3x
    for s in (1, 2, 3):
        suffix = '' if s == 1 else f'@{s}x'
        save(shot(f'<div id=i style="width:32px;height:32px;border-radius:9px;overflow:hidden"></div><script>i.innerHTML=ChibiSketch.appIcon({{r:0}})</script>', 32, 32, f'mark{s}', s), f'app-mark{suffix}.png')
        tone = 'background-image:radial-gradient(rgba(30,27,58,.13) 1.6px,transparent 1.8px);background-size:8px 8px;-webkit-mask-image:linear-gradient(225deg,#000 0%,transparent 70%)'
        for w in (74, 110, 160):
            save(shot(f'<div style="width:{w}px;height:{w}px;{tone}"></div>', w, w, f'tone{w}{s}', s), f'screentone-{w}{suffix}.png')

    # check sheet: the launcher masks over the two layers (not shipped)
    sheet = Image.new('RGB', (1560, 400), '#E9E4EE')
    layers = Image.alpha_composite(ground.convert('RGBA'), fg)
    win = round(1024 * 72 / 108)
    o = (1024 - win) // 2
    crop = layers.crop((o, o, o + win, o + win)).resize((320, 320))
    for i, shape in enumerate(('circle', 'squircle', 'square')):
        mask = Image.new('L', (1280, 1280), 0)
        from PIL import ImageDraw
        d = ImageDraw.Draw(mask)
        d.ellipse((0, 0, 1279, 1279), fill=255) if shape == 'circle' else d.rounded_rectangle((0, 0, 1279, 1279), 420 if shape == 'squircle' else 60, fill=255)
        sheet.paste(crop, (30 + i * 350, 40), mask.resize((320, 320)))
    themed = Image.new('RGB', (320, 320), '#2B2652')
    m = white.crop((o, o, o + win, o + win)).resize((320, 320))
    themed.paste('#D9D2FF', (0, 0), m.getchannel('A'))
    sheet.paste(themed, (30 + 3 * 350, 40))
    small = crop.resize((48, 48), Image.LANCZOS)
    sheet.paste(small, (1440, 60))
    sheet.paste(full.convert('RGB').resize((48, 48), Image.LANCZOS), (1440, 140))
    sheet.save(sys.argv[1] if len(sys.argv) > 1 else os.path.join(TMP, 'check.png'))


main()
