"""The units GADM publishes, read from its rows by the loader's contract (#2982).

A provider's units are loaded as the provider publishes them: its own tree, its
own levels and its own keys. GADM ships one row per polygon, and each row names
its whole chain of units by key and by name (`GID_0` to `GID_5`, `NAME_0` to
`NAME_5`). This module turns the rows into units and says every decision it had
to take on the way (`Departure`), which is the load report.

The contract, as `docs/tech/gadm-mapping.md` states it:

- **A unit is a distinct GID at its level**, keyed by the GID as GADM writes it.
  A unit is never merged with another by its name and never split: Minsk Region
  (`BLR.5_1`) and Minsk City (`BLR.7_1`) are two, and Istanbul (`TUR.40_1`) is
  one on both banks of the Bosporus, since a continent is no unit.
- **A key is never parsed.** The level is the column the key stands in, and the
  parent is the key one column up, so `CHN.HKG`, `GHA1_2` and
  `RWA.4.5.1.3.?_1` need no rule of their own.
- **The rows vote.** A unit's parent and name are the ones most of its rows
  state, and the first row's on a tie. So is a country unit's continent, which
  is a heading a list of countries is grouped by: Turkey stands in Asia, whole.
- **A unit GADM names on no row is called by its key.** No name is borrowed.
- **A unit's shape is the union of the rows it is the finest unit of.**
- **A row with no GID of its own below its last one**, while other rows of that
  GID go on, is a leaf one level under it, keyed by GADM's own row id (`UID`).

What is decided here needs no database and no GeoPackage, so the loader's test
lane reads it; `init-db.py` reads the file and writes the answer.
"""

import re
from collections.abc import Iterable, Mapping
from typing import NamedTuple

from gadm_countries import ALPHA2_OF_ALPHA3

#: GADM 4.1 publishes levels 0 (a country) to 5.
LEVELS = range(6)

#: The columns the contract reads, so the loader can select exactly them.
COLUMNS = ["UID", *(f"GID_{i}" for i in LEVELS), *(f"NAME_{i}" for i in LEVELS), "CONTINENT"]

#: What GADM writes where a row has no key: nothing, or a question mark (one row, in Ukraine).
NO_KEY = {"", "?"}

#: The shape most of GADM's keys have, `USA.1.2_1`. Nothing is read from it: a key of another
#: shape is kept as written and named in the load report.
USUAL_KEY = re.compile(r"[A-Z][A-Z0-9]{2}((\.[0-9]+)+_[0-9]+)?")


class Unit(NamedTuple):
    """One unit of the provider, as it publishes it."""

    key: str
    #: The provider's own level, 0 for a country unit.
    level: int
    #: The key of the unit one level up; `None` at level 0 only.
    parent: str | None
    name: str
    #: The rows whose polygons make its shape: none for a unit that others lie under.
    uids: tuple[int, ...]
    #: The continent most rows of a country unit state; `None` below a country unit. No unit, only a heading.
    continent: str | None = None


class Departure(NamedTuple):
    """One place where the loader had to decide, by key and row."""

    kind: str
    key: str
    uids: tuple[int, ...]
    note: str


class ContractError(ValueError):
    """The file does not hold what the contract asks of it, so nothing is loaded."""


class _Seen:
    """What the rows have said of one key so far."""

    __slots__ = ("continents", "ends", "level", "names", "no_parent", "parents", "uids")

    def __init__(self, level: int) -> None:
        self.level = level
        #: Each parent and each name the rows state, with the rows that state it, in the file's order.
        self.parents: dict[str, list[int]] = {}
        self.names: dict[str, list[int]] = {}
        #: Each continent the rows of a country unit state.
        self.continents: dict[str, list[int]] = {}
        #: The rows that leave the level above this key empty.
        self.no_parent: list[int] = []
        #: The rows this key is the last one of, with the finest name each writes below it.
        self.ends: dict[int, str] = {}
        #: Every row that names the key.
        self.uids: list[int] = []


def _most(votes: Mapping[str, list[int]]) -> str:
    """The value most rows state; the first stated wins a tie (`max` keeps the first)."""
    return max(votes, key=lambda value: len(votes[value]))


def _text(row: Mapping[str, object], column: str) -> str:
    value = row.get(column)
    return "" if value is None else str(value)


