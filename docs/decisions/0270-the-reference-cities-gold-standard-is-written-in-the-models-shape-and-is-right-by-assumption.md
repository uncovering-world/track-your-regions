# ADR-0270: The reference cities' gold standard is written in the model's shape and is right by assumption

**Date:** 2026-12-19
**Status:** Draft. Decisions 1, 2 and 3 amended, and decisions 6 and 7 added, on 2026-12-20, after Rome's first
reading against the catalogue. Decision 3 narrowed by ADR-0308 on 2026-12-23.
**Extends:** ADR-0081.

## Context

ADR-0081 lists what a traveller expects before the catalogue holds it. Its survey lists hold 37 reference
cities and 6,199 entries (`db/catalogue-coverage/expectations/`). Each entry is one flat line: a name, a
Wikidata item, the kinds it is filed under, a point, and at most a related place named in words. For
example, the Bust of Nefertiti carries `venue: "Neues Museum"`. A list like this can say whether the catalogue
holds a place. It cannot say whether the catalogue laid that place out right.

- Museum Island (whc 896) does not know that the Pergamon Museum and the Neues Museum are its parts.
- The Vatican Pinacoteca is a line of its own, not a part of the Vatican Museums.
- Trajan's, Augustus's and Caesar's fora are three unrelated lines.

The catalogue's model is not a list of points. It has these relations, among others:
- wholes and parts with roles;
- works held at venues over periods;
- copies, and places within places;
- shapes, uses and seasons;
- kinds with types.

The target model holds them in a field registry (ADR-0226,
`docs/research/2026-11-28-catalogue-target-model/fields.ts`).

Neither model stands still. The live catalogue has not built the whole target yet. The target itself moves
as it is built: ADR-0267 made a ruin a period of the place's condition, and ADR-0273 let a membership begin
later than its place. Whether a place of worship is in worship today is being weighed as a condition of the
same sort. A gold written against one dated snapshot silently drifts from both. And because the gold is a
closed world, a field it does not fill turns a right catalogue value into a counted error.

Evaluating an extractor against a hand-made gold standard is a settled practice: knowledge-base
population, entity linking, and building a knowledge graph from sources. In that practice:
- the gold and the system's output are brought to one normal form, and that form is compared;
- the gold's format is derived from the schema;
- subjects are aligned before their facts are compared;
- recall and precision are counted per field;
- every difference is adjudicated.

## Decision

1. **A gold standard of the reference cities is written by hand in the model's shape.**
   - There is one YAML file per subject, a place or a work: `db/catalogue-coverage/gold/<city>/<slug>.yaml`.
     It holds every statement the registry allows about that subject in the fields its city has declared
     (decision 3), with the qualifiers each field takes: role, EDTF period, language, months, ordinal.
   - A statement stands on the side the model stores it on:
     - a part's `part_of`;
     - a work's `held_at`;
     - the inner place's `within`;
     - the copy's `replica_of` or `copy_of`.
   - A whole's parts are derived, never written.
   - A file names its survey line by slug. The survey lists, their reader and their load are not changed.
2. **The format comes from the gold's field table, and a gate holds every file to it.**
   - The field table lives with the gold tooling. It is the comparison's table too, and nothing else lists the
     model's fields beside it. One line per field gives:
     - the field's gold class (decision 3);
     - how the live catalogue reads the field, or that the live model does not hold it yet;
     - whether the gold writes it in the model's shape or as an observation (decision 7);
     - the field's version, which a change of its meaning raises (decision 6).

     The dated snapshot seeded the table. A model change that changes a field updates that field's line
     (decision 6).
   - The registry the gold folder holds is written from this table. The backend builds the file's Zod schema
     from that registry, and the JSON Schema an editor reads is rendered from the same schema.
   - The gate `gold:check` checks the gold's shape, never the catalogue's values. It refuses each of these:
     - a file off the schema;
     - a field the gold still uses that the table renamed or removed;
     - a field a city declared at an older version than the table's;
     - a statement in a field its city has not declared;
     - a date outside the model's EDTF subset;
     - a reference to no subject, or to a subject of the wrong sort;
     - a cycle of parts;
     - an identifier or a survey line used twice;
     - a complete city that leaves a survey line unanswered.
3. **The gold is right by assumption** (closed world), field by field.
   - A city declares the fields it has annotated, each at the version of the table it was annotated at, and
     only the gold's annotators edit that list, save a model change's migration, which raises a declaration
     whose values it maps or withdraws one it cannot map (decision 6). A field the
     city has declared is closed. A field the city has not declared is not scored for that city, and the
     report lists it as not annotated. A new field in the model therefore makes no right value an error.

   Each field has one of three classes:
   - **strict.** Relations, kinds and types, shape, periods and World Heritage fields are stated whole.
     Anything the catalogue holds beyond them, or other than them, is an extraction error.
   - **acceptable.** Pictures, descriptions, outlines, addresses, arrival points and the like have several
     equally right values. The gold states the values or the rule it accepts, and a catalogue value it says
     nothing of goes to review.
   - **machinery.** Admission, tier, crowding, the fame signals, a source's named countries and the like are
     the pipeline's means, not facts about the world. The gold never states them, and what they lead to is
     asked of the screen.

   Every difference is adjudicated by a person or an AI. When the gold was wrong, it is corrected with a
   source. Comparing the catalogue's values with the gold never blocks a merge. It reads a database that
   every run changes, so it belongs to measurement slots and to the report before a release.
