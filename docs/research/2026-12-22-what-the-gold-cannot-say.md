# What the gold standard cannot say (2026-12-22)

The gold standard of eight reference cities (ADR-0270, #3175) recorded 1,563 facts that no field of the model
takes. This report reads every one of them, says what each would mean to a traveller, and settles which of them
the model is asked to hold (#3373). It also settles what the eight cities left open about the gold's own form,
before the next 29 cities are written in it.

**Data:** the gold of Bali, Berlin, Bobo-Dioulasso, Cairo, the Cusco region, Kyoto, Rome and Sydney as of
`ad219fa15`: 2,008 files, 91 of them works. The catalogue was not read, save for the count of attributed makers.
The eight largest classes were sorted by cause, one reader a fact; the sorting is that reader's judgement.

## Summary

- **The count says what an annotator wrote down, not what is missing.** The largest class, designations with 296
  facts, is 175 entries of protected-building registers, all but two of them in Berlin and Sydney. Rome and Kyoto
  are as full of protected buildings and have none.
- **One lack spoils a day.** A part of an open place can be shut: the inside of the Pyramid of Menkaure, the bridge to
  the first of Sydney's Three Sisters, the inner courts of Bali's temples. It is 80 facts, and 70 of them change what
  a traveller does on the day. The model gains it (#3378).
- **One lack shows a guess as a fact.** 46 facts hold a maker by attribution. The catalogue's runs drop that word:
  18 works and one temple name a doubted maker as certain, Goya's *Colossus* among them (#3377).
- **The largest lack of the lists is a city's own food and customs.** Cairo's list has no koshari and Rome's no
  gelato, since the dish belongs to a country; 82 facts. With them go the first dates of feasts, dishes and crafts,
  and what is met "anywhere in the city". All three are asked in #1676, which gives such records a model.
- **One fact in seven was no lack.** For 225 of them a field was there already, or a rule of the gold was unclear.
  They are now written in their fields, and 1,338 facts are left.

## The verdicts

`Facts` and `subjects` are counted as the cities recorded them. A *source* is one the catalogue reads today.

| class | facts | subjects | verdict | a place that shows it | what a traveller loses | can a source fill it |
| --- | --- | --- | --- | --- | --- | --- |
| designation | 296 | 282 | prose; food and craft labels (25) are asked in #1677 | Berlin's Rotes Rathaus, protected since 1979 | nothing: that it is old and kept, they see. A label tells which porchetta to buy | registers could; not asked |
| founding | 265 | 263 | the model has it: `founded`, `stood`, `use`; the rest is prose | Heliopolis, laid out in 1905; the Hotel Adlon of 1907 and 1997 | the age of a quarter; that the "emperor's hotel" is of 1997 | Wikidata's inception, in part |
| first-date | 142 | 142 | the model gains it, #1676 | the Infiorata of Genzano, first laid in 1778 or 1782 | how old the feast is, on its card | Wikidata, for festivals |
| part-state | 137 | 131 | the model gains the state of a part, #3378 and #2134; a part long gone is prose | the Pyramid of Menkaure, shut inside since September 2026 | they pay for, or walk to, the part that is shut | hardly: a curator writes it |
| bounded-date | 128 | 123 | no lack | Sacsayhuamán, between 1438 and 1527 | nothing: the range is what the source says | already read |
| uncertain | 121 | 120 | a doubted maker: #3377; the rest is prose | Trajan's Market, given to Apollodorus | a guess told as a fact | Wikidata's qualifier says "attributed to" |
| belongs-elsewhere | 107 | 106 | a rule of the lists, #1676 and #1677 | koshari in Cairo | the dish is missing where they look for it | the survey names them |
| one-of-many-places | 104 | 104 | the model gains it, #1676 | a tea ceremony in Kyoto | a card with no door: where do I go for it | the guides name some places |
| field-scope | 98 | 93 | works' dates (41): the model has them, and their range is #3354; built or used natural ground (39): the gold has it | the Pietà of 1498–1499; the rock pool of Bilgola Beach | the first line of a museum's label | Wikidata |
| reused-part | 90 | 88 | prose; a part guides send people to has its own file | the Roman obelisk on the Fountain of the Four Rivers | a story | no |
| person-tie | 19 | 19 | the model has it (ADR-0280, #3349); the gold's field follows | the Blanco Renaissance Museum in Bali, where the painter lived until 1999 | whose house it was | Wikidata and Open Plaques |
| no-kind | 12 | 12 | prose; a kind is added by a survey's finding | Explora, a children's museum in Rome | the filter does not find it | — |
| moving-season | 10 | 10 | the model gains it, #2633 | Ramadan nights; Galungan, every 210 days | they come in the wrong month, or to a closed temple | it can be computed |
| lost-original | 7 | 7 | the model gains it, #2134 | the Dying Gaul, after a lost bronze | that they look at a copy | Wikidata, in part |
| owner | 7 | 7 | prose | the Wind God and Thunder God of Kennin-ji, kept in a museum | nothing, once `held_at` is right | — |
| many-hands | 7 | 7 | prose | the 1,001 Kannon of Sanjūsangen-dō | nothing | — |
| extraterritorial | 5 | 5 | prose | St John Lateran | nothing | — |
| seasonal-relation | 4 | 4 | prose; `season_rule` tells it | the papal audience, in the square or in the hall | the wrong door, if the text does not say | — |
| institution-away | 2 | 2 | prose: the note of the `closure` | the Komische Oper, at the Schillertheater | the wrong theatre, if the text does not say | — |
| vocabulary | 2 | 2 | prose | the Apollo Belvedere: statue or sculpture | nothing | — |

No verdict of "asked" rests on a count alone: `first-date` is asked because one field, a beginning with what it
marks, serves 109 of its facts, and `person-tie` with 19 because the model already keeps it.

## Classes that held several causes

**`founding`, 265 facts.** 95 tell of an institution that moved. The file is of its present house, so the earlier
one is prose, and its own beginning is `founded`. 65 tell when a quarter or a town began, and 31 of an institution
older than its house: `founded` again, where a page dates a founding and not a first mention. 26 tell of a building
rebuilt on its own ground, which ADR-0217 already calls the same place: `stood` has a gap between its two periods.
The guideline said so of churches alone. 27 say what the ground was before, 9 give a former name, which is a dated
`alias`, 8 a change of rank, and 4 were openings or a park's own gazettal.

**`part-state`, 137 facts.** 44 parts are shut now, 12 are never shown, 9 open in some months, 6 are for
worshippers alone, and 5 are under works or damaged. These 76 are the lack, and a closed bridge on the Six Foot
Track, filed elsewhere, joins them. So do 3 of the 41 parts that are gone, since guides still send people there: the
cafes on the cliff of Bingin were pulled down in July 2025. The other 38 are history, as are 12 parts that were shut
and are open again, 5 with a use of their own, and 3 older than the house round them.

**`field-scope`, 98 facts.** 41 are the date of a work, which the catalogue holds and the gold's fields lacked. 39
are what was built on a beach or a headland, or what it was used for: all are Sydney's, and the fields take them. 18
are odds and ends.

**`uncertain`, 121 facts.** 46 are doubted makers, 24 where a dish or a feast began, 19 a founding by tradition, and
32 stories, datings and find spots. The gold wrote a doubted maker two ways, into `maker` with a note or not at all;
it is now never in `maker`.

## Asked of the model

| what | issue |
| --- | --- |
| a closure or a season that names the part it holds for | #3378 |
| an access rule for a part, and a copy whose original is lost | #2134 |
| an attributed maker shown as attributed | #3377 |
| the beginning of a feast, a dish or a craft; places "among others"; a country's dish in a city's list | #1676, #1677 |
| a feast by a calendar that wanders | #2633 |
| the range of a work's years | #3354 |

The catalogue holds the founding of an institution, and its curator dates it on an art museum's card alone. A
quarter's founding is therefore in the gold and in nothing the catalogue shows. No issue is asked for it: 65 facts,
43 of them Sydney's suburbs, and no traveller's choice rests on one.

## The gold's own form

- **A route's stops are not inside the route.** The comparison took every place in Ubud to stand in the drive that
  stops at Ubud, and the pyramid of Djoser in the day trip that stops at Saqqara. It expected this of 77 places,
  each for one route, and would have called a right catalogue wrong at each. It no longer does.
- **A survey line wider than one place** is written as the place its sights send a traveller to, and the notes say
  what else the name covers.
- **Fields nobody filled.** Seven strict fields stand in no file or in one: `hidden_in`, `held_in`, `replaced_by`,
  `replica_of`, `danger`, `claimed_by`, `copy_of`. They cost an annotator nothing, since a city declares only what
  it wrote, so they stay for the city that needs them: a disputed territory, a site in danger.
- **Written twice.** A gap stood in its subject's file and in a register beside it. The register is gone, and the
  table is computed from the files (#3379).
- **Iconic works.** 82 of the 91 works are iconic. That is what a survey names, not a rule applied too freely: a
  survey of a city lists the works people travel for.
- **What is recorded from now on.** Each class has a verdict in `gap-classes.yaml`. The facts of an `asked` class are
  all recorded, since the model weighs their number. A fact of a `prose` class goes to the notes. Those the eight
  cities recorded stay, as what the verdicts rest on.

## What changed in the eight cities

617 of the 2,008 files changed.

- **`founded` is a field of the gold**, written for 140 subjects: Heliopolis in 1905, Berlin's Gemäldegalerie in 1830,
  Sydney's Parramatta on 2 November 1788. The comparison takes it as acceptable, so it is no error where the catalogue
  has another year or none.
- **Nine buildings hold the one that stood before them**, as two periods of `stood`: the Hotel Adlon of 1907, the
  wooden Pyrmont Bridge of 1858, St Mary's Cathedral in Sydney from 1821 to the fire of 1865.
- **Some fifty starts were a reign's last year** and are now a year inside it, or its century: the Villa of the
  Quintilii about 128 and not in 138, the Royal Carriages Museum's stables about 1871 and not 1879.
- **Eight makers held by attribution alone left `maker`**, Thutmose of the bust of Nefertiti among them.
- **What was built on a beach or a headland** is its `construction` or its `use`: 39 facts of Sydney.
- **The classes are settled anew.** `founding` and `bounded-date` are gone. `attributed-maker`, `work-date`,
  `product-label`, `history` and `origin` take what the mixed classes held, so that the count of a class is the count
  of one lack.

## Limits

- One reader sorted each fact, and nobody sorted them a second time.
- Four of the eight cities were written before some of the classes existed, and were read back for `part-state` and
  `person-tie` only.
- Whether a source can fill a field was judged from the sources the catalogue reads, not measured.
