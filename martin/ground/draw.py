"""Draw the ground of the traveller's map: relief, sea depths, lakes and rivers (ADR-0315).

    python martin/ground/draw.py <folder with the sources> <folder for the tiles>

It writes light.mbtiles and dark.mbtiles, 512-pixel WebP tiles from zoom 0 to 7, which Martin serves
as /ground-light and /ground-dark. `build.sh` beside it fetches the sources and runs it, and
`.github/workflows/ground.yml` runs that and publishes the two files when this folder changes.

The sources: the heights are ETOPO 2022's ice surface at 15 arc-seconds (NOAA, CC0) in 288 squares of
15 degrees, the land, the lakes and the rivers Natural Earth's at 1:10m (public domain). The first run
also leaves halved copies of the heights beside them, so a tile of the whole world is not read from all
of them.

From zoom 6 the picture holds the land, the lakes and the sea and no line between them: the coasts, the
lakes' edges and the rivers are lines of their own there, which `martin/names/` writes.
"""

import io
import math
import os
import sqlite3
import sys
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from functools import lru_cache
from itertools import product
from pathlib import Path

import numpy as np
import shapefile
import tifffile
from PIL import Image, ImageDraw

#: One square of the heights, by the latitude of its north and the longitude of its west.
HEIGHTS = "ETOPO_2022_v1_15s_{}{:02d}{}{:03d}_surface.tif"
SQUARE = 3600
TOP_ZOOM = 7
#: From this zoom on the water's edges and the rivers are the map's own lines and not in the picture.
LINES_FROM = 6
SIZE = 512
#: Pixels drawn past a tile's edge, so the light falls on it as on its neighbour.
MARGIN = 3
WIDE = SIZE + 2 * MARGIN
#: Web Mercator ends here.
LAST_LATITUDE = 85.05
#: The heights at the poles in metres: the floor of the Arctic Ocean and the ice of Antarctica.
POLES = (-4200, 2800)
#: The map stretches its last row over the pole, so the heights and the ice fade to the pole's own from here on.
POLE_FROM = 83.8
#: Shapes go on past the end of the map and past a tile's margin, or their cut edge would be drawn as a shore.
FARTHEST = 86.0
EQUATOR_METRES = 40075016.7

Colour = tuple[int, int, int]
Ramp = list[tuple[int, str]]
Array = np.ndarray


def rgb(colour: str) -> Colour:
    """'#rrggbb' as three numbers."""
    return int(colour[1:3], 16), int(colour[3:5], 16), int(colour[5:7], 16)


@dataclass(frozen=True)
class Palette:
    """The inks of one theme: ramps by height in metres, and how strong the light and the shade are."""

    sea: Ramp
    land: Ramp
    shade: str
    shade_strength: float
    glow: str
    glow_strength: float
    coast: str
    coast_strength: float
    lake: str
    river: str
    ice: str


PALETTES = {
    "light": Palette(
        sea=[
            (-9000, "#7fadbc"),
            (-5500, "#8cb8c5"),
            (-3500, "#9cc4cd"),
            (-2000, "#adced5"),
            (-800, "#bdd8dc"),
            (-200, "#cde2e4"),
            (0, "#d9e9e8"),
        ],
        land=[
            (-400, "#d6e0c6"),
            (0, "#dde5cd"),
            (150, "#e4e7cf"),
            (450, "#ebe5cb"),
            (1000, "#e8d8b9"),
            (2000, "#dcc4a2"),
            (3200, "#d5bfa6"),
            (4500, "#ebe4da"),
            (6000, "#f8f6f2"),
        ],
        shade="#543e30",
        shade_strength=0.62,
        glow="#fffcf0",
        glow_strength=0.3,
        coast="#5e8e9e",
        coast_strength=0.75,
        lake="#c5dde2",
        river="#7fb0c0",
        ice="#f6f7f5",
    ),
    "dark": Palette(
        sea=[
            (-9000, "#0c1c25"),
            (-5500, "#0f232d"),
            (-3500, "#122a35"),
            (-2000, "#16323e"),
            (-800, "#1b3b47"),
            (-200, "#21454f"),
            (0, "#274d56"),
        ],
        land=[
            (-400, "#2a3733"),
            (0, "#2d3a35"),
            (150, "#344138"),
            (450, "#3b453a"),
            (1000, "#48493d"),
            (2000, "#544f42"),
            (3200, "#625b4d"),
            (4500, "#726e64"),
            (6000, "#827f77"),
        ],
        shade="#080e10",
        shade_strength=0.75,
        glow="#d6dcc4",
        glow_strength=0.16,
        coast="#6c96a0",
        coast_strength=0.55,
        lake="#23464f",
        river="#3d7385",
        ice="#66757a",
    ),
}

