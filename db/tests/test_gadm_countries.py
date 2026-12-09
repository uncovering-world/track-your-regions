"""Which GADM country each division belongs to (#2135).

The tree is cut from the base layer as GADM 4.1 loads it on the development
database: Zambia and Zimbabwe under Africa; Australia's root, where the loader
merged GADM's continent and country of that name, over its states; Denmark
over Greenland in North America and the United Kingdom over Jersey in Europe,
each a territory under the state that governs it; China over Aksai Chin, a unit
GADM codes apart (`Z03`); the root Antarctica over GADM's Antarctica and the
claims' territories; and GADM's Caspian Sea, a country-level unit with no
country behind it.
"""

from gadm_countries import CountryRow, TreeDivision, countries_of_divisions, country_row

TREE = {
    1: TreeDivision(None, "Africa", None),
    2: TreeDivision(1, "Zambia", None),
    3: TreeDivision(2, "Southern", None),
    4: TreeDivision(3, "Livingstone", 10),
    5: TreeDivision(1, "Zimbabwe", None),
    6: TreeDivision(5, "Matabeleland North", 11),
    7: TreeDivision(None, "Australia", None),
    8: TreeDivision(7, "New South Wales", None),
    9: TreeDivision(8, "Sydney", 20),
    12: TreeDivision(7, "Victoria", None),
    # A town of Victoria that bears a country's name.
    13: TreeDivision(12, "Denmark", 21),
    14: TreeDivision(None, "North America", None),
    15: TreeDivision(14, "Denmark", None),
    16: TreeDivision(15, "Greenland", None),
    17: TreeDivision(16, "Sermersooq", 30),
    18: TreeDivision(None, "Europe", None),
    19: TreeDivision(18, "Denmark", None),
    22: TreeDivision(19, "Hovedstaden", 31),
    23: TreeDivision(None, "Antarctica", None),
    24: TreeDivision(23, "Antarctica", 40),
    25: TreeDivision(23, "Australia", None),
    26: TreeDivision(25, "Heard Island and McDonald Islands", 41),
    27: TreeDivision(None, "Asia", None),
    28: TreeDivision(27, "Caspian Sea", 50),
    32: TreeDivision(18, "United Kingdom", None),
    33: TreeDivision(32, "England", 60),
    34: TreeDivision(32, "Jersey", 61),
    35: TreeDivision(27, "China", None),
    36: TreeDivision(35, "Beijing", 70),
    37: TreeDivision(35, "Aksai Chin", 71),
}

ROWS = [
    CountryRow(10, "ZMB", "Zambia"),
    CountryRow(11, "ZWE", "Zimbabwe"),
    # GADM's continent and country of one name, which the load merged into one division.
    CountryRow(20, "AUS", "Australia", 2),
    CountryRow(21, "AUS", "Australia", 2),
    CountryRow(30, "GRL", "Greenland"),
    CountryRow(31, "DNK", "Denmark"),
    CountryRow(40, "ATA", "Antarctica", 2),
    CountryRow(41, "HMD", "Heard Island and McDonald Islands"),
    CountryRow(50, "XCA", "Caspian Sea"),
    CountryRow(60, "GBR", "United Kingdom"),
    CountryRow(61, "JEY", "Jersey"),
    CountryRow(70, "CHN", "China"),
    CountryRow(71, "Z03", "Aksai Chin"),
    # The second row of a name path whose polygon no leaf keeps (#681): it says nothing.
    CountryRow(99, "FRA", "France"),
]

CODES = countries_of_divisions(TREE, ROWS)


def test_a_country_and_everything_under_it_carry_its_code():
    assert [CODES.get(id_) for id_ in (2, 3, 4)] == ["ZMB", "ZMB", "ZMB"]
    assert [CODES.get(id_) for id_ in (5, 6)] == ["ZWE", "ZWE"]


def test_a_continent_carries_none():
    assert 1 not in CODES
    assert 14 not in CODES and 18 not in CODES and 27 not in CODES


