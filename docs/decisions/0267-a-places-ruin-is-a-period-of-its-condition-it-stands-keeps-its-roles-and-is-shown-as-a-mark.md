# ADR-0267: A place's ruin is a period of its condition: it stands, keeps its roles, and is shown as a mark

**Date:** 2026-12-18
**Status:** Accepted
**Built by:** #3135, #3133
**Narrows:** [ADR-0217](0217-time-in-the-catalogue-is-held-as-periods-and-the-catalogue-is-read-as-of-a-date.md)
decision 2 (a sixth thing a period says, and a destruction that leaves remains people visit starts
a condition rather than ending standing) and decision 3 (an end beside remains is the start of a
ruin, or is asked; a gap whose ruin stood is written as a ruin)

---

## Context

The catalogue holds a place's time as periods (ADR-0217). Only standing takes a place off today's
lists, and a destruction is held in one of two ways: as the end of a standing period (`ending`
on a `stood` that ended), or as the unnamed end of a use. Neither says what a traveller meets at a
ruin, which is a place that still stands and is visited as what is left of it.

The gap shows on named places of the development catalogue of 2026-12-17:

- **Church of Our Lady, Dresden.** It is held as standing 1726 → 1945 and again 2005 → open. Its rubble was a memorial for
  sixty years, but a trip of 1980 is refused as a trip inside a gap (ADR-0225 decision 41).
- **Coventry Cathedral.** It is held as standing 1300 → 1940 and 1962 → open, so a trip of 1950 to the bombed shell is
  refused.
- **Odeon of Herodes Atticus.** It is held as standing 161 → 267 and 1953 → open. ADR-0217's own example says its ruin
  was visited all that time.
- **Kaiser-Wilhelm-Gedächtniskirche.** Its card reads "In use until 1943". Nothing says that its tower has stood in
  ruins since the bombing of 22 November 1943.

#2683 asked for a place's state to show as ruins. PR #2689 closed it without that, saying that no
screen shows a place's state and nothing writes one.

The records of intent already agree on part of it:

- ADR-0060 decision 4: "`ruins` is a condition, `archaeological_site` a nature".
- ADR-0052: the Parthenon, Karnak and Fountains Abbey stay in Places of worship.
- #1160: no kind is given by age.
- #2683, and `places/gone.ts`: a ruin is a state and not an end.

The heritage models held apart from the catalogue agree with each other:

- the Getty AAT files *ruins* under "single built works by condition";
- Historic England's FISH thesauri keep an *Evidence* list (extant, ruined, demolished) apart from monument types;
- CIDOC-CRM's *E3 Condition State* is a condition over a time-span: "the Peterhof Palace … being in ruins from 1944 –
  1946";
- OpenStreetMap puts `ruins=yes` on top of the feature's own tag.

None of these models turns a ruin into an archaeological site by age.

On 2026-12-17 the maintainer decided that a ruin is a dated condition of a place, shown as a mark. The place keeps
its roles. The research behind it measured 767 of 17,202 offered places with a ruin signal:
- 628 from an OpenStreetMap ruins tag;
- 221 from a Wikidata class under *ruins*;
- 55 from a ruinous state.

Almost none of these is dated: 8 of the 221 class statements carry a start, and none of the 55 states does.

## Decision

**1. A ruin is a period of the place.** It is held in `place_periods` with `says = 'ruined'`.
- It runs from a date, or from one not known, until a date, or it is open.
- It names no kind, no ending, no words and no point.
- A place may hold several ruins. They do not overlap, none begins or ends ahead, and each lies within one of the
  place's own standing periods. A ruin still open lies within a standing that is open too.
- These rules are one rule both sides apply (`ruinsFault`, `@tyr/shared/lifetime`), and the one writer asks it
  (`db/placePeriodsWriter.ts`, ADR-0069).

**2. A ruin stands.** A ruined period never ends standing, and an ended standing never stands for a ruin.
- Where the remains stood through a destruction, the standing is unbroken and the ruin covers those years.
- A curator who says the Church of Our Lady was in ruins from 1945 until 2005 closes the gap the place held. Its
  standing becomes one period from 1726 (`bridgedStanding`), and a trip of 1980 fits it.
- ADR-0225 decision 41 stays as written: a ruin is no gap.
- An undated ruin closes no gap. "In ruins", with no start, says nothing of the years between 1931 and 2000 of the
  Cathedral of Christ the Saviour.

**3. A condition starts and ends no role.** No kind's membership begins, pauses or ends because a ruined period exists.
- Whether a ruin is offered in a kind is that kind's own rule (ADR-0052, ADR-0058, ADR-0060 decision 4).
- **A ruined temple stays in Places of worship, with the mark** (the maintainer, 2026-12-17): the Parthenon, Karnak,
  the Temple of Artemis at Ephesus, and the Serapeum of Alexandria, "In ruins since 391". That is the later word. It
  replaces the ruling of the same day on #3093 that a destroyed temple has ended as a place of worship.