#: Natural Earth's rank of the smallest river drawn at each zoom.
SMALLEST_RIVER = (-1, -1, 1, 3, 5, 7)


@dataclass(frozen=True)
class Shape:
    """Rings or lines of longitudes and latitudes, their box, and Natural Earth's rank of them."""

    box: tuple[float, float, float, float]
    lines: list[Array]
    rank: int


@dataclass(frozen=True)
class Tile:
    """A Web Mercator tile and the corners of it, in degrees."""

    z: int
    x: int
    y: int

    @property
    def pixels(self) -> int:
        """How many pixels round the whole world is at this zoom."""
        return 2**self.z * SIZE

    @property
    def box(self) -> tuple[float, float, float, float]:
        """West, south, east, north."""
        side = 2**self.z
        return (
            self.x / side * 360 - 180,
            float(latitude((self.y + 1) / side)),
            (self.x + 1) / side * 360 - 180,
            float(latitude(self.y / side)),
        )

    @property
    def turns(self) -> list[int]:
        """How far round the world, in degrees, the shapes are drawn: a tile at 180° shows the other side in its margin.

        Without it the margin there holds only water, and the land is drawn a shore where the flat map ends.
        """
        return [0] + [-360] * (self.x == 0) + [360] * (self.x == 2**self.z - 1)

    def shows(self, shape: Shape, turn: int) -> bool:
        """Whether any of the shape's box falls on the tile."""
        west, south, east, north = self.box
        west, east = west - turn, east - turn
        past = MARGIN / self.pixels * 360
        return (
            shape.box[0] <= east + past
            and shape.box[2] >= west - past
            and shape.box[1] <= north + past
            and shape.box[3] >= south - past
        )

    def project(self, line: Array, scale: int, turn: int) -> Array:
        """A line's points in the pixels of the tile and its margin, `scale` times finer."""
        lat = np.radians(np.clip(line[:, 1], -FARTHEST, FARTHEST))
        x = (line[:, 0] + turn + 180) / 360
        y = 0.5 - np.log(np.tan(math.pi / 4 + lat / 2)) / (2 * math.pi)
        across, down = x * self.pixels - self.x * SIZE + MARGIN, y * self.pixels - self.y * SIZE + MARGIN
        return np.column_stack((across * scale, down * scale))


def latitude(y: Array | float) -> Array:
    """The latitude at a share of Web Mercator's height, 0 being its north."""
    return np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * np.asarray(y)))))


def near_pole(lat: Array) -> Array:
    """How far each row is on its way to the map's end, a row of one number: 0 before `POLE_FROM`, 1 at the last."""
    return np.clip((np.abs(lat) - POLE_FROM) / (LAST_LATITUDE - POLE_FROM), 0, 1)[:, None]


