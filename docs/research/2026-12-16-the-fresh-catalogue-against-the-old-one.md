# 2026-12-16 — The fresh catalogue against the old one

The question (#2130): the catalogue was rebuilt from the schema files and refilled by every
source's run (#2129). The development stack switched to it on 2026-12-15. Before the old
database goes, what does the fresh catalogue hold differently, and why? Each difference is
either intended by the model, a curator decision that was not carried over, a defect of the
fresh build, or an error of the old catalogue.

## Method

Both databases were read only (`default_transaction_read_only`) on 2026-12-15 and 2026-12-16:

- the **old** catalogue, the development database before the switch, migrations up to 324,
  served read only beside the stack;
- the **fresh** one, the development database after the switch, with migration 325 applied.

Most reads compose the backend's own predicates (`membershipAdmittedSql`, `kindRecordSql`,
`placeOfferedSql` in `backend/src/db/membership.ts`), so both sides are read by the rule the
product reads them by. A source's record is matched across the two by its source and the id that
source knows the place by (`source_id`, `external_id`). Neither side has a duplicate of that key.

The old catalogue's last runs were on 2026-12-10, and the fresh one's on 2026-12-15. Both read the
same copies, except two. They read the same Wikidata entities (2026-12-07), the same English
Wikipedia category links (52,865,440 rows in both), the same Wikivoyage usage (2026-12-01) and the
same Wikipedia readership: the readers of the twelve months to 2026-11 are equal item for item.
The OpenStreetMap planet is a week apart (2026-12-07 against 2026-12-14). The UNESCO dataset is
2026-12-10 against 2026-12-15.

## Result

### Places a kind admits

A place is counted when a kind admits it, whether or not a curator has passed its arrival. The
fresh catalogue was opened with the curators' gate off, so its offered counts are not comparable
with the old ones (Places of worship: 1,114 offered in the old, 8,474 in the fresh).

| Kind | Old | Fresh | Kept | Lost | Gained |
|---|---:|---:|---:|---:|---:|
| World Heritage Sites | 1,275 | 1,276 | 1,274 | 1 | 2 |
| Art Museums | 177 | 178 | 177 | 0 | 1 |
| Public art | 606 | 578 | 577 | 29 | 1 |
| Places of worship | 8,723 | 8,474 | 8,464 | 259 | 10 |
| Archaeology | 2,479 | 2,389 | 2,387 | 92 | 2 |
| Monuments & memorials | 1,197 | 1,275 | 1,154 | 43 | 121 |
| Towers | 524 | 513 | 513 | 11 | 0 |
| Bridges & engineering marvels | 1,343 | 1,317 | 1,314 | 29 | 3 |
| Squares & streets | 1,768 | 1,728 | 1,713 | 55 | 15 |

*Lost* counts the old catalogue's admitted records that the fresh one does not admit: 519. Of
those, 514 are absent from the fresh catalogue (the next section). The fresh run holds the other
5 and refuses them: the Colossus of Barletta in Public art, and four museums that Archaeology's
door for museums no longer admits (the Uffizi, the Bargello, the National Gallery of Art and the
National Historical Museum). Each of the four stays in Art Museums or holds its works there.

By country of the base layer, the fresh catalogue admits 16,979 places against 17,436. The loss is
spread evenly: 1 % to 5 % in each of the 195 countries, the largest being the United States (−38)
and Italy (−36). No country lost a share of its own, and both catalogues hold the same 3,831
regions of the base layer.

### Why the lost were lost: no place is held in a fresh build

The fresh catalogue does not hold 514 records that the old one admitted. The old catalogue kept
most of them by a rule that has nothing to hold on a fresh database.

The world and surroundings tiers let a place the last run admitted stay while it reaches 0.8 of a
bar (`stayShare`, `stayReadersShare`, `stayEditionsShare` in
`backend/src/services/sync/places/admissionRegister.ts`; `worldStanding` in `worldBars.ts`;
ADR-0175, ADR-0187). That hysteresis keeps the set from churning between runs. A fresh build has held
nothing, so every place enters by the full bar, and the places that stood between 0.8 and 1.0 of
it are out. Named cases:

- **Stabiae** has 33 Wikipedia editions. Archaeology's world bar is 34 editions, the same in both
  runs. The old catalogue held it at 0.8 of the bar.
- **Brodsky Synagogue** (Odesa) and the **Armenian Cathedral of St. John the Baptist** have 9,759
  and 9,813 readers in the year, equal in both databases. They are admitted by a guide's mark
  against the readers' bar for a guided place: 10,038 in the old run and 9,825 in the fresh one.
  Both are just under it, and the old catalogue held them at 0.8.

What the old records said of themselves (`admission_code`) agrees:

