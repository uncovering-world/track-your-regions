"""Which GADM country each division of the base layer belongs to (#2135).

A GADM row names its country twice: by code (`GID_0`, the ISO 3166-1 alpha-3
code of every country ISO lists, and GADM's own for the rest: `XKO` for
Kosovo, `XCA` for the Caspian Sea) and by name (`COUNTRY`). The base layer
keeps the code on every division from the country's down
(`administrative_divisions.gadm_country`), so that a source's country and a
region can be joined (`source_records.reported_countries`) and a place's
country read from where it is placed (`place_countries()`).

Which division is the country's is read from the row as the loader read it
(`row_levels`): the level GADM's `GID_0` names, which is `NAME_0` where it names
something other than the row's `COUNTRY` (Aksai Chin, `Z03`, under China) and
`COUNTRY` otherwise. On the row's path in the tree it is the division of that
name at the same count of namesakes from the top, or the last of them where
the load merged a level into its namesake: Australia's root is GADM's continent
merged with its one country, so it is the country's, and the Sydney Tower reads
Australia rather than New South Wales; the Antarctica under the continent of
that name is the country's, and the continent carries no code. A code is
counted only from that division down, so the state above a territory carries
none of the territory's: the United Kingdom reads `GBR` whatever Jersey reads,
North America's Denmark carries nothing over Greenland, and China reads `CHN`
beside Aksai Chin. A division where two countries' rows still meet carries
none.

What is decided here needs no database and no GeoPackage, so the loader's test
lane reads it; `init-db.py` reads the tree and the rows and writes the answer.
"""

from collections.abc import Iterable, Mapping
from typing import NamedTuple

from gadm_levels import row_levels


class TreeDivision(NamedTuple):
    """One division of the base layer, as the database holds it."""

    parent_id: int | None
    name: str
    #: GADM's UID of the row whose polygon the division is, on a leaf.
    gadm_uid: int | None


class CountryRow(NamedTuple):
    """What one GADM row says of its country."""

    uid: int
    #: `GID_0`.
    code: str
    #: The name of the division `GID_0` is the code of.
    country: str
    #: Which of the row's divisions of that name it is, counted from the top from 1.
    ordinal: int = 1


def country_row(record: dict) -> CountryRow | None:
    """What a GADM row, as the loader reads it, says of its country; None for one that names none."""
    levels = row_levels(record)
    at = next((i for i, level in enumerate(levels) if level.level == "NAME_0"), None)
    if at is None:
        at = next((i for i, level in enumerate(levels) if level.level == "COUNTRY"), None)
    name = levels[at].name if at is not None else None
    if at is None or name is None or not record.get("GID_0"):
        return None
    ordinal = sum(1 for level in levels[: at + 1] if level.name == name)
    return CountryRow(record["UID"], record["GID_0"], name, ordinal)


def _path_down(divisions: Mapping[int, TreeDivision], leaf: int) -> list[int]:
    """The division ids from the root down to `leaf`."""
    path: list[int] = []
    node: int | None = leaf
    while node is not None and node not in path:
        path.append(node)
        node = divisions[node].parent_id if node in divisions else None
    path.reverse()
    return path


def _start(divisions: Mapping[int, TreeDivision], path: list[int], row: CountryRow) -> int | None:
    """Where on `path` the row's country's division stands, or None where no division bears its name."""
    namesakes = [i for i, id_ in enumerate(path) if divisions[id_].name == row.country]
    return namesakes[min(row.ordinal, len(namesakes)) - 1] if namesakes else None


def countries_of_divisions(divisions: Mapping[int, TreeDivision], rows: Iterable[CountryRow]) -> dict[int, str]:
    """The GADM country code of each division that belongs to one country.

    `divisions` is the base layer by id, `rows` the GeoPackage's. A row whose
    UID is no leaf's (the second of two rows one name path holds, #681) says
    nothing, and neither does one whose country no division on its path is
    called.
    """
    by_uid = {division.gadm_uid: id_ for id_, division in divisions.items() if division.gadm_uid is not None}
    named: dict[int, set[str]] = {}
    for row in rows:
        leaf = by_uid.get(row.uid)
        if leaf is None or not row.code:
            continue
        path = _path_down(divisions, leaf)
        start = _start(divisions, path, row)
        for id_ in path[start:] if start is not None else []:
            named.setdefault(id_, set()).add(row.code)
    return {id_: next(iter(codes)) for id_, codes in named.items() if len(codes) == 1}
