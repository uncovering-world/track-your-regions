"""How OpenStreetMap spells the towns Natural Earth holds, where the two differ.

spellings.py <sources>   writes spellings.json beside this file, in some two minutes

Near the ground the map names its towns from OpenStreetMap, so a town named from afar in another
spelling would change its name on the way down: "New York City" to "New York". The file is checked
in and made again by hand, when a town is renamed. It holds a small part of OpenStreetMap's data,
© OpenStreetMap contributors, under the ODbL.
"""

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from names import TOWNS, rows

OVERPASS = "https://overpass-api.de/api/interpreter"
#: How many towns one question names, and the seconds between two questions.
AT_ONCE, PAUSE = 400, 10
#: The places the near map names as towns, the greatest last.
KINDS = ["village", "town", "city"]


def asked(ids):
    """The names of the places with these Wikidata items, by item."""
    each = "".join(f'node["place"]["wikidata"="{item}"];' for item in ids)
    query = f"[out:json][timeout:120][maxsize:134217728];({each});out tags;"
    request = urllib.request.Request(
        OVERPASS,
        data=urllib.parse.urlencode({"data": query}).encode(),
        headers={"User-Agent": "TrackYourRegions-ground/1.0"},
    )
    # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected -- the address is the constant above
    with urllib.request.urlopen(request, timeout=180) as answer:  # noqa: S310  # nosec B310 -- the address is the constant above
        found = json.load(answer)
    if "remark" in found:
        raise RuntimeError(found["remark"])
    # A province or a district may carry its town's item. The map names a town by the greatest of its places.
    towns = [e["tags"] for e in found["elements"] if e["tags"]["place"] in KINDS]
    return {tags["wikidata"]: tags for tags in sorted(towns, key=lambda tags: KINDS.index(tags["place"]))}


def is_latin(name):
    return all(ord(letter) < 0x250 or 0x1E00 <= ord(letter) < 0x2070 for letter in name)


def spelling(tags):
    """The English name of a town, or its own where the English one is of the river it stands on."""
    own, english = tags.get("name", ""), tags.get("name:en", "")
    return own if english.endswith(" River") and not own.endswith(" River") else english or own


def holds(name, ours):
    """Whether a name is several in one, ours among them: "Tàttari/Sassari", "Cottbus - Chóśebuz", "Pond Inlet (Mittimatalik)"."""
    parts = [part.strip() for part in re.split(r"[/()]| [-–] ", name)]
    return name != ours and ours in parts


def main():
    sources = Path(sys.argv[1])
    towns = {a["wikidataid"]: a["name_en"] or a["name"] for a, _ in rows(sources, TOWNS) if a["wikidataid"]}
    ids = sorted(towns, key=lambda item: int(item[1:]))
    held: dict[str, dict[str, str]] = {}
    for start in range(0, len(ids), AT_ONCE):
        held |= asked(ids[start : start + AT_ONCE])
        print(f"{min(start + AT_ONCE, len(ids))} of {len(ids)} asked, {len(held)} found", flush=True)
        time.sleep(PAUSE)
    differ = {}
    for item in ids:
        name = spelling(held.get(item, {}))
        # Two languages at once is how a road sign writes it. The atlas keeps the one it has.
        if name and name != towns[item] and is_latin(name) and not holds(name, towns[item]):
            differ[item] = name
    lines = ",\n".join(f"  {json.dumps(item)}: {json.dumps(name, ensure_ascii=False)}" for item, name in differ.items())
    (Path(__file__).parent / "spellings.json").write_text(f"{{\n{lines}\n}}\n", encoding="utf-8")
    print(f"{len(differ)} spelled differently")


if __name__ == "__main__":
    main()