| How the old catalogue held the lost record | Records |
|---|---:|
| The surroundings tier's stay (`stays-surroundings`) | 248 |
| Admitted by the surroundings tier (`admitted-surroundings`) | 144 |
| A guide's mark (`admitted-by-a-mark`) | 59 |
| No code: the world tier, which writes none (Stabiae) | 55 |
| An OpenStreetMap site, a held work, a category | 8 |

The 144 admitted by the surroundings tier were not traced one by one. That tier reads each place
against the places near it, so a neighbourhood that lost its held places moves the reference
the rest are read against.

Two smaller causes are inside those groups:

- **No ruin on the map.** The fresh run refuses Lamanai as `no-ruin: objects 0`: no OpenStreetMap
  object carries it. The old runs wrote no change for it at all, so it stood as the curator had
  published it.
- **No dedication read from a lead.** The fresh build ran without the language models' keys (see
  *A gap in the fresh build*). 5 of the lost (1 Public art record, 4 Monuments & memorials
  records) had their dedication read from their article's lead in the old catalogue.

40 of the lost had been published by a curator: Stabiae, the Rostra, the Forum Nervae, Lamanai,
Hippos, Alalakh, Donatello's equestrian statue of Gattamelata and the Bridge Vittorio
Emanuele II among them. A curator's publishing is not carried (#2458's goal), and these places
are under today's bars as everything else is. When a run that holds them reads them again, they
can stay. A fresh build cannot. **Intended by the model**, with a consequence worth knowing: a
rebuild is not where a running catalogue is. It sits a few per cent lower, by exactly the places
the hysteresis keeps.

### Monuments the old catalogue refused

The fresh catalogue admits 155 records the old one did not, and 121 of them are Monuments &
memorials. They are real monuments: the Statue of Hachikō, the Cristo Redentore, *Kindred
Spirits*, the Floralis Genérica, Trafalgar Square, Heroes' Square. 119 of them hold another kind
as well (Public art 81, Towers 13, Bridges 12, Squares 8, Archaeology 5), which the old catalogue
held too. Only the Monuments record is new. The fresh catalogue now offers
309 places in both Public art and Monuments, against 239 in the old.

