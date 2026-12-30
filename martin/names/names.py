"""The names of the water, of the shapes of the land and of the towns, and the water's edges, as vector tiles (ADR-0315).

names.py lands <sources> <lands.json>                 what is named, with its outline
names.py tiles <sources> <spots.json> <names.mbtiles> the tiles, once spots.mts has placed the names
names.py same <names.mbtiles> <names.mbtiles>         whether two files hold the same names

A name is held whole in the tile of its middle, whether or not it crosses the edge. The
tiles of a zoom hold the names that may have room at it. Which of them do hangs on where the globe is
turned to, so each carries what the map needs to tell: see `stands`.

The coasts, the edges of the lakes and the rivers are lines, from zoom 5 on: a line is as sharp on
every screen at every step, where the relief's picture is drawn larger than it was made.
"""

import gzip
import json
import math
import sqlite3
import struct
import sys
from bisect import bisect_right
from collections import Counter, defaultdict
from pathlib import Path

import shapefile

HALF_THE_WORLD = 20037508.342789244
METRES_PER_PIXEL = 2 * HALF_THE_WORLD / 512
NEAREST = 7
TOWNS = "ne_10m_populated_places"
#: How far before its own zoom a town comes in: the map reads a filter at whole zooms only.
EARLY = 0.5
EXTENT = 4096
#: The picture holds the water's edges itself up to here (`LINES_FROM` in `ground/draw.py`), and a tile
#: of the zoom before is what the map asks for as the lines come in.
LINES_FROM = 5
#: How far past its edge a tile holds a line, so the line's end is not seen, and the size in pixels of
#: the least island or lake that is drawn.
PAST, LEAST = 64, 2
#: A line's points stand on a grid of this many of a tile's units, a quarter of a pixel.
GRID = 2

# How wide a slanted small letter is beside its size, on average and in a name of wide ones; the least gap.
LETTER, WIDEST, LEAST_GAP = 0.6, 0.72, 0.06
SMALLEST = 10.5
LARGEST = {"water": 17, "relief": 14}
WIDEST_GAP = {"water": 0.25, "relief": 0.35}

RELIEF = {"Range/mtn", "Desert", "Plateau", "Plain", "Basin", "Peninsula", "Pen/cape", "Valley", "Geoarea"}
LAKES = {"Lake", "Alkaline Lake", "Reservoir"}

# Oceans are too wide for one name: an atlas writes it over each part. Longitude, latitude, size at zoom 0.
OCEANS = [
    ("North Atlantic Ocean", -38, 36, 16),
    ("South Atlantic Ocean", -14, -22, 16),
    ("Pacific Ocean", -140, 12, 17),
    ("Pacific Ocean", 165, 22, 17),
    ("Pacific Ocean", -115, -30, 17),
    ("Indian Ocean", 78, -22, 17),
    ("Arctic Ocean", 0, 82, 13),
    ("Southern Ocean", 60, -60, 13),
]


def cos(degrees):
    return math.cos(math.radians(degrees))


def sin(degrees):
    return math.sin(math.radians(degrees))


def mercator(point):
    lng, lat = point[0], max(-85, min(85, point[1]))
    return lng * HALF_THE_WORLD / 180, math.asinh(math.tan(math.radians(lat))) * HALF_THE_WORLD / math.pi


def on_the_ground(point):
    return point[0] / HALF_THE_WORLD * 180, math.degrees(math.atan(math.sinh(point[1] / HALF_THE_WORLD * math.pi)))


def rows(sources, file):
    """Natural Earth's shapes of one file, each with its fields under lower-case names."""
    reader = shapefile.Reader(str(sources / file), encoding="utf-8", encodingErrors="replace")
    for entry in reader.iterShapeRecords():
        if entry.shape.points:
            yield {key.lower(): value for key, value in entry.record.as_dict().items()}, entry.shape


def parts(shape):
    starts = [*shape.parts, len(shape.points)]
    return [[mercator(p) for p in shape.points[i:j]] for i, j in zip(starts, starts[1:], strict=False)]


def area(ring):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:], strict=False)) / 2


