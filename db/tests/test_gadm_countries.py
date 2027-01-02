"""What each base-layer leaf reads as under GADM's point of view (#2135).

A leaf is given as the codes of the country units its divisions lie in, as GADM
4.1 publishes them: Jersey and Greenland are country units of their own, and so
are Aksai Chin (`Z03`) and the Caspian Sea (`XCA`).
"""

from gadm_countries import Reading, leaf_readings, reading_of


def read(**leaves):
    """What leaves read, each given by name with its country units' codes."""
    return leaf_readings(dict(enumerate(leaves.values())))


def test_a_leaf_reads_the_country_its_divisions_lie_in():
    assert read(southern=["ZMB"], matabeleland_north=["ZWE"]) == ({0: Reading("ZM"), 1: Reading("ZW")}, {})


def test_a_territory_reads_its_own_entry_never_the_state_that_governs_it():
    assert read(greenland=["GRL"], england=["GBR"], jersey=["JEY"], heard_island=["HMD"]) == (
        {0: Reading("GL"), 1: Reading("GB"), 2: Reading("JE"), 3: Reading("HM")},
        {},
    )


def test_a_unit_gadm_codes_apart_reads_as_gadm_files_it():
    # Aksai Chin, Z03, which GADM files under China.
    assert read(beijing=["CHN"], aksai_chin=["Z03"]) == ({0: Reading("CN"), 1: Reading("CN")}, {})


def test_a_leaf_over_two_codes_of_one_country_reads_it():
    # India's Arunachal Pradesh holds a district of IND and GADM's own Z07.
    assert read(arunachal_pradesh=["IND", "Z07"]) == ({0: Reading("IN")}, {})


def test_a_unit_gadm_files_with_no_state_behind_it_reads_no_country_for_its_holders():
    # Old Baku's Maiden Tower lies in it, which #2938 owns.
    assert read(caspian_sea=["XCA"]) == ({0: Reading(None, "several_holders")}, {})


def test_a_leaf_over_two_entries_reads_none_and_says_why():
    # Polynesia's France, which the view's depth makes a leaf over two territories.
    assert read(france_in_polynesia=["WLF", "PYF"]) == ({}, {0: "its divisions are of no one country: PYF, WLF"})


def test_a_leaf_with_no_row_or_an_unknown_code_reads_none():
    assert leaf_readings({1: [], 2: ["ZZZ"]}) == (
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