The old catalogue refused them as `no-class`. The Statue of Hachikō and *Kindred Spirits* were
refused in each of its 17 Monuments runs from 2026-12-01 to 2026-12-10, and *Kindred Spirits*
held its memorials-category dedication all that time. The fresh first run admits them.
Wikidata's statements, the English Wikipedia category links and the rule's code (`MONUMENTS_RULE` in `publicArt/kindRules.ts`,
the category filing of #2171 in `publicArt/pipeline.ts`) are the same on both sides. **The
cause was not traced.** Inputs and code being equal, it is a state the old catalogue held, read
by the shared pass of Public art and Monuments, and that state is gone. The fresh verdict is the
right one, so this is **an error of the old catalogue**.

### A gap in the fresh build

**The build ran without the language models.** The fresh database holds no model call
(`ai_usage_log`) and no lead reading (`workbench.lead_dedication_readings`). The old one holds
6,625 readings. The build takes a model's key only from the environment of the command that
starts it (`scripts/project-build/stack.mjs`), and that environment had none. So the seventh step
of the commemoration reading (`places/leadDedication.ts`, ADR-0201) read nothing, and the 179
dedications the old catalogue had read from a lead are missing. The development backend holds
both keys, so the next Public art and Monuments runs from the admin panel read the leads again. A release build needs
the keys in its environment.

### Two World Heritage arrivals a curator had refused

The two World Heritage records gained are the Burgess Shale (UNESCO 133) and the Château de
Chambord (161). Both are now part of larger sites, the Canadian Rocky Mountain Parks (304) and the
Loire Valley (933). Both arrived in the old catalogue as new places, and a curator refused
them on 2026-11-29 ("kept out by a curator"). The fresh catalogue admits them, held pending, so
no reader is shown them. They are a curator's question again. **A curator decision not carried**
(#2458's goal), which the curator answers once more.

### One defect of the fresh build

**The Routes of Santiago de Compostela in France** (UNESCO 868) is missing. The UNESCO dataset now
sends it with no point and no component, the run filters such a record (`no-coordinate`,
`UnplaceableRecord`, #1814), and the old catalogue held it only from earlier data. It is the one
World Heritage site the rebuild lost, filed as #3068. The sites held go from 1,277 to 1,276: the old
count includes the two refused sites of the section above.

### Shapes and parts of World Heritage sites

| | Old | Fresh |
|---|---:|---:|
| Sites held (the old catalogue's two refused ones included) | 1,277 | 1,276 |
| Of shape none / area / point / line | 486 / 447 / 342 / 2 | 486 / 449 / 339 / 2 |
| Parts (`experience_parts`) | 5,671 | 5,677 |

- **Four sites became points.** Butrint, Volubilis and Sarazm hold the same OpenStreetMap
  outline in both catalogues. In the old one the site held no point, and kept the area it had
  arrived as. In the fresh one the run wrote UNESCO's point, which lies 1,084 m (Butrint), 3.4 km
  (Volubilis) and 8.9 km (Sarazm) from the outline. That is beyond the kilometre within which an
  outline is the place's (`outline_reaches_place()`, ADR-0207), and the shape rule now reads a
  place as it stands, never by the order its rows arrived in (`shape_rule()`, ADR-0255). So the
  site is a point. **Intended by the model**: UNESCO's point and the outline disagree, and the
  disagreement is the sources'. The Ruins of León Viejo held their outline through their
  Archaeology record, one of the lost (§ above), and lost it with the record.
- **Seven sites went from a point to an area**: Geghard, Nemrut Dağ, Siena, Jelling, Matera,
  the Trinity Lavra and São Luís. **Intended by the model**, by the same rule read the other way:
  - Geghard and Jelling held an outline that lies on their point (0 m and 28 m away), and stayed
    points in the old catalogue only because the point had arrived first. Nemrut Dağ holds an
    outline too. The fresh catalogue holds no point for these three beside it, so the outline
    makes each an area.
  - Siena, Matera, São Luís and the Trinity Lavra hold no outline. Each took a part the old
    catalogue did not hold. Siena, Matera and São Luís took theirs by a Wikidata part-of
    statement (#2125): Siena Cathedral is a part of the Historic Centre of Siena. The Trinity
    Lavra took its Old Katholikon by a curator's record. A place whose parts lie
    together is an area its parts draw (`parts_shape()`, ADR-0255).
- These flows account for the table exactly: areas 447 − 4 + 7 − 1 (the Routes of Santiago,
  an area) = 449, and points 342 + 4 − 7 = 339. No other site changed shape.
- **The outline checks are no rebuild regression.** `outline-away-from-its-place` lists 109 in
  the old catalogue and 105 in the fresh one. `outline-over-the-inscribed-area` lists 21 in both.
- **Western Tien-Shan** holds 23 parts in the old catalogue and 11 in the fresh one. UNESCO
  renumbered its components from 13 lines to 11. The old catalogue kept the 12 lines no longer
  listed, marked missing, each still a part beside the place the new line made. A reader saw 13
  parts in the old catalogue (`whole_leaves.offered`), two of them places the list no longer
  names, and sees 11 in the fresh one. Champagne (23 against 14) and the Rock Art of Alta (10
  against 5) are the same case. **An error of the old catalogue**. A later renumbering would leave the same kind of
  duplicate places in the fresh one, since a run finds a component by its line's number.

### Works

Museums hold 1,414 works today in the fresh catalogue against 1,584 in the old one. 166 of the
difference are the works of the 44 museums the old catalogue held as refused records, which a
fresh build does not keep. The admitted museums hold 1,418 works in the old catalogue and 1,414
in the fresh one.

### The named places, field by field

| Place | What differs |
|---|---|
| Seville | The cathedral is the World Heritage site's part `383bis-001` in both, with its Places of worship record. The fresh catalogue names it as the list line does, *Catedral de Sevilla*; the old one named it *Seville Cathedral*. Plaza Nueva is offered in the fresh catalogue (gate off). |
| Kyoto | Kyoto Tower is the same. Hōkō-ji is offered (gate off). |
| The Danube Limes | The same. |
| Khajuraho | Both catalogues hold the World Heritage site, of shape none, and a second place, a point, for the Places of worship record of the same item (Q167298). The fresh catalogue names the second one apart, *Khajuraho Group of Monuments (India)*. Both are one place on the ground, in both catalogues: a pair a curator answers. |
| *Maman* | The same: Public art. The old catalogue also kept Monuments & memorials' refusal of it (`no-class`), which a fresh build does not keep. |
| Messene | A point in the old catalogue, an area by its outline in the fresh one. The old point (37.05, 22.00) is a rounded coordinate, 15 km from the outline, which holds the ancient city, so the old catalogue kept the outline as another object's. The fresh one holds no point beside the outline. **Intended by the model**, and right on the ground. |
| The Struve Arc | The same. |
| Museum Island | The same. |

### What was not carried

These were not carried, by #2458's goal: 4,897 records a curator published, 626 merged places,
111 answered near pairs, 7,238 curation-log rows and 19 visits. The fresh catalogue holds 4
records a curator has published since, 5 merges, 103 answered near pairs and 3 curator part
records. The accounts were carried.

## What this does not show

- The 144 records lost from the surroundings tier were not traced one by one. They are read as
  the neighbourhood effect of the stay, not proven to be.
- Why the old catalogue refused the 121 monuments was not found.
- The comparison reads the base layer only. The other world views were rebuilt from the same
  regions and were not compared.
- The gate was off in the fresh catalogue, so nothing here says what a curator will publish.
