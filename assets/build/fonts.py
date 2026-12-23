"""
Builds assets/fonts/*.ttf from the mockup's woff2 files (design/chibisketch-v1/fonts, SIL OFL 1.1).

    python -X utf8 assets/build/fonts.py        (needs fontTools + brotli; no network)

Only the container and the name table change: woff2 -> TTF, and file name = PostScript name = the family React Native
asks for (Android ignores fontWeight of a custom family). No glyph is added or redrawn. The files hold ASCII, Latin-1 and
punctuation; any other character (Vietnamese, Japanese, arrows…) is drawn by the phone's own font.
"""
import json
import os

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '../..'))
SRC = os.path.join(ROOT, 'design/chibisketch-v1/fonts')
OUT = os.path.join(ROOT, 'assets/fonts')

#        source file              PostScript name            family               style
FONTS = [
    ('MPLUSRounded1c-700.woff2', 'MPLUSRounded1c-Bold', 'M PLUS Rounded 1c', 'Bold'),
    ('MPLUSRounded1c-800.woff2', 'MPLUSRounded1c-ExtraBold', 'M PLUS Rounded 1c', 'ExtraBold'),
    ('NunitoSans-400.woff2', 'NunitoSans-Regular', 'Nunito Sans', 'Regular'),
    ('NunitoSans-600.woff2', 'NunitoSans-SemiBold', 'Nunito Sans', 'SemiBold'),
    ('NunitoSans-700.woff2', 'NunitoSans-Bold', 'Nunito Sans', 'Bold'),
    ('NunitoSans-800.woff2', 'NunitoSans-ExtraBold', 'Nunito Sans', 'ExtraBold'),
]


def build(src, ps, family, style):
    font = TTFont(os.path.join(SRC, src))
    font.flavor = None
    n = font['name']
    if any('reserved font name' in r.toUnicode().lower() for r in n.names):
        raise SystemExit(f'{src}: the name table declares a Reserved Font Name - renaming / converting needs a decision')
    version = n.getDebugName(5)
    n.names = [r for r in n.names if r.nameID == 0]
    for nid, val in (
        (1, family if style == 'Regular' else f'{family} {style}'),
        (2, 'Regular'),
        (3, f'ChibiSketch;{ps}'),
        (4, f'{family} {style}'),
        (5, version),
        (6, ps),
        (13, 'This Font Software is licensed under the SIL Open Font License, Version 1.1.'),
        (14, 'https://openfontlicense.org'),
        (16, family),
        (17, style),
    ):
        n.setName(val, nid, 3, 1, 0x409)
    out = os.path.join(OUT, f'{ps}.ttf')
    font.save(out)
    cm = TTFont(out).getBestCmap()
    need = [chr(c) for c in list(range(32, 127)) + list(range(0xC0, 0x100))] + list('×~·—–…‘’“”•‹›')
    missing = [c for c in need if ord(c) not in cm]
    print(f'{ps}.ttf  {os.path.getsize(out)} bytes  {len(cm)} characters  missing: {missing}')


def badge_digits():
    """Level numerals as outlines (mockup: text x=50 y=62, 36 px, centred) for assets/build/art.mjs."""
    font = TTFont(os.path.join(OUT, 'MPLUSRounded1c-ExtraBold.ttf'))
    glyphs, cmap, k, out = font.getGlyphSet(), font.getBestCmap(), 36 / 1000, {}
    for d in '12345':
        name = cmap[ord(d)]
        pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:.2f}'.rstrip('0').rstrip('.'))
        glyphs[name].draw(TransformPen(pen, (k, 0, 0, -k, 50 - glyphs[name].width * k / 2, 62)))
        out[d] = pen.getCommands()
    with open(os.path.join(os.path.dirname(__file__), 'digits.json'), 'w') as f:
        json.dump(out, f, indent=1)


if __name__ == '__main__':
    for f in FONTS:
        build(*f)
    badge_digits()