class Squares:
    """The heights at their own size, read a square of 15 degrees at a time."""

    shape = (12 * SQUARE, 24 * SQUARE)

    def __init__(self, sources: Path) -> None:
        self.sources = sources
        self.square = lru_cache(maxsize=4)(self._read)

    def _read(self, down: int, across: int) -> Array:
        north, west = 90 - 15 * down, 15 * across - 180
        name = HEIGHTS.format("N" if north >= 0 else "S", abs(north), "E" if west >= 0 else "W", abs(west))
        return np.asarray(tifffile.imread(self.sources / name), np.float32)

    def patch(self, rows: Array, columns: Array) -> Array:
        """The heights where the rows and the columns cross."""
        out = np.empty((len(rows), len(columns)), np.float32)
        for down in np.unique(rows // SQUARE):
            here = rows // SQUARE == down
            for across in np.unique(columns // SQUARE):
                there = columns // SQUARE == across
                square = self.square(int(down), int(across))
                out[np.ix_(here, there)] = square[np.ix_(rows[here] % SQUARE, columns[there] % SQUARE)]
        return out


class Halved:
    """The heights at a half of their size, a quarter and so on, from a file of their own."""

    def __init__(self, path: Path) -> None:
        self.heights = np.load(path, mmap_mode="r")
        self.shape = self.heights.shape

    def patch(self, rows: Array, columns: Array) -> Array:
        """The heights where the rows and the columns cross."""
        first = rows.min()
        return np.asarray(self.heights[first : rows.max() + 1])[np.ix_(rows - first, columns)]


def halved(sources: Path) -> list[Path]:
    """The heights at each half of their size, written once."""
    paths = [sources / f"halved-{level}.npy" for level in range(6)]
    if not paths[-1].exists():
        squares = Squares(sources)
        half = SQUARE // 2
        smaller = np.empty((12 * half, 24 * half), np.float32)
        for down in range(12):
            for across in range(24):
                place = np.s_[down * half : (down + 1) * half, across * half : (across + 1) * half]
                smaller[place] = squares.square(down, across).reshape(half, 2, half, 2).mean((1, 3))
        np.save(paths[0], smaller)
        for path in paths[1:]:
            rows, columns = smaller.shape
            smaller = smaller.reshape(rows // 2, 2, columns // 2, 2).mean((1, 3))
            np.save(path, smaller)
    return paths


class Drawer:
    """The sources, open in one process."""

    def __init__(self, sources: Path) -> None:
        self.heights: list[Squares | Halved] = [Squares(sources), *map(Halved, halved(sources))]
        self.land = read(sources / "ne_10m_land") + read(sources / "ne_10m_minor_islands")
        self.lakes = read(sources / "ne_10m_lakes")
        self.rivers = read(sources / "ne_10m_rivers_lake_centerlines", skip="Lake")

    def elevation(self, tile: Tile) -> tuple[Array, Array]:
        """The heights under a tile and its margin, in metres, and the latitude of each row."""
        steps = np.arange(-MARGIN, SIZE + MARGIN) + 0.5
        lat = latitude(np.clip((steps + tile.y * SIZE) / tile.pixels, 1e-6, 1 - 1e-6))
        finer = self.heights[0].shape[1] / tile.pixels
        heights = self.heights[min(max(0, int(math.log2(finer))) if finer > 1 else 0, len(self.heights) - 1)]
        rows, columns = heights.shape
        column = ((steps + tile.x * SIZE) / tile.pixels % 1) * columns - 0.5
        row = (90 - lat) / 180 * rows - 0.5
        left = np.floor(column).astype(int)
        top = np.clip(np.floor(row).astype(int), 0, rows - 2)
        across = (column - left)[None, :]
        down = (row - top)[:, None]
        west, east = left % columns, (left + 1) % columns
        upper = heights.patch(top, west) * (1 - across) + heights.patch(top, east) * across
        lower = heights.patch(top + 1, west) * (1 - across) + heights.patch(top + 1, east) * across
        under = upper * (1 - down) + lower * down
        near = near_pole(lat)
        return under * (1 - near) + np.where(lat > 0, *POLES)[:, None] * near, lat

    def draw(self, tile: Tile) -> dict[str, bytes]:
        """The tile in each theme."""
        heights, lat = self.elevation(tile)
        light = lit(heights, lat, tile)
        # The Ross Sea's ice shelf ends 5° from the South Pole, and stretched over it would be a blue wedge.
        land = np.maximum(filled(self.land, tile, smallest=0.8), near_pole(lat) * (lat < 0)[:, None])
        lakes = filled(self.lakes, tile, smallest=6 if tile.z < 5 else 3) if tile.z > 1 else np.zeros_like(land)
        has_lines = tile.z < LINES_FROM
        rivers = drawn(self.rivers, tile) * (1 - lakes) * (0.55 + 0.05 * tile.z) if has_lines else np.zeros_like(land)
        ice = iced(heights, lat, tile)
        water = np.gradient(1 - land * (1 - lakes))
        coast = np.clip(np.hypot(*water) * 1.5, 0, 1) * min(1, 0.45 + tile.z * 0.1) * has_lines
        tiles = {}
        for theme, ink in PALETTES.items():
            ground = ramp(np.maximum(heights, ink.land[0][0]), ink.land)
            ground = relief(over(ground, ink.ice, ice * 0.75), light, ink)
            ground = over(over(ground, ink.lake, lakes), ink.river, rivers)
            # The sea floor is lit much fainter than the land: it is a depth to be read, not a place.
            sea = relief(ramp(np.minimum(heights, 0), ink.sea), light * 0.22, ink)
            picture = over(
                ground * land[..., None] + sea * (1 - land[..., None]), ink.coast, coast * ink.coast_strength
            )
            out = io.BytesIO()
            Image.fromarray(np.clip(joined(picture), 0, 255).astype(np.uint8)).save(out, "WEBP", quality=80, method=6)
            tiles[theme] = out.getvalue()
        return tiles


def read(path: Path, skip: str | None = None) -> list[Shape]:
    """A shapefile's shapes, without the ones whose class names `skip`."""
    shapes = []
    for record in shapefile.Reader(str(path)).iterShapeRecords():
        fields = {name.lower(): value for name, value in record.record.as_dict().items()}
        if not record.shape.points or (skip and skip in fields["featurecla"]):
            continue
        points = np.array(record.shape.points)
        starts = [*record.shape.parts, len(points)]
        lines = [points[start:end] for start, end in zip(starts, starts[1:], strict=False)]
        shapes.append(Shape(tuple(record.shape.bbox), lines, int(fields.get("scalerank") or 0)))
    return shapes


def joined(picture: Array) -> Array:
    """The tile without its margin, its outermost pixels halfway to its neighbours'.

    A map stretches each tile alone, so two unlike pixels at an edge would show as a line down the map.
    """
    for _ in range(2):
        picture = picture.copy()
        picture[MARGIN] = (picture[MARGIN] + picture[MARGIN - 1]) / 2
        picture[-MARGIN - 1] = (picture[-MARGIN - 1] + picture[-MARGIN]) / 2
        picture = picture.transpose(1, 0, 2)
    return picture[MARGIN:-MARGIN, MARGIN:-MARGIN]


def ramp(heights: Array, stops: Ramp) -> Array:
    """Each height's colour between the ramp's stops."""
    metres = [stop for stop, _ in stops]
    colours = np.array([rgb(colour) for _, colour in stops], float)
    return np.stack([np.interp(heights, metres, colours[:, channel]) for channel in range(3)], -1)


def over(picture: Array, colour: str, strength: Array) -> Array:
    """The picture with a colour laid over it, as strong at each pixel as it says."""
    return picture * (1 - strength[..., None]) + np.array(rgb(colour)) * strength[..., None]


def relief(picture: Array, light: Array, ink: Palette) -> Array:
    """The picture with the slopes that face the light glowing and the others in shade."""
    shaded = over(picture, ink.shade, np.clip(-light * 1.5, 0, 1) * ink.shade_strength)
    return over(shaded, ink.glow, np.clip(light * 2.2, 0, 1) * ink.glow_strength)


def lit(heights: Array, lat: Array, tile: Tile) -> Array:
    """How much more light than level ground each pixel gets: from the north-west, as on a printed map.

    The heights are raised the more the farther the map stands, or a range would be flat from afar.
    """
    metres = EQUATOR_METRES / tile.pixels * np.cos(np.radians(lat))[:, None]
    raised = 3.45 * (metres / 900) ** 0.52 / metres
    down, right = np.gradient(heights)
    east, north = -right * raised, down * raised
    length = np.sqrt(east * east + north * north + 1)
    level = math.sin(math.radians(45))
    light = np.zeros_like(heights)
    for azimuth, share in ((315, 0.7), (270, 0.2), (0, 0.1)):
        angle = math.radians(azimuth)
        light += share * ((east * math.sin(angle) + north * math.cos(angle)) * level + level) / length
    return light - level


def iced(heights: Array, lat: Array, tile: Tile) -> Array:
    """1 on the ice of Antarctica and of Greenland's middle, 0 elsewhere."""
    lng = (np.arange(-MARGIN, SIZE + MARGIN) + 0.5 + tile.x * SIZE) / tile.pixels * 360 - 180
    greenland = (lat[:, None] > 59) & (heights > 900) & ((lng > -74) & (lng < -11))[None, :]
    return ((lat[:, None] < -60) | greenland).astype(np.float32)


def filled(shapes: list[Shape], tile: Tile, smallest: float) -> Array:
    """How much of each pixel the shapes cover; one smaller than `smallest` pixels is left out."""
    fine = 2
    image = Image.new("L", (WIDE * fine, WIDE * fine))
    pen = ImageDraw.Draw(image)
    degrees = 360 / tile.pixels * smallest
    for turn, shape in product(tile.turns, shapes):
        if not tile.shows(shape, turn) or max(shape.box[2] - shape.box[0], shape.box[3] - shape.box[1]) < degrees:
            continue
        for ring in shape.lines:
            # A shapefile's outer rings run clockwise and its holes the other way.
            winding = np.sum(ring[:-1, 0] * ring[1:, 1] - ring[1:, 0] * ring[:-1, 1])
            points = tile.project(ring, fine, turn)
            points = points[np.r_[True, np.abs(np.diff(points, axis=0)).sum(1) > 0.5]]
            if len(points) > 2:
                pen.polygon([tuple(point) for point in points], fill=255 if winding < 0 else 0)
    return np.asarray(image.resize((WIDE, WIDE), Image.Resampling.BOX), np.float32) / 255


def drawn(rivers: list[Shape], tile: Tile) -> Array:
    """How much of each pixel the rivers cover."""
    fine = 3
    image = Image.new("L", (WIDE * fine, WIDE * fine))
    pen = ImageDraw.Draw(image)
    for turn, river in product(tile.turns, rivers):
        if river.rank > SMALLEST_RIVER[tile.z] or not tile.shows(river, turn):
            continue
        width = (1.9 if river.rank <= 2 else 1.5 if river.rank <= 5 else 1.1) * (0.45 + 0.12 * tile.z)
        for line in river.lines:
            points = [tuple(point) for point in tile.project(line, fine, turn)]
            pen.line(points, fill=255, width=max(2, round(width * fine)), joint="curve")
    return np.asarray(image.resize((WIDE, WIDE), Image.Resampling.BOX), np.float32) / 255


_drawer: Drawer | None = None


def _open(sources: Path) -> None:
    global _drawer  # noqa: PLW0603 -- a worker process opens the sources once, for every tile it draws
    _drawer = Drawer(sources)


def _draw(tile: Tile) -> tuple[Tile, dict[str, bytes]]:
    if _drawer is None:
        raise RuntimeError("the sources are not open")
    return tile, _drawer.draw(tile)


def write(path: Path, tiles: list[tuple[Tile, bytes]], theme: str) -> None:
    """Write the tiles into one MBTiles file, whose rows are counted from the south."""
    path.unlink(missing_ok=True)
    database = sqlite3.connect(path)
    database.execute("CREATE TABLE metadata (name TEXT, value TEXT)")
    database.execute("CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)")
    database.executemany(
        "INSERT INTO metadata VALUES (?, ?)",
        [
            ("name", f"ground-{theme}"),
            ("format", "webp"),
            ("type", "baselayer"),
            ("version", "1"),
            ("minzoom", "0"),
            ("maxzoom", str(TOP_ZOOM)),
            ("bounds", "-180,-85.05,180,85.05"),
            ("attribution", "ETOPO 2022, NOAA; Natural Earth"),
        ],
    )
    database.executemany(
        "INSERT INTO tiles VALUES (?, ?, ?, ?)",
        [(tile.z, tile.x, 2**tile.z - 1 - tile.y, picture) for tile, picture in tiles],
    )
    database.execute("CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row)")
    database.commit()
    database.execute("VACUUM")
    database.close()


def main() -> None:
    """Draw every tile and write the two files."""
    sources = Path(sys.argv[1])
    halved(sources)
    tiles = [Tile(z, x, y) for z in range(TOP_ZOOM + 1) for x in range(2**z) for y in range(2**z)]
    workers = min(6, os.cpu_count() or 1)
    with ProcessPoolExecutor(workers, initializer=_open, initargs=(sources,)) as pool:
        pictures = list(pool.map(_draw, tiles, chunksize=8))
    for theme in PALETTES:
        write(Path(sys.argv[2]) / f"{theme}.mbtiles", [(tile, drawn_in[theme]) for tile, drawn_in in pictures], theme)


if __name__ == "__main__":
    main()