def largest_land(shape):
    """The largest polygon with its holes; None for a shape that has no outer ring."""
    rings = parts(shape)
    outer = min((r for r in rings if area(r) < 0), key=area, default=None)
    if outer is None:
        return None
    west, east = min(p[0] for p in outer), max(p[0] for p in outer)
    south, north = min(p[1] for p in outer), max(p[1] for p in outer)
    holes = [r for r in rings if area(r) > 0 and west < r[0][0] < east and south < r[0][1] < north]
    return [outer, *holes]


def lands(sources):
    """What is named by its outline: the shapes of the land, the seas and the lakes."""
    files = [
        ("ne_10m_geography_regions_polys", 5, lambda a: "relief" if a["featurecla"] in RELIEF else None),
        (
            "ne_10m_geography_marine_polys",
            7,
            lambda a: None if a["featurecla"] in ("river", "reef", "ocean") else "water",
        ),
        ("ne_10m_lakes", 4, lambda a: "water"),
    ]
    for file, last_rank, kind_of in files:
        for a, shape in rows(sources, file):
            # The English name of a lake is short of its "Lake".
            name = a["name"] if a["featurecla"] in LAKES else a["name_en"] or a["name"]
            kind, land = kind_of(a), None
            if name and kind and a["scalerank"] <= last_rank:
                land = largest_land(shape)
            if land:
                yield {
                    "name": name.split("/")[0],
                    "kind": kind,
                    "rank": a["scalerank"],
                    "land": json.dumps({"type": "Polygon", "coordinates": land}),
                }


def once(names):
    """One name for each thing: where Natural Earth cuts it into pieces, the piece with the most room."""
    kept: list[dict] = []
    for new in names:
        # The ice of Antarctica is full of names no traveller knows.
        if not new["spot"] or new["spot"]["point"][1] < -62:
            continue
        for i, old in enumerate(kept):
            same = old["name"] == new["name"] and old["kind"] == new["kind"]
            if same and math.dist(old["spot"]["point"], new["spot"]["point"]) < 25:
                if new["spot"]["size"] > old["spot"]["size"]:
                    kept[i] = new
                break
        else:
            kept.append(new)
    return kept


class Course:
    """A line that is walked by the distance along it, and runs straight on past both ends."""

    def __init__(self, points):
        self.points = points
        self.along = [0.0]
        for a, b in zip(points, points[1:], strict=False):
            self.along.append(self.along[-1] + math.dist(a, b))
        self.length = self.along[-1]

    def at(self, distance):
        i = max(0, min(len(self.points) - 2, bisect_right(self.along, distance) - 1))
        (ax, ay), (bx, by) = self.points[i], self.points[i + 1]
        share = (distance - self.along[i]) / (self.along[i + 1] - self.along[i] or 1)
        return ax + (bx - ax) * share, ay + (by - ay) * share

    def stretch(self, start, length, points):
        return [self.at(start + length * i / (points - 1)) for i in range(points)]


def short(number, parts):
    """A number to the nearest of so many parts of one, whose bytes are then mostly zeros and pack away."""
    return round(number * parts) / parts


def faces(lng, lat):
    """Which way a place on the globe faces, which the map tells from how near the rim it is."""
    return {
        "x": short(cos(lat) * cos(lng), 128),
        "y": short(cos(lat) * sin(lng), 128),
        "z": short(sin(lat), 128),
    }


def stands(at, enters, size):
    """
    What the map tells a name's turn from: which way it faces, and when. `enters` is the zoom its
    letters are first read at and `size` their size at zoom 0, both as if it stood on the equator: a globe
    is drawn to the scale of its middle, so the map corrects both for the latitude it is turned to.
    """
    lng, lat = at
    return {
        **faces(lng, lat),
        "enters": short(enters - math.log2(cos(lat)), 64),
        "size": short(size * cos(lat), 4096),
    }