def test_a_continent_merged_with_its_one_country_is_the_country():
    # So the Sydney Tower, placed in New South Wales, reads Australia.
    assert [CODES.get(id_) for id_ in (7, 8, 9, 12)] == ["AUS"] * 4


def test_a_place_bearing_a_country_name_inside_another_country_keeps_its_own():
    assert CODES.get(13) == "AUS"


def test_a_territory_reads_its_own_code_and_the_state_above_it_none_of_it():
    assert [CODES.get(id_) for id_ in (16, 17)] == ["GRL", "GRL"]
    assert 15 not in CODES
    assert [CODES.get(id_) for id_ in (19, 22)] == ["DNK", "DNK"]
    # A state over its own land and a territory keeps its code: Jersey's rows start at Jersey.
    assert [CODES.get(id_) for id_ in (32, 33, 34)] == ["GBR", "GBR", "JEY"]


def test_a_unit_coded_apart_inside_a_country_leaves_the_country_its_code():
    assert [CODES.get(id_) for id_ in (35, 36, 37)] == ["CHN", "CHN", "Z03"]


def test_a_continent_named_like_its_country_is_not_the_country():
    # The root Antarctica bears GADM's country name, and holds Heard Island too.
    assert 23 not in CODES
    assert CODES.get(24) == "ATA"
    assert 25 not in CODES
    assert CODES.get(26) == "HMD"


def test_a_unit_gadm_files_as_a_country_carries_its_code():
    # Old Baku's Maiden Tower lies in it, a base-layer issue of its own (#2938).
    assert CODES.get(28) == "XCA"


def test_a_row_no_leaf_keeps_says_nothing():
    assert "FRA" not in CODES.values()


def test_a_row_whose_country_no_division_on_its_path_bears_gives_no_code():
    tree = {1: TreeDivision(None, "Africa", None), 2: TreeDivision(1, "Somewhere", 7)}
    assert countries_of_divisions(tree, [CountryRow(7, "ZMB", "Zambia")]) == {}


def test_a_division_where_two_countries_rows_meet_carries_neither():
    tree = {1: TreeDivision(None, "Cyprus", None), 2: TreeDivision(1, "Nicosia", 7), 3: TreeDivision(1, "Cyprus", 8)}
    rows = [CountryRow(7, "CYP", "Cyprus"), CountryRow(8, "XNC", "Cyprus")]
    assert countries_of_divisions(tree, rows) == {2: "CYP", 3: "XNC"}


def gadm_record(**fields):
    """A GADM row as the loader reads it: the named columns, and every other one empty."""
    row = dict.fromkeys(("CONTINENT", "SUBCONT", "SOVEREIGN", "GOVERNEDBY", "COUNTRY", "REGION"), "")
    row.update({f"NAME_{i}": "" for i in range(6)})
    row.update({f"GID_{i}": "" for i in range(6)})
    row.update(fields)
    return row


def test_a_row_names_the_unit_its_code_is_of():
    aksai_chin = gadm_record(
        CONTINENT="Asia", SOVEREIGN="China", COUNTRY="China", NAME_0="Aksai Chin", GID_0="Z03", UID=331
    )
    jersey = gadm_record(
        CONTINENT="Europe", SOVEREIGN="United Kingdom", COUNTRY="Jersey", NAME_0="Jersey", GID_0="JEY", UID=2
    )
    antarctica = gadm_record(CONTINENT="Antarctica", COUNTRY="Antarctica", NAME_0="Antarctica", GID_0="ATA", UID=3)
    assert country_row(aksai_chin) == CountryRow(331, "Z03", "Aksai Chin", 1)
    assert country_row(jersey) == CountryRow(2, "JEY", "Jersey", 1)
    assert country_row(antarctica) == CountryRow(3, "ATA", "Antarctica", 2)
    assert country_row(gadm_record(CONTINENT="Asia", COUNTRY="China", UID=4)) is None
