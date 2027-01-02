"""What GADM's rows publish, unit by unit, by the loader's contract (#2982).

Every row here is a real one of `gadm_410.gpkg`, cut to the columns the contract
reads; where a unit has many rows, the ones that disagree and enough of the
others to outvote them.
"""

import pytest

from gadm_units import COLUMNS, ContractError, Departure, Unit, read_units


def row(uid, *chain):
    """A GADM row: its `UID` and its chain of (key, name), country first."""
    fields = dict.fromkeys(COLUMNS, "")
    fields["UID"] = uid
    for level, (key, name) in enumerate(chain):
        fields[f"GID_{level}"] = key
        fields[f"NAME_{level}"] = name
    return fields


def read(*rows):
    units, report = read_units(rows)
    return {unit.key: unit for unit in units}, report


def kinds(report, key):
    return {departure.kind for departure in report if departure.key == key}


GBR, ENGLAND = ("GBR", "United Kingdom"), ("GBR.1_1", "England")
LONDON, HILLINGDON = ("GBR.1.36_1", "Greater London"), ("GBR.1.36.16_1", "Hillingdon")
BLACKPOOL, BLACKPOOL_3 = ("GBR.1.6_1", "Blackpool"), ("GBR.1.6.1_1", "Blackpool")
TUR, ISTANBUL = ("TUR", "Turkey"), ("TUR.40_1", "Istanbul")


def test_istanbul_is_one_unit_on_both_banks():
    """Fatih stands in Europe and Kadiköy in Asia; a continent is no unit and divides nothing."""
    units, _ = read(
        row(1, TUR, ISTANBUL, ("TUR.40.14_1", "Fatih")),
        row(2, TUR, ISTANBUL, ("TUR.40.20_1", "Kadiköy")),
    )

    assert units["TUR.40_1"] == Unit("TUR.40_1", 1, "TUR", "Istanbul", ())
    assert [unit.key for unit in units.values() if unit.parent == "TUR.40_1"] == ["TUR.40.14_1", "TUR.40.20_1"]


def test_a_country_on_two_continents_stands_under_the_one_most_of_its_rows_state():
    """GADM files 875 of Turkey's districts under Asia and 54 under Europe; only the country unit carries it."""
    rows = [
        row(1, TUR, ISTANBUL, ("TUR.40.14_1", "Fatih")) | {"CONTINENT": "Europe"},
        row(2, TUR, ISTANBUL, ("TUR.40.20_1", "Kadiköy")) | {"CONTINENT": "Asia"},
        row(3, TUR, ("TUR.1_1", "Adana"), ("TUR.1.1_1", "Aladağ")) | {"CONTINENT": "Asia"},
    ]
    units, report = read(*rows)

    assert {unit.key: unit.continent for unit in units.values() if unit.continent} == {"TUR": "Asia"}
    assert Departure("another continent", "TUR", (1,), "in Europe here, in Asia elsewhere") in report


def test_two_units_of_one_name_stay_two():
    """Minsk Region and Minsk City are both named Minsk, and neither swallows the other."""
    belarus = ("BLR", "Belarus")
    units, _ = read(row(1, belarus, ("BLR.5_1", "Minsk")), row(2, belarus, ("BLR.7_1", "Minsk")))

    assert units["BLR.5_1"].uids == (1,)
    assert units["BLR.7_1"].uids == (2,)


@pytest.mark.parametrize(
    "chain",
    [
        [("CHN", "China"), ("CHN.HKG", "Hong Kong")],
        [("GHA", "Ghana"), ("GHA1_2", "Ahafo")],
        [("IDN", "Indonesia"), ("IDN.35.13", "Papua Pegunungan")],
    ],
)
def test_a_key_of_another_shape_is_kept_as_written_and_named(chain):
    units, report = read(row(1, *chain))

    key = chain[-1][0]
    assert units[key].parent == chain[0][0]
    assert kinds(report, key) == {"unusual key"}


@pytest.mark.parametrize(
    "chain",
    [
        [("USA", "United States"), ("USA.1_1", "Alabama")],
        [("Z01", "Jammu and Kashmir"), ("Z01.14_1", "Jammu and Kashmir")],
    ],
)
def test_a_key_of_the_usual_shape_is_not_reported(chain):
    _, report = read(row(1, *chain))

    assert "unusual key" not in kinds(report, chain[-1][0])


