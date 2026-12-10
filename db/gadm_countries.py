"""What GADM reads each leaf of the base layer as: its country under GADM's point of view (#2135).

No division stores a country. A country is a row of the registry (`countries`),
and a base-layer leaf's country is an attribution under a point of view
(`attributions`, `db/init/13-countries.sql`); this module is GADM's reading,
the one point of view until the canon brings its own (ADR-0232 decision 5).

A GADM row names its country by code: `GID_0`, the ISO 3166-1 alpha-3 code of
every country ISO lists, and GADM's own for the rest. A leaf of a base-layer
world view reads the codes of every GADM row under the divisions it holds
(`codes_under`), so no name in the tree is read and no division above it is:
Sydney reads `AUS` though the load merged GADM's continent Australia with the
country, a town of Victoria named Denmark reads `AUS`, and Jersey reads `JEY`
under the United Kingdom.

Each code is then read as a key of the registry (`reading_of`): an ISO code as
its alpha-2 entry, `JEY` as `JE` and never `GB`; GADM's own codes as GADM 4.1
files each one in its `COUNTRY` or `SOVEREIGN` column, `Z03` (Aksai Chin) as
China's and `Z01` (Jammu and Kashmir) as India's, `XAD` (Akrotiri and Dhekelia)
as the United Kingdom's; and a unit GADM files as a country with no state behind
it as no country, for several holders: the Caspian Sea (#2938), the Paracel and
Spratly Islands. A leaf takes the one reading of its codes (`leaf_readings`):
India's Arunachal Pradesh holds rows of `IND` and of GADM's `Z07` and reads
India; Polynesia's France, a leaf over French Polynesia and Wallis and Futuna,
reads none.

What is decided here needs no database and no GeoPackage, so the loader's test
lane reads it; `init-db.py` reads the tree, the rows and the leaves, and writes
the answer.
"""

from collections.abc import Iterable, Mapping
from typing import NamedTuple


class CountryRow(NamedTuple):
    """One GADM row's country code: its `UID` and its `GID_0`."""

    uid: int
    code: str


def codes_under(
    parents: Mapping[int, int | None], uids: Mapping[int, int], rows: Iterable[CountryRow]
) -> dict[int, set[str]]:
    """The `GID_0` codes of the GADM rows under each division: its own polygon's and every one below.

    `parents` is each division's parent, `uids` each leaf division by the GADM
    `UID` of the row whose polygon it is. A row whose `UID` is no division's
    (the second of two rows one name path holds, #681) says nothing.
    """
    under: dict[int, set[str]] = {}
    for row in rows:
        node = uids.get(row.uid)
        seen: set[int] = set()
        while node is not None and node not in seen:
            seen.add(node)
            under.setdefault(node, set()).add(row.code)
            node = parents.get(node)
    return under


#: ISO 3166-1 as alpha-2 and alpha-3 pairs, as the Debian iso-codes package (4.20) lists them: how an
#: ISO `GID_0` is read as the registry's key, which is the entry's alpha-2 code.
_ISO_3166_1 = """
ADAND AEARE AFAFG AGATG AIAIA ALALB AMARM AOAGO AQATA ARARG ASASM ATAUT AUAUS AWABW AXALA AZAZE
BABIH BBBRB BDBGD BEBEL BFBFA BGBGR BHBHR BIBDI BJBEN BLBLM BMBMU BNBRN BOBOL BQBES BRBRA BSBHS
BTBTN BVBVT BWBWA BYBLR BZBLZ CACAN CCCCK CDCOD CFCAF CGCOG CHCHE CICIV CKCOK CLCHL CMCMR CNCHN
COCOL CRCRI CUCUB CVCPV CWCUW CXCXR CYCYP CZCZE DEDEU DJDJI DKDNK DMDMA DODOM DZDZA ECECU EEEST
EGEGY EHESH ERERI ESESP ETETH FIFIN FJFJI FKFLK FMFSM FOFRO FRFRA GAGAB GBGBR GDGRD GEGEO GFGUF
GGGGY GHGHA GIGIB GLGRL GMGMB GNGIN GPGLP GQGNQ GRGRC GSSGS GTGTM GUGUM GWGNB GYGUY HKHKG HMHMD
HNHND HRHRV HTHTI HUHUN IDIDN IEIRL ILISR IMIMN ININD IOIOT IQIRQ IRIRN ISISL ITITA JEJEY JMJAM
JOJOR JPJPN KEKEN KGKGZ KHKHM KIKIR KMCOM KNKNA KPPRK KRKOR KWKWT KYCYM KZKAZ LALAO LBLBN LCLCA
LILIE LKLKA LRLBR LSLSO LTLTU LULUX LVLVA LYLBY MAMAR MCMCO MDMDA MEMNE MFMAF MGMDG MHMHL MKMKD
MLMLI MMMMR MNMNG MOMAC MPMNP MQMTQ MRMRT MSMSR MTMLT MUMUS MVMDV MWMWI MXMEX MYMYS MZMOZ NANAM
NCNCL NENER NFNFK NGNGA NINIC NLNLD NONOR NPNPL NRNRU NUNIU NZNZL OMOMN PAPAN PEPER PFPYF PGPNG
PHPHL PKPAK PLPOL PMSPM PNPCN PRPRI PSPSE PTPRT PWPLW PYPRY QAQAT REREU ROROU RSSRB RURUS RWRWA
SASAU SBSLB SCSYC SDSDN SESWE SGSGP SHSHN SISVN SJSJM SKSVK SLSLE SMSMR SNSEN SOSOM SRSUR SSSSD
STSTP SVSLV SXSXM SYSYR SZSWZ TCTCA TDTCD TFATF TGTGO THTHA TJTJK TKTKL TLTLS TMTKM TNTUN TOTON
TRTUR TTTTO TVTUV TWTWN TZTZA UAUKR UGUGA UMUMI USUSA UYURY UZUZB VAVAT VCVCT VEVEN VGVGB VIVIR
VNVNM VUVUT WFWLF WSWSM YEYEM YTMYT ZAZAF ZMZMB ZWZWE
"""
ALPHA2_OF_ALPHA3 = {pair[2:]: pair[:2] for pair in _ISO_3166_1.split()}

