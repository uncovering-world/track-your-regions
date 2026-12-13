# ADR-0256: A national register is read through one connector shape, into a kind's regional tier

**Date:** 2026-12-13
**Status:** Accepted
**Built by:** #1337, #3023

---

## Context

Several parts of the product want a national heritage register, and each would plug one in on its
own:
- the regional tiers of the place kinds, where ADR-0178 decision 3 asks for sources native to a
  region (#861, #862, #881);
- a World Heritage site's parts, for a part's record (#1306, #1272).

Four registers were recorded in Europe before any was adopted, each with its own shape:
- Switzerland's KGS inventory: an INTERLIS dump, keyed to Wikidata by P381;
- Finland's protected sites: a WFS, keyed by P4009;
- France's Mérimée: a CSV, keyed by P380 on 97.5 % of its rows;
- Romania's LMI: read through Wikidata (P1770), since its publisher reserves its content.

The product review of 2026-10-10 asked that the connection be designed once, before the first
register is adopted, so that the first country written does not become the shape every later one
has to fit.

The maintainer decided on 2026-11-16 (#1337):
- the first consumer is a kind's regional tier;
- the shape is tested first on a register outside Europe, where Wikidata is thin (2026-10-30, on
  #1337: Germany has 359,162 places of the live kinds' classes on Wikidata, Senegal 82). The
  register is the one whose terms allow automated reading and reuse, and which then adds the most
  places Wikidata does not hold.

**The survey of 2026-12-13** read the registers of 19 countries in Latin America, the Caribbean and
Africa, under `docs/sources/site-access.md`:

| Register | Access | Terms | Rows | Adds over Wikidata |
|---|---|---|---:|---|
| Brazil, IPHAN's SICG | WFS, GeoJSON | federal open data, Decreto 8.777/2016 | 19,230 | 224 listed immovables with no item within 1 km; ≥ 1,181 listed places not on Wikidata *as listed*; 14,079 archaeological records |
| Mexico, the archaeological zones open to the public | CSV | use allowed with credit | 195 | 52 zones with no item within 1 km (36 within 3 km) |
| Chile, Consejo de Monumentos Nacionales | paged list | no open licence; the 2015 open service answers 404 | — | small |
| Jamaica, JNHT | HTML table, no id, no coordinates | "All Rights Reserved" | 173 | — |
| Peru, the ministry's geoportal | a viewer behind a captcha | none found | — | not measurable |
| Colombia, Argentina, Cuba, South Africa, Morocco, Senegal, Ethiopia, Tunisia, Trinidad and Tobago, Barbados | — | refused to an agent, or unreachable | — | — |
| Kenya, Namibia, Ghana, Nigeria | no list reached | — | — | — |

The two registers that pass the first test are compared on one measure: a row with no Wikidata item
of its kind within 1 km. Brazil's items are those designated or archaeological, and Mexico's are
archaeological sites. The "as listed" figure is a count, not a match: 4,053 listed immovables against
the 2,872 items carrying the designation "listed by IPHAN" (Q45823285), on the premise of one item
per listed place. Brazil is the register both tests pick (`docs/sources/heritage/br-iphan-sicg.md`).
It also shows
what a connector must not do:
- Of its 19,230 rows, 14,079 register archaeological sites: sherd scatters and rock shelters,
  property of the Union, open to no visitor, and protected partly by nobody knowing exactly where
  they are.
- Of its 4,494 listed rows (both listing classes), 377 are movable goods, such as an altarpiece, not places.
- No Wikidata property carries its code, so nothing can be matched by an id.
- Its prose sits under the CC BY-ND text of gov.br, and it has no national page per asset and no
  picture.

## Decision

**1. A register adopted for a kind is a source of that kind's regional tier.** Each (register,
kind) pair is one source row, since a source fills one kind (ADR-0225). It is keyed by the
register's own id, with an id scheme of its own, and every source row of one register shares that
scheme and the register's configuration. A register's record is that source's record of a place in
the kind, a membership with the tier `regional`. Its places pass the kind's gate on arrival, like
every other source's, and the three tiers weigh the same (ADR-0178 decision 4).

**2. The cut is the register's own judgement, read off its rows.** Which protections enter is part
of the register's configuration:
- IPHAN: its listings (*tombamento*);
- Mérimée: *classé*, and *inscrit* only where a kind's own measure asks for it;
- the Wikidata copy of a register: its designation (P1435), or, where the register's code carries
  the class, that class in the code (Romania's LMI, P1770).

The protection and its date are what the cut read, so they are kept where the model keeps what a rule read to admit a membership (`record_rule_reads`, ADR-0225), never in a column of their own on the record or the place. No global signal and no line on Wikipedia
editions enters the cut (ADR-0178 decision 3).

**3. A register's row is normalised to one shape before anything reads it.** The shape:
- **id**: the register's own;
- **names**: one per language the register gives;
- **protection**: its class, its grade where the register ranks grades, and its date;
- **ground**: a point, or an area where the register draws one, written as every source's outline is, into the record's geometries (ADR-0232). The register's municipality or state is not a basis for placing the place: a record with ground is placed by its ground alone (ADR-0252);
- **classification**: the register's own words, which the configuration maps to a kind and a type
  within it (decision 7);
- **national page**: its link, or none;
- **picture**: the file, its credit, and whether the product may draw it. Only a Wikimedia Commons
  file may be drawn (ADR-0043), so a register's own photograph (© picswiss.ch on KGS,
  © Museovirasto on the Finnish register) is never shown;
- **description**: the text and its licence, taken only where the licence allows reuse and
  adaptation. IPHAN's prose (CC BY-ND) and Mérimée's (© Monuments historiques) are not taken;
- **Wikidata item**: the item the register names, or the item that carries the register's id by
  its Wikidata property.

**4. A row finds its place by an id, never by a distance alone.** Where Wikidata has a property for
the register's layer (P380, P381, P1770; P4009 for Finland's RKY areas), a row whose id an item
carries is that item's place, found by its identifiers (ADR-0143, `place_identifiers`). A serial
object claims no item (ADR-0203, as narrowed by ADR-0218 decision 13), so a row whose item a serial
object holds is asked about by the series check (ADR-0218 decision 14) and never joined onto it. An
area or a line with parts is found by its item like any other record. A layer with no property
matches nothing by id. Finland's protected buildings are one: P4009 is the RKY area's id, never a
building's. A row with no such item arrives as a new place,
held at the gate. The existing near-pair question (ADR-0120) asks a curator whether it is the same
as a place standing near it under a similar name. Nothing merges by distance on its own, as no
other source's places do (ADR-0046).

**5. Three access modes, and the publisher's own rules for each.**
- A **dump**: a file the publisher offers, kept as a local copy (the Mérimée CSV, the Mexican CSV).
- A **service**: an OGC WFS or a REST API, read paged at the rate the publisher states, or else
  one request at a time (IPHAN's WFS, the Finnish register).
- A **Wikidata copy**: the register's property and the designations it puts on items, read from
  the Wikidata subset. It is the route for a register whose own site refuses an agent or a program
  (England's National Heritage List, the Dutch Rijksmonumentenregister, Romania's LMI). It brings
  the cut and no place Wikidata lacks.

Each register is read under ADR-0148: its documentation, its licence and its terms. A register is one
country's, and ADR-0101 decision 1 holds for it: a live service is read only while the run stays
under that decision's threshold of 50 requests, with the register's own filter for its cut. IPHAN's
listings are 4,494 rows, a few pages of a WFS, and Finland's protected buildings 2,289. A register
whose read would pass the threshold is read from its dump, or else as its Wikidata copy.

**6. A connector does not make places of records a traveller cannot visit.** A register's movable
goods are not places. An archaeological site record becomes a place only where the register says
the site is open to visitors, as Mexico's zones list does. IPHAN's 14,079 registered sites are not
read: their points stay in the register, which protects them. A site among them that is open to
visitors reaches the catalogue through a source that says so.

**7. Adopting a register is a record and a configuration, not a connector.** A new register needs:
- its record in `docs/sources/heritage/`, by the scorecard (`docs/tech/filling-a-kind.md` § 6);
- its configuration, holding:
  - the access mode and its endpoint, layer, format and paging;
  - the rate the publisher states;
  - the field map to the shape of decision 3;
  - the class map to kinds and types, and the protections that enter (decision 2);
  - which records decision 6 keeps out;
  - the Wikidata property of each layer, or none;
  - the licence and the attribution line the record quotes.

One connector reads every configuration. A register that needs code of its own is a case this ADR
did not foresee, and its slice says why.

**8. The register's record is shown where its facts are.** On a place's card, a curator sees the
register's record: its id, the protection and its date, the national page, and the register's
attribution line, as a source's view is shown today. The same credit goes wherever a reader is
shown a fact the register brought, as the UNESCO description (ADR-0149) and the OpenStreetMap
outline (ADR-0059) carry theirs.

**9. The parts of a World Heritage site come later, through the same shape.** When #1272 or #1306
reads a register for a part's record, it reads these normalised rows through the same
configuration. It does not add a second connector.

**The European registers against this shape.** Each fits without a change of the shape:

| Register | Mode | Property | Cut | Kept out |
|---|---|---|---|---|
| France, Mérimée | dump | P380 | classé; inscrit only where a kind's own measure asks for it | the general inventory's records (IA…), which are no protection |
| Switzerland, KGS | dump (XTF) | P381 | the A-objects, of national significance, which are what the inventory publishes | the register's photographs (© picswiss.ch) |
| Finland, Museovirasto | service (WFS) | P4009 for the RKY areas; none for the protected buildings | the RKY areas and the protected buildings | the description, whose licence differs from the geodata's |
| Romania, LMI | Wikidata copy | P1770 | the value class in the code: A (national); B (local) only where a kind's own measure asks for it | nothing read from patrimoniu.ro, whose terms reserve it |

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A connector per register, written when its country is adopted | The first one written becomes the shape the others must fit, which the product review of 2026-10-10 asked to avoid. Each would repeat matching, the cut, the credit and what is kept out. |
| One source for a register across every kind it fills | ADR-0225: a source fills one kind or none. The kind's gate, its admission and its counts read a source as a kind's, and one register brings churches to one kind and fortresses to another. |
| Match a register's row to Wikidata by distance and name automatically | A listed church 80 m from a listed house is two places. Every source's places become one by a curator's merge (ADR-0046), and the near-pair question already asks it. |
| Read every row of a register, archaeological sites included, and hide the sensitive ones in the reader | A hidden row is still stored, exported and sent to the map's reads. It costs a curator an answer for a place nobody can visit. What the catalogue does not hold cannot leak. |
| Choose the first register by size alone, or in Europe | The maintainer's two tests put terms first and depth over Wikidata second. Europe's registers are mostly on Wikidata already (Mérimée 97.5 %), so they would test matching and not depth. |
| Adopt Mexico's zones first, whose signal is cleaner | 195 rows and about 36 places Wikidata lacks test almost nothing of the shape: no protection class, no grades, no areas. |

## Consequences

**Positive:**
- A new country's register is a record and a configuration: the cost of the second register is a
  field map.
- The regional tier gets a cut of its own: the state's listing says which of Brazil's churches
  matter, without a line on Wikidata's signals.
- Places Wikidata lacks reach the catalogue where Wikidata is thinnest. Brazil has at least 1,181
  listed places not on Wikidata as listed.
- Sensitive and non-place records never enter.

**Negative / Trade-offs:**
- A register with no Wikidata property brings every row as a new arrival at the gate, and the
  near-pair question asks a curator about each one that stands near a place. For IPHAN's 4,053
  listed immovables, that is many answers before the first unit is filled.
- The licence of IPHAN's data rests on a decree and not on a licence named on the dataset. Its
  record scores terms 1, and the attribution line is the decree's requirement to credit the source.
- A register read as a Wikidata copy brings no depth, only the cut.
- Brazil's archaeological depth stays out until a source says which sites are open.

## References

- Related ADRs:
  - ADR-0178 (three tiers; decision 3, the regional tier reads native sources);
  - ADR-0225 (a source fills one kind or none; a membership's tier);
  - ADR-0143 (a place is found by its identifiers);
  - ADR-0232 and ADR-0252 (a record's ground is its geometries; a record with ground is placed by it alone);
  - ADR-0203 and ADR-0218 decisions 13 and 14 (a serial object claims no item; a shared item asks the series check);
  - ADR-0046 and ADR-0120 (a merge is a curator's; the near-pair question);
  - ADR-0148 (each source under its operator's rules) and ADR-0101 (a bulk read comes from a dump);
  - ADR-0043 (only a picture we may show);
  - ADR-0149 and ADR-0059 (a credit beside what it credits).
- Related docs: `docs/sources/heritage/` (`br-iphan-sicg.md`, `mx-sic-zonas-arqueologicas.md`, and
  the four European records), `docs/tech/filling-a-kind.md` § 7.1.
- Issues: #1337; #3023 adopts the first register (IPHAN, Places of worship in Brazil); #862, #1306, #1272.