def test_rwandas_question_mark_inside_a_key_is_a_key():
    """`RWA.4.5.1.3.?_1` is a unit named "?"; only a key that is a question mark alone is none."""
    above = [("RWA", "Rwanda"), ("RWA.4_1", "Iburengerazuba"), ("RWA.4.5_1", "Rubavu"), ("RWA.4.5.1_1", "Bugeshi")]
    units, _ = read(row(287006, *above, ("RWA.4.5.1.3_1", "Hehu"), ("RWA.4.5.1.3.?_1", "?")))

    assert units["RWA.4.5.1.3.?_1"] == Unit("RWA.4.5.1.3.?_1", 5, "RWA.4.5.1.3_1", "?", (287006,))


def test_a_parent_is_the_one_most_rows_name():
    """Uxbridge South puts Hillingdon under `GBR.1.13_1`; the borough's other rows put it in Greater London."""
    units, report = read(
        row(332432, GBR, ENGLAND, ("GBR.1.13_1", "Greater London"), HILLINGDON, ("GBR.1.36.16.18_1", "Uxbridge South")),
        row(332431, GBR, ENGLAND, LONDON, HILLINGDON, ("GBR.1.36.16.17_1", "Uxbridge North")),
        row(332433, GBR, ENGLAND, LONDON, HILLINGDON, ("GBR.1.36.16.19_1", "West Drayton")),
        row(332500, GBR, ENGLAND, ("GBR.1.13_1", "Buckinghamshire"), ("GBR.1.13.1_1", "Aylesbury Vale")),
    )

    assert units["GBR.1.36.16_1"].parent == "GBR.1.36_1"
    assert (
        Departure("another parent", "GBR.1.36.16_1", (332432,), "under GBR.1.13_1 here, under GBR.1.36_1 elsewhere")
        in report
    )


def test_a_row_that_leaves_a_level_empty_takes_the_parent_of_the_others():
    """Bloomfield's row has no `GID_1`, and Blackpool lies in England all the same."""
    units, report = read(
        row(330111, GBR, ("", "England"), BLACKPOOL, BLACKPOOL_3, ("GBR.1.6.1.3_1", "Bloomfield")),
        row(330112, GBR, ENGLAND, BLACKPOOL, BLACKPOOL_3, ("GBR.1.6.1.4_1", "Brunswick")),
    )

    assert units["GBR.1.6_1"].parent == "GBR.1_1"
    assert kinds(report, "GBR.1.6_1") == {"no parent on the row"}


def test_a_name_is_the_one_most_rows_carry():
    """Two rows call `GBR.1_1` Wales, 7,441 call it England."""
    units, report = read(
        row(1, GBR, ("GBR.1_1", "Wales"), LONDON),
        row(2, GBR, ENGLAND, LONDON),
        row(3, GBR, ENGLAND, BLACKPOOL),
    )

    assert units["GBR.1_1"].name == "England"
    assert Departure("two names", "GBR.1_1", (1,), "'Wales' here, 'England' on 2 rows") in report


def test_a_tie_of_names_keeps_the_first_row_and_says_so():
    """Two atolls of the Marshall Islands share one key: one unit, with the ground of both."""
    marshall = ("MHL", "Marshall Islands")
    units, report = read(
        row(206080, marshall, ("MHL.19_1", "Kili / Bikini / Ejit")),
        row(206091, marshall, ("MHL.19_1", "Rongelap")),
    )

    assert units["MHL.19_1"] == Unit("MHL.19_1", 1, "MHL", "Kili / Bikini / Ejit", (206080, 206091))
    assert kinds(report, "MHL.19_1") == {"two names", "several rows"}


def test_several_rows_of_one_unit_are_one_unit_with_all_their_ground():
    """The three polygons of a Phnom Penh commune; read by name, two of them were dropped (#681)."""
    above = [("KHM", "Cambodia"), ("KHM.16_1", "Phnom Penh"), ("KHM.16.1_2", "Chamkar Mon")]
    commune = ("KHM.16.1.1_2", "Boeng Keng Kang Ti *")
    units, report = read(*(row(uid, *above, commune) for uid in (35001, 35002, 35003)))

    assert units["KHM.16.1.1_2"].uids == (35001, 35002, 35003)
    assert (
        Departure("several rows", "KHM.16.1.1_2", (35001, 35002, 35003), "one unit, the union of their shapes")
        in report
    )


