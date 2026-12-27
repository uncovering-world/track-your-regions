"""Draw the ground of the traveller's map: relief, sea depths, lakes and rivers (ADR-0315).

    python martin/ground/draw.py <folder with the sources> <folder for the tiles>

It writes light.mbtiles and dark.mbtiles, 512-pixel WebP tiles from zoom 0 to 6, which Martin serves
as /ground-light and /ground-dark. `build.sh` beside it fetches the sources and runs it, and
`.github/workflows/ground.yml` runs that and publishes the two files when this folder changes.

The sources: the heights are ETOPO 2022's ice surface at 30 arc-seconds (NOAA, CC0), the land, the
lakes and the rivers Natural Earth's at 1:10m (public domain). The first run also leaves halved copies
of the heights beside them, so a tile of the whole world is not read from all of them.
"""

import io
import math
import os
import sqlite3
import sys
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import shapefile
import tifffile
from PIL import Image, ImageDraw

HEIGHTS = "ETOPO_2022_v1_30s_N90W180_surface.tif"
TOP_ZOOM = 6
SIZE = 512
#: Pixels drawn past a tile's edge, so the light falls on it as on its neighbour.
MARGIN = 3
WIDE = SIZE + 2 * MARGIN
#: Web Mercator ends here.
LAST_LATITUDE = 85.05
#: The heights at the poles in metres: the floor of the Arctic Ocean and the ice of Antarctica.
POLES = (-4200, 2800)
#: The map stretches its last row over the pole, so the heights fade to one from here on.
POLE_FROM = 83.8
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
SMALLEST_RIVER = (-1, -1, 1, 3, 5, 7, 8)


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

    def shows(self, shape: Shape) -> bool:
        """Whether any of the shape's box falls on the tile."""
        west, south, east, north = self.box
        past = MARGIN / self.pixels * 360
        return (
            shape.box[0] <= east + past
            and shape.box[2] >= west - past
            and shape.box[1] <= north + past
            and shape.box[3] >= south - past
        )

    def project(self, line: Array, scale: int) -> Array:
        """A line's points in the pixels of the tile and its margin, `scale` times finer."""
        lat = np.radians(np.clip(line[:, 1], -LAST_LATITUDE, LAST_LATITUDE))
        x = (line[:, 0] + 180) / 360
        y = 0.5 - np.log(np.tan(math.pi / 4 + lat / 2)) / (2 * math.pi)
        across, down = x * self.pixels - self.x * SIZE + MARGIN, y * self.pixels - self.y * SIZE + MARGIN
        return np.column_stack((across * scale, down * scale))


def latitude(y: Array | float) -> Array:
    """The latitude at a share of Web Mercator's height, 0 being its north."""
    return np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * np.asarray(y)))))


def halved(sources: Path) -> list[Path]:
    """The heights at their own size and at each half of it, written once."""
    paths = [sources / f"heights-{level}.npy" for level in range(6)]
    if not paths[-1].exists():
        tifffile.imread(sources / HEIGHTS, out=str(sources / "heights.raw"))
        heights: Array = np.memmap(sources / "heights.raw", dtype=np.float32, mode="r", shape=(21600, 43200))
        for path in paths:
            if path != paths[0]:
                rows, columns = heights.shape
                smaller = np.empty((rows // 2, columns // 2), np.float32)
                for start in range(0, rows // 2, 512):
                    band = np.asarray(heights[2 * start : 2 * (start + 512)])
                    smaller[start : start + 512] = band.reshape(-1, 2, columns // 2, 2).mean((1, 3))
                heights = smaller
            np.save(path, heights)
        (sources / "heights.raw").unlink()
    return paths


class Drawer:
    """The sources, open in one process."""

    def __init__(self, sources: Path) -> None:
        self.heights = [np.load(path, mmap_mode="r") for path in halved(sources)]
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
        band = np.asarray(heights[top.min() : top.max() + 2], np.float32)
        top_in_band = top - top.min()
        across = (column - left)[None, :]
        down = (row - top)[:, None]
        upper = (
            band[top_in_band][:, left % columns] * (1 - across) + band[top_in_band][:, (left + 1) % columns] * across
        )
        lower = (
            band[top_in_band + 1][:, left % columns] * (1 - across)
            + band[top_in_band + 1][:, (left + 1) % columns] * across
        )
        under = upper * (1 - down) + lower * down
        near = np.clip((np.abs(lat) - POLE_FROM) / (LAST_LATITUDE - POLE_FROM), 0, 1)[:, None]
        return under * (1 - near) + np.where(lat > 0, *POLES)[:, None] * near, lat

    def draw(self, tile: Tile) -> dict[str, bytes]:
        """The tile in each theme."""
        heights, lat = self.elevation(tile)
        light = lit(heights, lat, tile)
        land = filled(self.land, tile, smallest=0.8)
        lakes = filled(self.lakes, tile, smallest=6 if tile.z < 5 else 3) if tile.z > 1 else np.zeros_like(land)
        rivers = drawn(self.rivers, tile) * (1 - lakes) * (0.55 + 0.05 * tile.z)
        ice = iced(heights, lat, tile)
        water = np.gradient(1 - land * (1 - lakes))
        coast = np.clip(np.hypot(*water) * 1.5, 0, 1) * min(1, 0.45 + tile.z * 0.1)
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
    for shape in shapes:
        if not tile.shows(shape) or max(shape.box[2] - shape.box[0], shape.box[3] - shape.box[1]) < degrees:
            continue
        for ring in shape.lines:
            # A shapefile's outer rings run clockwise and its holes the other way.
            turn = np.sum(ring[:-1, 0] * ring[1:, 1] - ring[1:, 0] * ring[:-1, 1])
            points = tile.project(ring, fine)
            points = points[np.r_[True, np.abs(np.diff(points, axis=0)).sum(1) > 0.5]]
            if len(points) > 2:
                pen.polygon([tuple(point) for point in points], fill=255 if turn < 0 else 0)
    return np.asarray(image.resize((WIDE, WIDE), Image.Resampling.BOX), np.float32) / 255


def drawn(rivers: list[Shape], tile: Tile) -> Array:
    """How much of each pixel the rivers cover."""
    fine = 3
    image = Image.new("L", (WIDE * fine, WIDE * fine))
    pen = ImageDraw.Draw(image)
    for river in rivers:
        if river.rank > SMALLEST_RIVER[tile.z] or not tile.shows(river):
            continue
        width = (1.9 if river.rank <= 2 else 1.5 if river.rank <= 5 else 1.1) * (0.45 + 0.12 * tile.z)
        for line in river.lines:
            points = [tuple(point) for point in tile.project(line, fine)]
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
