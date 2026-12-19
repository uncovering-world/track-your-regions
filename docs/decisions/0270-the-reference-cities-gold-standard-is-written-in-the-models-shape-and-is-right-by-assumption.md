# ADR-0270: The reference cities' gold standard is written in the model's shape and is right by assumption

**Date:** 2026-12-19
**Status:** Draft
**Built by:** #3175, #3176, #3183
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
     It holds every statement the registry allows about that subject, with the qualifiers each field takes:
     role, EDTF period, language, months, ordinal.
   - A statement stands on the side the model stores it on:
     - a part's `part_of`;
     - a work's `held_at`;
     - the inner place's `within`;
     - the copy's `replica_of` or `copy_of`.
   - A whole's parts are derived, never written.
   - A file names its survey line by slug. The survey lists, their reader and their load are not changed.
2. **The format is generated from the registry, and a gate holds every file to it.**
   - `scripts/gold-registry.mjs` writes the registry, with each field's gold class, into the gold folder.
   - The backend builds the file's Zod schema from that registry, and the JSON Schema an editor reads is
     rendered from the same schema.
   - The gate `gold:check` refuses each of these:
     - a file off the schema;
     - a date outside the model's EDTF subset;
     - a reference to no subject, or to a subject of the wrong sort;
     - a cycle of parts;
     - an identifier or a survey line used twice;
     - a complete city that leaves a survey line unanswered.
3. **The gold is right by assumption** (closed world). Each field has one of three classes:
   - **strict.** Relations, kinds and types, shape, periods and World Heritage fields are stated whole.
     Anything the catalogue holds beyond them, or other than them, is an extraction error.
   - **acceptable.** Pictures, descriptions, outlines, addresses, arrival points and the like have several
     equally right values. The gold states the values or the rule it accepts, and a catalogue value it says
     nothing of goes to review.
   - **machinery.** Admission, tier, crowding, the fame signals, a source's named countries and the like are
     the pipeline's means, not facts about the world. The gold never states them, and what they lead to is
     asked of the screen.

   Every difference is adjudicated by a person or an AI. When the gold was wrong, it is corrected with a
   source.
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
- **JSON for the files.** It is strict and read by every tool, but it has no comments, and the annotation's
  reasons need them. YAML's reading of an unquoted `2009` as a number is caught by the schema, which takes
  dates only as strings.

## Consequences

- The gold folder is an input class of its own in the gate map (`scripts/gates.mjs`), read by `gold:check`
  and by the backend unit lane's spec.
- The registry is read from the dated snapshot until a shared one exists. Where the live code has moved
  away from the snapshot, it shows up as a class of its own in the report.
- `docs/tech/gold-standard.md` holds the format and the annotation guidelines. A borderline case is decided
  there once, with a real example, and annotated by that decision from then on.