def test_a_unit_no_row_names_is_called_by_its_key():
    """The countryside of Artigas, which lies in no municipio: no name is borrowed from the department."""
    artigas = [("URY", "Uruguay"), ("URY.1_1", "Artigas")]
    units, report = read(row(1, *artigas, ("URY.1.1_2", "")), row(2, *artigas, ("URY.1.2_2", "Baltasar Brum")))

    assert units["URY.1.1_2"].name == "URY.1.1_2"
    assert kinds(report, "URY.1.1_2") == {"named by its key"}


def test_a_country_without_divisions_is_its_own_leaf():
    units, report = read(row(1, ("XCA", "Caspian Sea")))

    assert units["XCA"] == Unit("XCA", 0, None, "Caspian Sea", (1,))
    assert kinds(report, "XCA") == {"country without divisions", "no ISO code"}


def test_a_row_that_stops_at_a_divided_unit_is_a_leaf_keyed_by_its_row():
    """Macao's New Urban Zone A: the row names it and gives it no key, beside a parish that has one."""
    macao = [("CHN", "China"), ("CHN.MAC", "Macau"), ("MAC.2_1", "Macau")]
    units, report = read(
        row(43846, *macao, ("", "New Urban Zone A")),
        row(43847, *macao, ("MAC.2.1_1", "Nossa Senhora de Fátima")),
    )

    assert units["MAC.2_1"].uids == ()
    assert units["43846"] == Unit("43846", 3, "MAC.2_1", "New Urban Zone A", (43846,))
    assert kinds(report, "43846") == {"keyed by its row"}


def test_a_question_mark_for_a_key_is_no_key():
    """Ukraine's row whose `GID_1` and `GID_2` are both "?" is a leaf under the country."""
    ukraine = ("UKR", "Ukraine")
    units, _ = read(row(328778, ukraine, ("?", "?"), ("?", "?")), row(2, ukraine, ("UKR.11_1", "Kiev")))

    assert units["328778"] == Unit("328778", 1, "UKR", "?", (328778,))
    assert "?" not in units


def test_every_unit_comes_after_its_parent():
    units, _ = read_units(
        [
            row(1, GBR, ENGLAND, LONDON, HILLINGDON),
            row(2, TUR, ISTANBUL),
        ]
    )

    placed = set()
    for unit in units:
        assert unit.parent is None or unit.parent in placed
        placed.add(unit.key)


@pytest.mark.parametrize(
    ("rows", "message"),
    [
        ([row(7)], "row 7 names no unit"),
        ([row(7, GBR, ("", ""), BLACKPOOL)], "GBR.1.6_1 stands at level 2 and no row names the unit above it"),
        ([row(7, GBR, ENGLAND), row(8, GBR, LONDON, ENGLAND)], "GBR.1_1 stands at level 1 and, on row 8, at level 2"),
    ],
)
def test_a_file_the_contract_cannot_read_is_refused(rows, message):
    with pytest.raises(ContractError, match=message.replace(".", r"\.")):
        read_units(rows)


def test_a_unit_left_with_no_ground_is_refused():
    """Were Hillingdon the only borough ever put under `GBR.1.13_1`, that unit would hold nothing."""
    with pytest.raises(ContractError, match=r"GBR\.1\.13_1 has no row of its own"):
        read_units(
            [
                row(
                    1,
                    GBR,
                    ENGLAND,
                    ("GBR.1.13_1", "Buckinghamshire"),
                    HILLINGDON,
                    ("GBR.1.36.16.18_1", "Uxbridge South"),
                ),
                row(2, GBR, ENGLAND, LONDON, HILLINGDON, ("GBR.1.36.16.17_1", "Uxbridge North")),
                row(3, GBR, ENGLAND, LONDON, HILLINGDON, ("GBR.1.36.16.19_1", "West Drayton")),
            ]
        )
