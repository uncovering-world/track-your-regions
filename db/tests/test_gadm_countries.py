"""What each base-layer leaf reads as under GADM's point of view (#2135).

The tree is cut from the base layer as GADM 4.1 loads it on the development
database: Zambia and Zimbabwe under Africa; Australia's root, where the loader
merged GADM's continent and country of that name, over its states, with a town
of Victoria named Denmark; Denmark over Greenland in North America and the
United Kingdom over Jersey in Europe, each a territory under the state that
governs it; China over Aksai Chin, a unit GADM codes apart (`Z03`); the root
Antarctica over GADM's Antarctica and Heard Island; GADM's Caspian Sea, a
country-level unit with no country behind it; and Polynesia's France over
French Polynesia and Wallis and Futuna, a grouping the view's depth makes a leaf.
"""

from gadm_countries import CountryRow, Reading, codes_under, leaf_readings, reading_of

#: Each division's parent, and in a comment its name.
PARENTS = {
    1: None,  # Africa
    2: 1,  # Zambia
    3: 2,  # Southern
    4: 3,  # Livingstone
    5: 1,  # Zimbabwe
    6: 5,  # Matabeleland North
    7: None,  # Australia, the continent merged with the country
    8: 7,  # New South Wales
    9: 8,  # Sydney
    12: 7,  # Victoria
    13: 12,  # Denmark, a town of Victoria
    14: None,  # North America
    15: 14,  # Denmark, the state over Greenland
    16: 15,  # Greenland
    17: 16,  # Sermersooq
    18: None,  # Europe
    32: 18,  # United Kingdom
    33: 32,  # England
    34: 32,  # Jersey
    23: None,  # Antarctica, the continent
    24: 23,  # Antarctica, GADM's country
    25: 23,  # Australia, over its territory there
    26: 25,  # Heard Island and McDonald Islands
    27: None,  # Asia
    28: 27,  # Caspian Sea
    35: 27,  # China
    36: 35,  # Beijing
    37: 35,  # Aksai Chin
    40: None,  # Oceania
    41: 40,  # Polynesia
    42: 41,  # France
    43: 42,  # French Polynesia
    44: 42,  # Wallis and Futuna
}

#: The leaf divisions by the GADM UID of the row whose polygon each is.
UIDS = {10: 4, 11: 6, 20: 9, 21: 13, 30: 17, 31: 33, 32: 34, 40: 24, 41: 26, 50: 28, 60: 36, 61: 37, 70: 43, 71: 44}

ROWS = [
    CountryRow(10, "ZMB"),
    CountryRow(11, "ZWE"),
    CountryRow(20, "AUS"),
    CountryRow(21, "AUS"),
    CountryRow(30, "GRL"),
    CountryRow(31, "GBR"),
    CountryRow(32, "JEY"),
    CountryRow(40, "ATA"),
    CountryRow(41, "HMD"),
    CountryRow(50, "XCA"),
    CountryRow(60, "CHN"),
    CountryRow(61, "Z03"),
    CountryRow(70, "PYF"),
    CountryRow(71, "WLF"),
    # The second row of a name path whose polygon no division keeps (#681): it says nothing.
    CountryRow(99, "FRA"),
]

CODES = codes_under(PARENTS, UIDS, ROWS)


def read(*leaves):
    """What base-layer leaves read, each holding the one division of its id."""
    return leaf_readings({leaf: [leaf] for leaf in leaves}, CODES)


def test_a_division_holds_the_codes_of_every_row_under_it():
    assert CODES[4] == CODES[3] == CODES[2] == {"ZMB"}
    assert CODES[1] == {"ZMB", "ZWE"}
    assert CODES[32] == {"GBR", "JEY"}
    assert all("FRA" not in codes for codes in CODES.values())


def test_a_leaf_reads_the_country_of_the_rows_under_it():
    assert read(3, 6) == ({3: Reading("ZM"), 6: Reading("ZW")}, {})


def test_a_leaf_under_a_continent_merged_with_its_country_reads_the_country():
    # So the Sydney Tower, in New South Wales, reads Australia, and so does a town named Denmark.
    assert read(8, 13) == ({8: Reading("AU"), 13: Reading("AU")}, {})


def test_a_territory_reads_its_own_entry_never_the_state_above_it():
    assert read(16, 33, 34) == ({16: Reading("GL"), 33: Reading("GB"), 34: Reading("JE")}, {})


def test_antarctica_and_a_claims_territory_read_their_own_entries():
    assert read(24, 26) == ({24: Reading("AQ"), 26: Reading("HM")}, {})


def test_a_unit_gadm_codes_apart_reads_as_gadm_files_it():
    # Aksai Chin, Z03, which GADM files under China.
    assert read(36, 37) == ({36: Reading("CN"), 37: Reading("CN")}, {})


def test_a_unit_gadm_files_with_no_state_behind_it_reads_no_country_for_its_holders():
    # Old Baku's Maiden Tower lies in it, which #2938 owns.
    assert read(28) == ({28: Reading(None, "several_holders")}, {})


def test_a_leaf_over_two_entries_reads_none_and_says_why():
    # Polynesia's France, which the view's depth makes a leaf over two territories.
    assert read(42) == ({}, {42: "its divisions are of no one country: PYF, WLF"})


def test_a_leaf_whose_codes_read_one_country_reads_it():
    # India's Arunachal Pradesh holds GADM's rows of IND and of Z07, which GADM files under India.
    assert leaf_readings({1: [5]}, {5: {"IND", "Z07"}}) == ({1: Reading("IN")}, {})


def test_a_leaf_with_no_row_or_an_unknown_code_reads_none():
    assert leaf_readings({1: [], 2: [5]}, {5: {"ZZZ"}}) == (
        {},
        {1: "its divisions are of no one country: none", 2: "GADM's code reads as no country: ZZZ"},
    )


def test_an_iso_code_reads_as_its_alpha2_entry():
    assert [reading_of(code) for code in ("ZMB", "JEY", "GRL")] == [Reading("ZM"), Reading("JE"), Reading("GL")]


def test_gadms_own_codes_read_as_gadm_files_them():
    # Jammu and Kashmir and Azad Kashmir under the states GADM's COUNTRY column names; Akrotiri and
    # Dhekelia under its SOVEREIGN; Kosovo and Northern Cyprus as the registry's own keys.
    assert [reading_of(code) for code in ("Z01", "Z06", "XAD", "XKO", "ZNC", "XSP")] == [
        Reading("IN"),
        Reading("PK"),
        Reading("GB"),
        Reading("XK"),
        Reading("x-northern-cyprus"),
        Reading(None, "several_holders"),
    ]


def test_every_code_gadm_41_holds_beyond_iso_reads_as_something():
    # GADM 4.1's GID_0 values ISO 3166-1 does not list, read off the GeoPackage itself.
    own = ["XAD", "XCA", "XCL", "XKO", "XPI", "XSP", "ZNC"] + [f"Z0{n}" for n in range(1, 10)]
    assert [code for code in own if reading_of(code) is None] == []
    assert reading_of("ZZZ") is None