#: GADM 4.1's codes for the units ISO 3166-1 does not list, read as GADM files each one: under the
#: state its `COUNTRY` column names (the Z codes), or its `SOVEREIGN` (Akrotiri and Dhekelia, the
#: United Kingdom's; Clipperton Island, France's); Kosovo and Northern Cyprus as the registry's
#: own keys for them.
GADM_OWN_CODES = {
    "Z01": "IN",  # Jammu and Kashmir
    "Z02": "CN",  # Shaksgam Valley
    "Z03": "CN",  # Aksai Chin
    "Z04": "IN",  # Kaurik
    "Z05": "IN",  # Lapthal
    "Z06": "PK",  # Azad Kashmir
    "Z07": "IN",  # Arunachal Pradesh
    "Z08": "CN",  # Pa-li-chia-ssu
    "Z09": "IN",  # Sang
    "XAD": "GB",
    "XCL": "FR",
    "XKO": "XK",
    "ZNC": "x-northern-cyprus",
}

#: GADM 4.1's units filed as a country of their own with no state behind them, and why they have no
#: country: the Caspian Sea, whose shores are five states' (#2938), and the Paracel and Spratly
#: Islands, which several states hold or claim.
GADM_NO_COUNTRY = {"XCA": "several_holders", "XPI": "several_holders", "XSP": "several_holders"}


class Reading(NamedTuple):
    """A leaf's country under GADM's point of view: a registry key, or the reason it has none."""

    key: str | None
    no_country_basis: str | None = None


def reading_of(code: str) -> Reading | None:
    """What GADM's `GID_0` code reads as; None for a code this edition does not hold."""
    key = ALPHA2_OF_ALPHA3.get(code) or GADM_OWN_CODES.get(code)
    if key is not None:
        return Reading(key)
    basis = GADM_NO_COUNTRY.get(code)
    return Reading(None, basis) if basis is not None else None


def leaf_readings(
    leaves: Mapping[int, Iterable[int]], codes: Mapping[int, set[str]]
) -> tuple[dict[int, Reading], dict[int, str]]:
    """Each base-layer leaf's reading, from the codes under the divisions it holds.

    `leaves` is each leaf region's member divisions, `codes` the codes under
    each division (`codes_under`). Returns the leaves whose codes read one
    answer, and why each other leaf reads none: no code, codes that read two
    answers, or a code this edition does not hold.
    """
    read: dict[int, Reading] = {}
    unread: dict[int, str] = {}
    for leaf, members in leaves.items():
        held = sorted({code for member in members for code in codes.get(member, set())})
        unknown = [code for code in held if reading_of(code) is None]
        readings = {reading for reading in map(reading_of, held) if reading is not None}
        if unknown:
            unread[leaf] = "GADM's code reads as no country: " + ", ".join(unknown)
        elif len(readings) == 1:
            read[leaf] = readings.pop()
        else:
            unread[leaf] = "its divisions are of no one country: " + (", ".join(held) or "none")
    return read, unread
