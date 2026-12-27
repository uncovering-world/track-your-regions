"""Cut the interface's typefaces into the files the page serves (public/fonts/, src/fonts.css).

    python3 -m venv <env> && <env>/bin/pip install fonttools==4.69.1 brotli==1.2.1
    <env>/bin/python scripts/cut-fonts.py <folder with the TTF files named in FACES>

The TTF files are the ones in https://github.com/google/fonts, under ofl/alegreyasans and
ofl/charissil. Each is cut to one file per script subset, without the hints no current screen
reads and without the layout features the interface never asks for.

Run by hand on files fetched from that repository, and never by a build. No gate reads it: the
Python ones cover cv-python/ and db/.
"""

import sys
from collections.abc import Iterable
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

OUT = Path(__file__).parent.parent / 'public' / 'fonts'

# What a screen in English and a Western European name draw. Every page loads it, so the signs they
# seldom use wait in latin-ext. U+200B stays: MUI puts one in every empty label.
LATIN = ('U+0000-007E,U+00A0,U+00A9,U+00AB,U+00B0,U+00B2,U+00B7,U+00BB,U+00BF-00FF,U+0131,'
         'U+0152-0153,U+200B-200D,U+2013-2014,U+2018-201E,U+2022,U+2026,U+20AC,U+2191,U+2193,U+2212')
LATIN_EXT = ('U+007F-009F,U+00A1-00A8,U+00AA,U+00AC-00AF,U+00B1,U+00B3-00B6,U+00B8-00BA,U+00BC-00BE,'
             'U+0100-0130,U+0132-0151,U+0154-024F,U+0259,U+02BB-02CC,U+02CE-02D7,U+02DA,U+02DC-02FF,'
             'U+0304,U+0308,U+0329,U+1E00-1E9F,U+1EF2-1EFF,U+2000-200A,U+200E-2012,U+2015-2017,U+201F-2021,'
             'U+2023-2025,U+2027-206F,U+20A0-20AB,U+20AD-20C4,U+2113,U+2122,U+2215,U+FEFF,U+FFFD')
PHONETIC = 'U+0250-0258,U+025A-02BA,U+1D00-1DBF,U+2C60-2C7F,U+A720-A7FF'
SUBSETS = {
    'latin': LATIN,
    'latin-ext': LATIN_EXT,
    'phonetic': PHONETIC,
    'vietnamese': ('U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,'
                   'U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB'),
    # The few letters past `latin` in the names of the seas and the mountains, the ā of Tihāmah, which
    # every map draws: 2 kB in place of latin-ext's and vietnamese's 33. A face cut to it leaves them
    # out of its other files, since a browser asked for a letter may fetch every file that claims it.
    'names': 'U+0100-0101,U+0112-0113,U+012A-012B,U+014C-014D,U+016A-016B,U+0218-021B,U+1EA2-1EA3',
    'cyrillic': 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
    'cyrillic-ext': 'U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F',
}

UPRIGHT = tuple(script for script in SUBSETS if script != 'names')

# The TTF, the name of its cut, whether the font's own names stay in it, and the scripts it is cut to.
# Charis's licence keeps that name for files nobody has cut, so its cut carries none and is served as
# Atlas Serif. Its italic letters the water on the map, whose names come in Latin letters.
FACES = [
    ('AlegreyaSans-Medium.ttf', 'alegreya-sans-v28-500', True, UPRIGHT),
    ('AlegreyaSans-Bold.ttf', 'alegreya-sans-v28-700', True, UPRIGHT),
    ('CharisSIL-Regular.ttf', 'atlas-serif-v2-400', False, UPRIGHT),
    ('CharisSIL-Italic.ttf', 'atlas-serif-v3-400-italic', False, ('latin', 'latin-ext', 'vietnamese', 'names')),
]


def lining_figures(font: TTFont) -> None:
    """Draw figures as tall as capitals by default: Alegreya's own hang below the line like letters."""
    for table in font['cmap'].tables:
        for code, glyph in table.cmap.items():
            if chr(code) in '0123456789' and f'{glyph}.lf' in font.getGlyphSet():
                table.cmap[code] = f'{glyph}.lf'


def cut(source: Path, name: str, names_stay: bool, scripts: Iterable[str]) -> None:
    """Write one file for each script subset of a face."""
    apart = set(subset.parse_unicodes(SUBSETS['names'])) if 'names' in scripts else set()
    for script in scripts:
        codes = set(subset.parse_unicodes(SUBSETS[script]))
        options = subset.Options()
        options.flavor = 'woff2'
        options.hinting = False
        options.layout_features = ['kern', 'liga', 'tnum', 'mark', 'mkmk', 'ccmp', 'locl']
        if not names_stay:
            options.name_IDs = []
        font = TTFont(source)
        lining_figures(font)
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=codes if script == 'names' else codes - apart)
        subsetter.subset(font)
        subset.save_font(font, OUT / f'{name}-{script}.woff2', options)


if __name__ == '__main__':
    for file, name, names_stay, scripts in FACES:
        cut(Path(sys.argv[1]) / file, name, names_stay, scripts)