class Tiles:
    def __init__(self):
        self.held = defaultdict(list)
        self.lines = defaultdict(list)
        self.towns = defaultdict(list)

    def put(self, zoom, line, properties):
        across = 2**zoom
        wide = 2 * HALF_THE_WORLD / across
        x, y = line[len(line) // 2]
        column = int((x + HALF_THE_WORLD) // wide)
        row = max(0, min(across - 1, int((HALF_THE_WORLD - y) // wide)))
        west, north = column * wide - HALF_THE_WORLD, HALF_THE_WORLD - row * wide
        inside = [(round((px - west) / wide * EXTENT), round((north - py) / wide * EXTENT)) for px, py in line]
        self.held[zoom, column % across, row].append((properties, inside))

    def draw(self, zoom, line, properties):
        """A line, cut into the tiles it runs through. Its points are Web Mercator's metres."""
        across = 2**zoom
        fine = across * EXTENT / (2 * HALF_THE_WORLD) / GRID
        rough = [
            (round((x + HALF_THE_WORLD) * fine) * GRID, round((HALF_THE_WORLD - y) * fine) * GRID) for x, y in line
        ]
        points = straightened(rough)
        runs: defaultdict[tuple[int, int], list[list[int]]] = defaultdict(list)
        for i, (a, b) in enumerate(zip(points, points[1:], strict=False)):
            for column in range((min(a[0], b[0]) - PAST) // EXTENT, (max(a[0], b[0]) + PAST) // EXTENT + 1):
                for row in range((min(a[1], b[1]) - PAST) // EXTENT, (max(a[1], b[1]) + PAST) // EXTENT + 1):
                    pieces = runs[column, row]
                    if pieces and pieces[-1][1] == i:
                        pieces[-1][1] = i + 1
                    else:
                        pieces.append([i, i + 1])
        for (column, row), pieces in runs.items():
            if 0 <= column < across and 0 <= row < across:
                for start, end in pieces:
                    inside = [(x - column * EXTENT, y - row * EXTENT) for x, y in points[start : end + 1]]
                    self.lines[zoom, column, row].append((properties, inside))

    def stand(self, zoom, point, properties):
        """A town, a point in the tile it stands in."""
        across = 2**zoom
        x, y = ((point[0] + HALF_THE_WORLD) / 2, (HALF_THE_WORLD - point[1]) / 2)
        x, y = (round(at / HALF_THE_WORLD * across * EXTENT) for at in (x, y))
        self.towns[zoom, x // EXTENT % across, y // EXTENT].append((properties, [(x % EXTENT, y % EXTENT)]))

    def write(self, path):
        path.unlink(missing_ok=True)
        fields = {"name": "String", "kind": "String"}
        fields["sea"] = "String"
        fields |= dict.fromkeys(("order", "spacing", "x", "y", "z", "enters", "size", "lng", "lat", "rare"), "Number")
        metadata = {
            "name": "ground-names",
            "format": "pbf",
            "minzoom": "0",
            "maxzoom": str(NEAREST),
            "bounds": "-180,-85,180,85",
            "json": json.dumps(
                {
                    "vector_layers": [
                        {
                            "id": "names",
                            "fields": {
                                key: kind for key, kind in fields.items() if key not in ("sea", "lng", "lat", "rare")
                            },
                        },
                        {"id": "lines", "minzoom": LINES_FROM, "fields": {"kind": "String", "rank": "Number"}},
                        {
                            "id": "towns",
                            "fields": {
                                key: fields[key]
                                for key in ("name", "enters", "order", "x", "y", "z", "sea", "lng", "lat", "rare")
                            },
                        },
                    ]
                }
            ),
        }
        with sqlite3.connect(path) as db:
            db.execute("create table metadata (name text, value text)")
            db.execute("create table tiles (zoom_level int, tile_column int, tile_row int, tile_data blob)")
            db.execute("create unique index tile_index on tiles (zoom_level, tile_column, tile_row)")
            db.executemany("insert into metadata values (?, ?)", metadata.items())
            for zoom, column, row in sorted(self.held.keys() | self.lines.keys() | self.towns.keys()):
                names = sorted(self.held.get((zoom, column, row), []), key=lambda held: held[0]["order"])
                lines = self.lines.get((zoom, column, row), [])
                towns = sorted(self.towns.get((zoom, column, row), []), key=lambda held: held[0]["order"])
                data = gzip.compress(layer("names", names) + layer("lines", lines) + layer("towns", towns), 9, mtime=0)
                db.execute("insert into tiles values (?, ?, ?, ?)", (zoom, column, 2**zoom - 1 - row, data))
        db.close()


# The Mapbox Vector Tile format, as much of it as lines with names and numbers need.
def varint(number):
    out = b""
    while number > 127:
        out += bytes([number & 127 | 128])
        number >>= 7
    return out + bytes([number])


def zigzag(number):
    return varint(number << 1 if number >= 0 else (-number << 1) - 1)


def field(tag, data):
    return varint(tag << 3 | 2) + varint(len(data)) + data


def layer(called, names):
    if not names:
        return b""
    keys: dict[str, int] = {}
    values: dict[bytes, int] = {}
    features = b""
    for properties, line in names:
        tags = b""
        for key, value in properties.items():
            coded = (
                field(1, value.encode()) if isinstance(value, str) else varint(2 << 3 | 5) + struct.pack("<f", value)
            )
            tags += varint(keys.setdefault(key, len(keys))) + varint(values.setdefault(coded, len(values)))
        shape = varint(1 << 3 | 1) + zigzag(line[0][0]) + zigzag(line[0][1])
        if len(line) > 1:
            shape += varint((len(line) - 1) << 3 | 2)
        for a, b in zip(line, line[1:], strict=False):
            shape += zigzag(b[0] - a[0]) + zigzag(b[1] - a[1])
        features += field(2, field(2, tags) + varint(3 << 3) + varint(min(len(line), 2)) + field(4, shape))
    held = varint(15 << 3) + varint(2) + field(1, called.encode()) + features
    held += b"".join(field(3, key.encode()) for key in keys) + b"".join(field(4, value) for value in values)
    return field(3, held + varint(5 << 3) + varint(EXTENT))


def straightened(points):
    """The points without those that repeat, or stand on the straight line from the last to the next."""
    kept = points[:1]
    for here, after in zip(points[1:], [*points[2:], None], strict=True):
        before = kept[-1]
        if here == before:
            continue
        if after is not None:
            come = (here[0] - before[0], here[1] - before[1])
            go = (after[0] - here[0], after[1] - here[1])
            if come[0] * go[1] == come[1] * go[0] and come[0] * go[0] + come[1] * go[1] >= 0:
                continue
        kept.append(here)
    return kept


def on_the_frame(a, b):
    """Whether a stretch of an outline is where the flat map ends: at 180° or at 85° south. No shore is there."""
    ends = HALF_THE_WORLD - 1
    south = mercator((0, -85))[1] + 1
    return min(a[0], b[0]) > ends or max(a[0], b[0]) < -ends or max(a[1], b[1]) < south


def shores(ring):
    """The outline of a land without the stretches where the flat map cuts it, as many lines as that leaves."""
    line = ring[:1]
    for a, b in zip(ring, ring[1:], strict=False):
        if not on_the_frame(a, b):
            line.append(b)
            continue
        if len(line) > 1:
            yield line
        line = [b]
    if len(line) > 1:
        yield line


def write_lines(tiles, sources):
    """The coasts, the lakes' edges and the rivers, of the same outlines the relief is filled by."""
    for file, kind in (("ne_10m_land", "coast"), ("ne_10m_minor_islands", "coast"), ("ne_10m_lakes", "lake")):
        for a, shape in rows(sources, file):
            for ring in parts(shape):
                wide = max(max(p[i] for p in ring) - min(p[i] for p in ring) for i in (0, 1))
                for zoom in range(LINES_FROM, NEAREST + 1):
                    if wide >= LEAST * METRES_PER_PIXEL / 2**zoom:
                        for shore in shores(ring):
                            tiles.draw(zoom, shore, {"kind": kind, "rank": int(a.get("scalerank") or 0)})
    for a, shape in rows(sources, "ne_10m_rivers_lake_centerlines"):
        if "Lake" not in a["featurecla"]:
            for course in parts(shape):
                for zoom in range(LINES_FROM, NEAREST + 1):
                    tiles.draw(zoom, course, {"kind": "river", "rank": int(a["scalerank"] or 0)})


def write_oceans(tiles):
    for name, lng, lat, size in OCEANS:
        x, y = mercator((lng, lat))
        for zoom in range(6):
            pixels = METRES_PER_PIXEL / 2**zoom
            for row, text in enumerate(name.rsplit(" ", 1)):
                half, down = len(text) * 1.15 * size * pixels / 2, (0.5 - row) * 1.7 * size * pixels
                line = [(x + half * i / 6, y + down) for i in range(-6, 7)]
                # An ocean holds its name at any zoom, so its letters keep one size.
                turn = stands((lng, lat), 0, size / cos(lat) / 2**zoom)
                tiles.put(zoom, line, {"name": text, "kind": "water", "order": 0, "spacing": 0.35, **turn})


def write_shapes(tiles, names):
    for name in once(names):
        kind, rank, spot = name["kind"], name["rank"], name["spot"]
        lat, size = spot["point"][1], spot["size"] / METRES_PER_PIXEL
        course = Course([mercator(p) for p in spot["rows"][0]["line"]])
        # The place was found for capitals spread wide. Small letters are narrower, and may stand closer.
        room = size * (0.7 + spot["spacing"])
        reads = math.log2(SMALLEST * (LETTER + LEAST_GAP) / (room * 1.25))
        # A small thing waits however much room it has, or a far view fills with names nobody looks for.
        enters = max(0, reads, rank * (0.6 if kind == "water" else 0.7) - 0.2)
        # With the globe turned far north a land in the south is drawn larger, and its name comes in sooner.
        first = max(0, math.ceil(enters - 0.6 - max(0, math.log2(cos(lat) / cos(75)))))
        for zoom in range(first, NEAREST + 1):
            grown = 2 ** max(zoom, enters)
            letters = max(SMALLEST, min(LARGEST[kind], size * 0.8 * grown))
            gap = max(LEAST_GAP, min(WIDEST_GAP[kind], room * 1.15 * grown / letters - LETTER))
            # MapLibre drops a name whose line is shorter than it, so the line is as long as it is at its largest.
            long = len(name["name"]) * (WIDEST + gap) * LARGEST[kind] * 1.1 * METRES_PER_PIXEL / 2**zoom / cos(lat)
            tiles.put(
                zoom,
                course.stretch((course.length - long) / 2, long, 13),
                {
                    "name": name["name"],
                    "kind": kind,
                    "order": round(rank * 10 + enters * 10),
                    "spacing": round(gap, 2),
                    **stands(spot["point"], enters, size * 0.8),
                },
            )


def joined(pieces):
    """The longest piece of a river with the others put on to its ends, as far as they meet it."""
    pieces = sorted(pieces, key=lambda piece: Course(piece).length, reverse=True)
    run = pieces.pop(0)
    while pieces:
        gap, i, before, turned = min(
            (math.dist(run[0 if before else -1], piece[0 if first else -1]), i, before, first == before)
            for i, piece in enumerate(pieces)
            for before in (True, False)
            for first in (True, False)
        )
        if gap > 60_000:
            break
        piece = pieces.pop(i)
        if turned:
            piece = piece[::-1]
        run = piece + run if before else run + piece
    return run


def smoothed(line):
    for _ in range(5):
        middle = [
            tuple((a[i] + 2 * b[i] + c[i]) / 4 for i in (0, 1))
            for a, b, c in zip(line, line[1:], line[2:], strict=False)
        ]
        line = [line[0], *middle, line[-1]]
    return line


def turns(line):
    """How far a line turns at each of its points."""
    way = [math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in zip(line, line[1:], strict=False)]
    return [abs((b - a + math.pi) % (2 * math.pi) - math.pi) for a, b in zip(way, way[1:], strict=False)]


def beside(line, distance):
    """The line moved to its left: a river's name stands on the river and not in it."""
    out = []
    for i, (x, y) in enumerate(line):
        a, b = line[max(0, i - 1)], line[min(len(line) - 1, i + 1)]
        long = math.dist(a, b) or 1
        out.append((x - (b[1] - a[1]) / long * distance, y + (b[0] - a[0]) / long * distance))
    return out


def straightest(course, start, end, long):
    """Of the stretch between two distances the piece a name of this length reads best on, None where none does."""
    best, least = None, math.inf
    while start + long <= end:
        line = smoothed(course.stretch(start, long, 17))
        bends = turns(line)
        cost = sum(bends) + 3 * max(bends)
        if max(bends) <= 0.65 and cost <= 5 and cost < least:
            best, least = line, cost
        start += long / 3
    return best


def rivers(sources):
    """The rivers, each with the zoom it is named from and its course."""
    found = defaultdict(list)
    for a, shape in rows(sources, "ne_10m_rivers_lake_centerlines"):
        name = (a["name_en"] or a["name"]).removesuffix(" River")
        if name and "ntermittent" not in a["featurecla"] and "Canal" not in a["featurecla"] and "ranch" not in name:
            found[a["wikidataid"] or name].append((a["min_label"] - 1.6, name, parts(shape)))
    for pieces in found.values():
        name = Counter(name for _, name, _ in pieces).most_common(1)[0][0]
        yield (
            max(0, min(first for first, _, _ in pieces)),
            name,
            Course(joined([p for _, _, line in pieces for p in line])),
        )


def write_rivers(tiles, sources):
    for enters, name, course in rivers(sources):
        for zoom in range(math.ceil(enters), NEAREST + 1):
            pixels = METRES_PER_PIXEL / 2**zoom
            long = len(name) * (WIDEST + 0.12) * SMALLEST * 1.15 * pixels
            if course.length < long * 1.6:
                continue
            # A long river is named again on each stretch of its course.
            times = max(1, round(course.length / (700 * pixels)))
            for i in range(times):
                line = straightest(course, course.length * i / times, course.length * (i + 1) / times, long)
                if line is None:
                    continue
                line = beside(line if line[-1][0] >= line[0][0] else line[::-1], 0.75 * SMALLEST * pixels)
                turn = stands(on_the_ground(line[8]), 0, 0)
                order = round(40 + enters * 10)
                tiles.put(zoom, line, {"name": name, "kind": "river", "order": order, "spacing": 0.12, **turn})


class Land:
    """Whether a spot is land: Natural Earth's coasts, their edges held by the tenth of a degree they pass."""

    def __init__(self, sources):
        self.edges = defaultdict(list)
        for _, shape in rows(sources, "ne_10m_land"):
            for start, end in zip(shape.parts, [*shape.parts[1:], len(shape.points)], strict=True):
                ring = shape.points[start:end]
                for a, b in zip(ring, ring[1:], strict=False):
                    for band in range(math.floor(min(a[1], b[1]) * 10), math.floor(max(a[1], b[1]) * 10) + 1):
                        self.edges[band].append((a, b))

    def holds(self, lng, lat):
        """A line drawn east from the spot crosses the coasts an odd number of times."""
        crossed = False
        for (x1, y1), (x2, y2) in self.edges[math.floor(lat * 10)]:
            if (y1 > lat) != (y2 > lat) and lng < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
                crossed = not crossed
        return crossed


#: The corners a town's name may stand at, the best first, as steps east and north of the town.
CORNERS = {"ne": (1, 1), "se": (1, -1), "nw": (-1, 1), "sw": (-1, -1)}
#: How far a name reaches from a town, in degrees of latitude: its first letters, and most of a short one.
REACH = (0.13, 0.36)


def seaward(land, lng, lat):
    """The first corner of a port where its name lies on the water, as an atlas sets it. None inland."""
    for corner, (east, north) in CORNERS.items():
        if not any(land.holds(lng + east * far / cos(lat), lat + north * 0.08) for far in REACH):
            return corner
    return None


#: From this zoom a tile holds every town, also those the map does not name yet: a country's map marks the ones with places.
COUNTRY = 4
#: A town of fewer than some 30,000 people comes a zoom later there, for its circle would be a speck: Assisi, in a tile of all Italy.
LESSER = 700

#: The last letter of the font file every page has. A town spelled with one past it, Łódź, waits for a larger file.
LATIN = 0xFF

#: Natural Earth's own zoom of a town it does not hold: later than any.
LATEST = 99

#: How near a greater town keeps a town from coming in before its size asks, in kilometres.
BESIDE = 60


def beside_a_greater(towns):
    """Of the towns, given as (people, longitude, latitude), which stand beside a greater one: Nancy beside Metz."""
    bands: dict[int, list[tuple[float, float, float]]] = {}
    for people, lng, lat in towns:
        bands.setdefault(math.floor(lat), []).append((people, lng, lat))

    def is_beside(people, lng, lat):
        for band in range(math.floor(lat) - 1, math.floor(lat) + 2):
            for more, east, north in bands.get(band, ()):
                across = ((east - lng + 180) % 360 - 180) * math.cos(math.radians(lat))
                if more > people and math.hypot(across, north - lat) * 111.2 < BESIDE:
                    return True
        return False

    return [is_beside(*town) for town in towns]


def write_towns(tiles, sources):
    """The towns, each from the zoom an atlas of that scale has room for it at, spelled as the near map spells it."""
    spelled = json.loads((Path(__file__).parent / "spellings.json").read_text(encoding="utf-8"))
    land = Land(sources)
    towns = [(a, tuple(shape.points[0])) for a, shape in rows(sources, TOWNS)]
    # The towns a traveller knows and Natural Earth leaves out, Trier and Assisi (`towns.py`).
    more = json.loads((Path(__file__).parent / "towns.json").read_text(encoding="utf-8"))
    towns += [
        ({"pop_max": people, "min_zoom": LATEST, "adm0cap": 0, "wikidataid": item, "name_en": name}, (lng, lat))
        for item, name, people, lng, lat in more
    ]
    beside = beside_a_greater([(a["pop_max"], *point) for a, point in towns])
    for (a, point), is_beside in zip(towns, beside, strict=True):
        # A town of a million comes in at zoom 4, one of three at zoom 3. Natural Earth's own zoom, counted in
        # tiles of 256 pixels where the map's are of 512, may be sooner: a capital's, a lone town's in a desert.
        # A town beside a greater one waits its turn: Nancy and Exeter came in before Strasbourg.
        by_size = 4 + 2 * (6 - math.log10(max(a["pop_max"], 1)))
        by_atlas = a["min_zoom"] - 1 if a["adm0cap"] or not is_beside else by_size
        enters = round(max(0, min(by_size, by_atlas)), 1)
        # Of the towns on the map together the greater takes its room first: Strasbourg before Nancy.
        order = round(100 * (enters if a["adm0cap"] else by_size))
        turn = faces(*point)
        name = spelled.get(a["wikidataid"]) or a["name_en"] or a["name"]
        sea = seaward(land, *point)
        # Where it stands, since a far zoom's tile rounds it off (`greatTowns.ts`).
        lng, lat = (round(side, 3) for side in point)
        town = {
            "name": name,
            "enters": enters,
            "order": order,
            "lng": lng,
            "lat": lat,
            **({"sea": sea} if sea else {}),
            **turn,
        }
        if any(ord(letter) > LATIN for letter in name):
            town["rare"] = 1
        country = COUNTRY if order <= LESSER else COUNTRY + 1
        for zoom in range(min(country, math.ceil(enters - EARLY)), NEAREST + 1):
            tiles.stand(zoom, mercator(point), town)


def held(path):
    """What a file says, without how the SQLite and the zlib of one machine happened to write it."""
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        tiles = db.execute("select zoom_level, tile_column, tile_row, tile_data from tiles")
        names = {(zoom, column, row): gzip.decompress(data) for zoom, column, row, data in tiles}
        return dict(db.execute("select name, value from metadata")), names
    finally:
        db.close()


def main():
    step, sources = sys.argv[1], Path(sys.argv[2])
    if step == "same":
        sys.exit(0 if held(sys.argv[2]) == held(sys.argv[3]) else 1)
    if step == "lands":
        Path(sys.argv[3]).write_text(json.dumps(list(lands(sources))))
        return
    tiles = Tiles()
    write_oceans(tiles)
    write_shapes(tiles, json.loads(Path(sys.argv[3]).read_text()))
    write_rivers(tiles, sources)
    write_lines(tiles, sources)
    write_towns(tiles, sources)
    tiles.write(Path(sys.argv[4]))


if __name__ == "__main__":
    main()
