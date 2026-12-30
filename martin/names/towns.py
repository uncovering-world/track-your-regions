"""The towns a traveller knows and Natural Earth leaves out: Trier, Avignon, Assisi.

psql -At -F "$(printf '\\t')" < towns.sql | towns.py <sources>   writes towns.json beside this file

It reads the local copy of Wikidata (docs/tech/dumps.md), whose data is CC0, and is run by hand.
"""

import json
import math
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

from names import TOWNS, rows

#: A larger count is a municipality the size of a province, whose middle is no town: Chongqing.
MOST_PEOPLE = 3_000_000
LEAST_PEOPLE = 1000


def fold(name):
    """A name without its accents and its spaces, so that one town spelled in two ways is one."""
    return "".join(letter for letter in unicodedata.normalize("NFKD", name.lower()) if letter.isalnum())


def far(one, other):
    """How far two points are from each other, in kilometres."""
    across = ((one[0] - other[0] + 180) % 360 - 180) * math.cos(math.radians(one[1]))
    return math.hypot(across, one[1] - other[1]) * 111.2


def is_held(item, town, is_quarter, held):
    """Whether a held town is this one already, or so great and so near that this one is a suburb of it."""
    name, people, point = town
    for known, other, more, place in held:
        away = far(point, place)
        if (
            away < 5
            # Nur-Sultan is Astana, and one of the ids Natural Earth gives is of a town on another continent.
            or (away < 60 and (known == item or fold(other) == fold(name)))
            or (away < 20 and more >= 10 * people)
            or (away < 15 and is_quarter)
        ):
            return True
    return False


def main():
    squares: dict[tuple[int, int], list] = defaultdict(list)

    def hold(item, name, people, point):
        # A degree of longitude is short in the north, so a town is held in the squares two to the side.
        for east in range(-2, 3):
            for north in (-1, 0, 1):
                squares[math.floor(point[0]) + east, math.floor(point[1]) + north].append((item, name, people, point))

    for a, shape in rows(Path(sys.argv[1]), TOWNS):
        hold(a["wikidataid"], a["name_en"] or a["name"], a["pop_max"], tuple(shape.points[0]))
    lines = [line.rstrip("\n").split("\t") for line in sys.stdin if "\t" in line]
    towns = [
        (item, name, int(float(people)), (float(lng), float(lat)), quarter == "t")
        for item, name, people, lng, lat, quarter in lines
    ]
    if not towns:
        sys.exit("no towns came in: the query failed, and towns.json is left as it is")
    more = []
    # The greater first, so that of two side by side it is the one held.
    for item, name, people, point, is_quarter in sorted(towns, key=lambda town: (-town[2], town[0])):
        near = squares[math.floor(point[0]), math.floor(point[1])]
        if LEAST_PEOPLE <= people <= MOST_PEOPLE and not is_held(item, (name, people, point), is_quarter, near):
            more.append([item, name, people, round(point[0], 3), round(point[1], 3)])
            hold(item, name, people, point)
    text = ",\n".join(json.dumps(town, ensure_ascii=False) for town in more)
    (Path(__file__).parent / "towns.json").write_text(f"[\n{text}\n]\n", encoding="utf-8")


if __name__ == "__main__":
    main()