4. **A relation is sourced beyond Wikidata.**
   - This covers `part_of`, `within`, `held_at`, `replica_of`, `copy_of`, `replaced_by` and `found_at`.
     The extractors read Wikidata's part-of and location statements, so a gold taken from them would repeat
     their errors. A relation's source is a museum's or a site's own page, UNESCO's list of components, a
     guide, or the annotator's judgement with its note.
   - Wikidata identifies a subject, as in ADR-0081's calibration lists. It does not select one.
   - The catalogue is never opened while the gold is written.
5. **The catalogue is measured on five questions per city:**
   - is each subject found;
   - is it laid out right, statement by statement;
   - does the traveller see on the region list and the card what a good guide would show;
   - how good is the catalogue overall, with the region head lists reviewed in full and a stratified random
     sample of the rest with confidence intervals;
   - does the model itself hold every fact, or record it as a gap, and does it derive the right results
     from the gold loaded into the target model's snapshot.

   The last question tests the design the code is moving to. The first four test the live catalogue.
6. **A model change carries the gold along mechanically, and never with values.**
   - A rename, split, move or re-scope of a field ships a scripted migration of the gold files in the same
     pull request, as a schema change ships its database migration. A gold left behind would be read wrongly
     rather than fail. A rename or a removal is caught by its name. A re-scope keeps the name and the shape,
     so it raises the field's version, and `gold:check` refuses a declaration left at the old version. The
     migration raises a city's declaration only where it maps the city's values to the new meaning. Where it
     cannot, a widened field for instance, it withdraws the declaration, and the field falls back to not
     annotated.
   - A new field ships only its line in the field table. Each city leaves it undeclared until the gold's
     annotators fill it.
   - The author of a model change never writes the gold's values for that change's field. A gold written by
     the same hand as the code reads the world through the code's eyes and stops being an independent check.
7. **A condition is written as what a traveller meets, not as the facts the model reads it from.**
   - "Not in worship" is a dated condition of a place of worship (#3133), as a ruin is (ADR-0267). A run
     reads it from dated uses, and a curator answers where a source states it undated. The gold writes the
     condition's spans as an observation, `not_in_worship`, and never rebuilds them from uses.
   - The comparison sets the model's condition against those spans. The gold stays right whichever rule the
     model reads the condition by.
   - Everything else stays in the model's shape (decision 1): identity, uses, kind and type, ground, and the
     periods, a ruin (ADR-0267) and a membership's own start (ADR-0273) among them.

## Alternatives

- **Add the model's fields to the survey lines.** One file per city would be enough. But the survey's reader
  refuses an unknown key, so it would have to move with every change of the model. A line holding nested,
  dated relations cannot be read or diffed. And the two lists answer different questions: one is what a
  traveller expects, the other how it is laid out.
- **Write the gold as rows of the target model's database.** The model's own constraints would check it.
  But nobody can read or correct it by hand, and it would be tied to each version of the schema. The model's
  database serves instead as the check of the fifth question (decision 5), loaded from the YAML.
- **An open world: a missing statement is unknown.** The gold could then never catch junk, which is half of
  what it exists for. The acceptable class keeps the closed world honest where several values are right.
  Decision 3 opens only a field a city has not declared yet, and the report says so.
- **A registry of the model's fields in `packages/shared`, listed by hand.** It would be a second owner of
  the model, and it would drift as the snapshot does. The comparison has to know every field anyway, so its
  table is the registry (decision 2).
- **Every field closed in every city, with a deferral filed for each new field.** A model change would either
  stall on hundreds of city files or file an issue per field. A deferral kept in a list per city would also
  set the model's pull requests and the gold's on the same lines. Undeclared fields, listed in the report,
  keep the gap visible without either cost (decision 3).
- **The model's author fills a new field in the gold in the same pull request.** The gold would stop being
  independent of the code it measures (decision 6).
- **The gold rebuilds a condition from the facts a rule reads instead of writing it**, adding a use to every
  place of worship for the rule to read "in worship" from. It would move with every change of the rule
  (decision 7).
- **JSON for the files.** It is strict and read by every tool, but it has no comments, and the annotation's
  reasons need them. YAML's reading of an unquoted `2009` as a number is caught by the schema, which takes
  dates only as strings.

## Consequences

- The gold folder is an input class of its own in the gate map (`scripts/gates.mjs`), read by `gold:check`
  and by the backend unit lane's spec.
- The field table replaces the snapshot as the registry's source. A field the live code has not built shows
  up in the report as a class of its own, never as a catalogue error.
- The report lists, per city, the fields of the table the city does not score.
- `docs/tech/gold-standard.md` holds the format and the annotation guidelines. A borderline case is decided
  there once, with a real example, and annotated by that decision from then on.
