# Cuts of the real dumps

Each builder of a public dump is tested on a small cut of its real raw format (#2077): the file as the host
wrote it, with only the rows of a few named places kept. The real reader reads a cut, its compression and checksum included,
and a spec compares the rows the build writes with the expected rows committed beside it
(`<builder>.expected.json`). A cut checks the code on real input as it was cut. Whether a source has changed its
format since is not what a cut can tell.

Every cut is made by `backend/src/scripts/cutDump.ts` from the local copies in `DUMPS_DIR`, and only from there,
as the manifest `cuts.json` says: the dump file each cut is made from, the directory it goes in, and the rows it
keeps, those that start with one of its `starts` or hold one of its `holds`, as plain text; a cut of the Wikidata
entities dump names its `items` instead, and keeps the lines of those entities. A month of page views has no
statements, and every line of it is a row. A cut is compressed as its dump is, gzip or bzip2. A cut changes only
when the manifest changes and the cut is made again (`DUMPS_DIR=… npx tsx src/scripts/cutDump.ts`, in `backend/`).
The pull request that changes one says why, and changes the expected rows with it.

| Cut | From | Keeps | Licence |
|---|---|---|---|
| `wikivoyage/enwikivoyage-20261201-*.sql.gz`, `wikivoyage/dewikivoyage-20261201-*.sql.gz` | English and German Wikivoyage's `wbc_entity_usage` and `page` tables of 2026-12-01 | the usage rows of the Roman Baths (Q2540426) and the Arles Amphitheatre (Q181189), and the rows of the pages that use them | CC BY-SA 4.0, Wikivoyage contributors |
| `wikivoyage/eswikivoyage-20261201-*.sql.gz` | Spanish Wikivoyage's two tables of 2026-12-01 | the tables' definitions and no row, read as every edition with no cut of its own | CC BY-SA 4.0, Wikivoyage contributors |
| `wikipedia/enwiki-20261201-*.sql.gz`, `wikipedia/dewiki-20261201-*.sql.gz` | English and German Wikipedia's `redirect` and `page` tables of 2026-12-01 | the redirects to Wanderer above the Sea of Fog (Q311243), and the pages of those redirects and of the two articles | CC BY-SA 4.0, Wikipedia contributors |
| `wikidata/wikidata-20261207-all.json.gz` | Wikidata's entities dump of 2026-12-07 | the Ancient City of Aleppo (Q4115349), Cologne Cathedral (Q4176), the Roman Baths (Q2540426) and the Arles Amphitheatre (Q181189), the classes they are an instance of, and the properties P17, P31, P279, P625 and P757, whose datatypes tell the build an item from a string | CC0, Wikidata |
| `wikipedia/lbwiki_content-20261220-00000.json.bz2` | Luxembourgish Wikipedia's search index of 2026-12-20 | the two lines of each of five pages: the castles of La Celle Saint-Cloud (Q2969538) and Kockelscheuer (Q13104962), Jean-Pierre Pescatore (Q3169635), Bonaventure Dutreux-Boch (Q16439114), and a redirect with a line of its own | CC BY-SA 4.0, Wikipedia contributors |
| `commons/commonswiki_file-20261220-00000.json.bz2` | the first file of the search index of Wikimedia Commons' files of 2026-12-20 | the two lines of each of eight pages: the cathedral of Larnaca, the New Synagogue in Berlin, the Grand Mosque of Mecca, the plaque of Ernst Moro in Heidelberg, a street sign in Nantes, a house in Maastricht, a map in PDF, and a redirect with a line of its own | CC BY-SA 4.0, Wikimedia Commons contributors; the statements CC0 |
| `readership/pageviews-202611-user.bz2` | Wikimedia's user page views of November 2026 (`pageview_complete`), 315,584,873 lines | the lines of the English and German articles of the four places of the Wikidata cut, and of six redirects to them | CC0, Wikimedia Foundation |
| `wikidata/wikidatawiki-20261201-*.sql.gz` | Wikidata's `redirect` and `page` tables of 2026-12-01 | the five redirects to the four places of the Wikidata cut, items merged into them, and the pages those redirects are | CC0, Wikidata |
| `osm/planet-current-20261213.osm.pbf` | the current planet as kept on 2026-12-13, made with `osmium getid -r <planet> r3371341 w500279537 r2617911 n13342469527 w4532022 -o <cut>` and not by `cutDump.ts`, since PBF has no lines | Cologne Cathedral (w4532022), the Roman Baths (r2617911) and the King's and Queen's Baths (w500279537), the Arles Amphitheatre (r3371341) and the Ancient City of Aleppo (n13342469527), with every node and member they are drawn from | ODbL 1.0, © OpenStreetMap contributors |
| `osm/around-markers-20261222.geojsonseq` | the current planet as kept on 2026-12-22, cut around the markers of famous people with `osmium extract`, written with `osmium export` (`MARKER_EXPORT` in `layerMarkers.ts`), and not by `cutDump.ts` | around twenty-six plaques, the buildings within 8 m, every point with a house number that stands at one of those or within 12 m, the buildings beside those points and the named ways within 45 m, each with the tags an address is read from (`lifeMarkers/address.test.ts`) | ODbL 1.0, © OpenStreetMap contributors |

GADM may not be redistributed, so no cut of it is ever committed: its builder's spec keeps a fixture of its own.