def _read(rows: Iterable[Mapping[str, object]]) -> dict[str, _Seen]:
    """Every key the rows name, with what they say of it."""
    seen: dict[str, _Seen] = {}
    for row in rows:
        uid = int(str(row["UID"]))
        keys = [_text(row, f"GID_{level}") for level in LEVELS]
        last: _Seen | None = None
        for level, key in enumerate(keys):
            if key in NO_KEY:
                continue
            unit = seen.setdefault(key, _Seen(level))
            if unit.level != level:
                raise ContractError(f"{key} stands at level {unit.level} and, on row {uid}, at level {level}")
            unit.uids.append(uid)
            name = _text(row, f"NAME_{level}")
            if name:
                unit.names.setdefault(name, []).append(uid)
            continent = _text(row, "CONTINENT")
            if level == 0 and continent:
                unit.continents.setdefault(continent, []).append(uid)
            if level > 0:
                above = keys[level - 1]
                if above in NO_KEY:
                    unit.no_parent.append(uid)
                else:
                    unit.parents.setdefault(above, []).append(uid)
            last = unit
        if last is None:
            raise ContractError(f"row {uid} names no unit")
        finer = [_text(row, f"NAME_{level}") for level in LEVELS if level > last.level]
        last.ends[uid] = next((name for name in reversed(finer) if name), "")
    return seen


def _unit_departures(key: str, unit: _Seen, name: str, parent: str | None, continent: str | None) -> list[Departure]:
    """What had to be decided about one key: its name, its parent, its continent and its own spelling."""
    found = []
    if not unit.names:
        found.append(Departure("named by its key", key, tuple(unit.uids), "GADM names it on no row"))
    for other, uids in unit.names.items():
        if other != name:
            tie = len(uids) == len(unit.names[name])
            how = "as many rows, the first row's is kept" if tie else f"{len(unit.names[name])} rows"
            found.append(Departure("two names", key, tuple(uids), f"{other!r} here, {name!r} on {how}"))
    for other, uids in unit.parents.items():
        if other != parent:
            found.append(Departure("another parent", key, tuple(uids), f"under {other} here, under {parent} elsewhere"))
    for other, uids in unit.continents.items():
        if other != continent:
            found.append(Departure("another continent", key, tuple(uids), f"in {other} here, in {continent} elsewhere"))
    if unit.no_parent:
        found.append(Departure("no parent on the row", key, tuple(unit.no_parent), f"under {parent} on its other rows"))
    if unit.level == 0 and key not in ALPHA2_OF_ALPHA3:
        found.append(
            Departure("no ISO code", key, tuple(unit.uids), f"{name}: a country unit ISO 3166-1 does not list")
        )
    if USUAL_KEY.fullmatch(key) is None:
        found.append(Departure("unusual key", key, tuple(unit.uids), "kept as GADM writes it"))
    return found


def read_units(rows: Iterable[Mapping[str, object]]) -> tuple[list[Unit], list[Departure]]:
    """The units the rows publish, each after its parent, and every decision taken.

    Refuses what the contract cannot answer: a row that names no unit, a key at
    two levels, a unit whose parent no row states or no row describes, and a unit
    left with neither a row nor a unit under it.
    """
    seen = _read(rows)
    parents = {key: _most(unit.parents) for key, unit in seen.items() if unit.parents}
    with_children = set(parents.values())

    units: list[Unit] = []
    report: list[Departure] = []
    for key, unit in seen.items():
        parent = parents.get(key)
        if unit.level > 0 and parent is None:
            raise ContractError(f"{key} stands at level {unit.level} and no row names the unit above it")
        name = _most(unit.names) if unit.names else key
        continent = _most(unit.continents) if unit.continents else None
        report += _unit_departures(key, unit, name, parent, continent)
        if key not in with_children:
            units.append(Unit(key, unit.level, parent, name, tuple(unit.ends), continent))
            if len(unit.ends) > 1:
                report.append(Departure("several rows", key, tuple(unit.ends), "one unit, the union of their shapes"))
            if unit.level == 0:
                report.append(
                    Departure("country without divisions", key, tuple(unit.ends), "the country unit is the leaf")
                )
            continue
        units.append(Unit(key, unit.level, parent, name, (), continent))
        for uid, finer in unit.ends.items():
            # The row stops at a unit that other rows divide: a part of it GADM gives no key.
            units.append(Unit(str(uid), unit.level + 1, key, finer or str(uid), (uid,)))
            report.append(Departure("keyed by its row", str(uid), (uid,), f"{finer or 'no name'}, under {key}"))

    for left in units:
        if not left.uids and left.key not in with_children:
            raise ContractError(f"{left.key} has no row of its own, and every unit under it stands elsewhere")
    units.sort(key=lambda unit: unit.level)
    return units, report