- Nothing becomes Archaeology by age.
- A memorial in a ruin begins at its dedication (#3133). The years between the destruction and the dedication belong
  to the ruin: the Kaiser-Wilhelm-Gedächtniskirche from 1943 to 1961.
- #3093's open rule, that a remains kind starts at the end it is the remains of, is not built. Archaeology's
  membership follows the place's standing.

**4. A run marks a ruin it reads, and asks where its item says the place was destroyed.**
- These signals tell remains:
  - a class under *ruins* (`Q109607`);
  - a state of use or conservation of *ruinous* or *ruins*;
  - a ruins tag on the OpenStreetMap object that carries the item.
- A ruin a run reads is a fill, since it ends nothing. Its start is, in order of preference:
  - the class statement's own start;
  - the end the item states, where that end is not the place's;
  - not known.
- An end the item states with nothing either way is the start of a ruin where remains are told. The run writes the
  ruin and does not ask. St. Nicholas in Hamburg reads "In ruins since 1943".
- **Where the item positively says the place was destroyed** (a destroyed class that is no ruin's, a destruction
  event, a demolished state), **a ruin signal does not decide alone.** The end is asked, and the question offers
  "In ruins since <end>".
  - The reason is the maintainer's rule on #3080: automate the answer where a criterion gives no false positives.
  - Of the 16 offered places held gone with a ruin signal on 2026-12-17, about half have nothing to see: the Colossus
    of Rhodes, the Hanging Gardens of Babylon, and the Dura-Europos synagogue, moved to Damascus.
  - The other half are ruins that are visited, such as Basilica Aemilia and Malpasset Dam.
  - This narrows #3135's first wording, which listed an OpenStreetMap ruins tag among the signals that keep a place
    standing.
- No run reads a ruin from age.
- #3135 builds this decision in a slice after the model's.

**5. It is shown as a mark, and corrected where it is shown.**
- The card's dates line says "In ruins since 22 November 1943", "In ruins from 1945 until 2005", or "In ruins".
- The mark "In ruins since 1943" sits wherever "Closed until" is shown, in every kind, Archaeology included. Not
  everything in Archaeology is a ruin: rock art, burial mounds, back-filled excavations and intact ancient buildings
  are not. A future ruins category is to be gathered from the mark.
- A ruin is open to visit, so it is not greyed. Counts, sections and pins do not move.
- A curator sets, dates, ends and takes back a ruin in the Dates section of the curate dialog. A held gap answered
  *Yes, its ruin stood* writes the ruin over the gap.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A condition table of its own (`place_conditions`) | The period's shape, its CHECK, the writer, the gate, the question table, the held-period card and the history already exist for periods, and one shape serves every table (ADR-0217 decision 1). A second table repeats all of it for one word, as a past position (`sited`, #2893) did not. |
| A ruin as an ending of standing, followed by a new standing | The card would read "Destroyed 1943. Rebuilt 1943". An ending takes the place off a list, and the Church of Our Lady's rebuild of 2005 would have nowhere to go. |
| A named use (`used` "ruin") | Use and condition are separate: Coventry's ruins hold services, and St Dunstan-in-the-East is a garden. A named use is a curator's answer only (ADR-0217 decision 2), so no run could ever mark a ruin. |
| A mark read from the item on every run, with no period | It has no dates. The Church of Our Lady in 1980 and Coventry in 1950 would stay refused, and the mark could never say "since 1943". |
| A *Ruins* kind, or Archaeology by age | The maintainer's decision of 2026-12-17 and #1160. No heritage model does it, and a 100-year line is a protection law's threshold (16 U.S.C. 470bb), not what makes a thing archaeological. |
| A condition per membership | A condition is the fabric's, which every role shares. A record holding two fabrics, such as the Kaiser-Wilhelm-Gedächtniskirche's tower beside its church of 1961, or Coventry's two cathedrals, is a separation into two records, not two conditions. |
| A vocabulary of conditions (damaged, restored, ruined) | Only *ruined* has a reader's need now. The word list can grow under an ADR of its own. |

## Consequences

**Positive:**
- A traveller's trip to a ruin is accepted once its ruin is held: the Church of Our Lady in 1980, Coventry in 1950,
  the Odeon in 1930.
- What a heritage model holds as a condition is held as one, dated, and corrected where it is shown.
- The mark gives a future ruins category its members without a new kind.

**Negative / Trade-offs:**
- Until a run reads ruins, and while most ruins are undated, a ruin is a curator's word.
  - The Kaiser-Wilhelm-Gedächtniskirche, Coventry and the Church of Our Lady carry no ruin signal in their items, so a
    curator dates them.
  - Coverage is uneven: Knossos is marked and Pompeii is not. That is a gap curators close.
- A list read as of a year before a 20th-century ruin offers it in Archaeology all the same: the Genbaku Dome as of
  1930. No visit changes by it.
- An OpenStreetMap ruins tag can be stale (the Great Mosque of al-Nuri, since rebuilt). Its mark is a fill a curator
  takes back.

## References

- Related ADRs: ADR-0217, ADR-0225 decision 41, ADR-0052, ADR-0058, ADR-0060 decision 4, ADR-0069
- Related docs: `docs/tech/experiences.md` § Periods, § The held-period card; `docs/vision/vision.md`
- Issues: #3135, #2683, #1160, #3093, #3133, #3080
