/**
 * Which edits of the curation log put their old values back from their own row
 * (#958), and what goes back. The screens draw the button by it and the server
 * writes by it, so a row never offers what the endpoint refuses to read.
 *
 * An edit's `details` holds, per field, the value before (`old`), the value it
 * left (`new`) and whether a curator held the field on each side of it
 * (`pinned`). A take-back is the inverse of the answer, the pin included
 * (ADR-0250): a field nobody held before goes back to its source.
 */

/** Whether a curator held the field (`curated_fields`) before the edit and after it. */
export interface PinMark { before: boolean; after: boolean }

/** One field an edit changed, as its log row holds it. */
export interface EditedField {
  field: string;
  old: unknown;
  left: unknown;
  pinned: PinMark;
  /** Of a work's makers, the ones each list held by attribution (ADR-0320); absent where neither held any. */
  attributed?: { old: string[]; left: string[] };
}

/**
 * Why an edit has no button: `other`, a fact of another section or a list,
 * which its own section changes back; `unmarked`, a row that does not say who
 * held the field; the rest, an old value the edit cannot write.
 */
export type WhyNotRestored = 'other' | 'unmarked' | 'no-name' | 'no-point' | 'approximate';

/** Each field by the word its button uses; a companion field goes back with the one it belongs to. */
const WORDS: Readonly<Record<string, string>> = {
  name: 'name',
  description: 'description',
  subtitle: 'subtitle',
  image_url: 'picture',
  copy_image_url: 'picture of this copy',
  tags: 'tags',
  address: 'address',
  location: 'coordinates',
  'metadata.website': 'website',
  'metadata.wikipediaUrl': 'Wikipedia article',
  'metadata.inscription': 'inscription',
  'metadata.descriptionAdaptedFrom': 'text credit',
  artists: 'attribution',
  made: 'date',
};
const GOES_WITH: Readonly<Record<string, string>> = { 'metadata.descriptionAdaptedFrom': 'description' };

/** A picture's credit is read again for the picture that goes back, so it is no field of its own. */
const CREDIT = 'metadata.imageCredit';
/** What an edit's row holds beside its changed fields. */
const BESIDE = new Set(['heldSettled', 'placeId', 'treasureId', 'restores']);

/** Whether a field of an edit goes back from its row, and so carries its pin mark. */
export const isRestorableField = (field: string): boolean => Object.hasOwn(WORDS, field);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
/** A field with nothing in it, whichever way it is stored: a place with no tags may hold null or an empty list. */
export const isEmpty = (value: unknown): boolean => value === null || value === '' || (Array.isArray(value) && value.length === 0);

function isApproximate(made: unknown): boolean {
  if (!isRecord(made)) return false;
  return made.circa === true || (made.span ?? null) !== null || isApproximate(made.until);
}

const isPinMark = (value: unknown): value is PinMark =>
  isRecord(value) && typeof value.before === 'boolean' && typeof value.after === 'boolean';

/** Why the old value of one field cannot be written back; null where it can. */
function refusalOf(field: string, old: unknown): WhyNotRestored | null {
  if (field === 'name' && isEmpty(old)) return 'no-name';
  if (field === 'location' && !(isRecord(old) && typeof old.lon === 'number' && typeof old.lat === 'number')) return 'no-point';
  return field === 'made' && isApproximate(old) ? 'approximate' : null;
}

/** One field as an edit's row holds it, whatever else the row changed; null where it does not say the field in full. */
export function editedField(details: Record<string, unknown> | null, field: string): EditedField | null {
  const change = details?.[field];
  if (!isRecord(change) || change.old === undefined || change.new === undefined || !isPinMark(change.pinned)) return null;
  const marks = isRecord(change.attributed) ? { old: change.attributed.old as string[], left: change.attributed.new as string[] } : undefined;
  return { field, old: change.old, left: change.new, pinned: change.pinned, ...(marks ? { attributed: marks } : {}) };
}

/** The fields an edit's row puts back, all of them or none: `why` says what keeps it from being offered. */
export function restorableEdit(
  action: string, details: Record<string, unknown> | null,
): { fields: EditedField[]; why: null } | { fields: null; why: WhyNotRestored } {
  const none = (why: WhyNotRestored) => ({ fields: null, why });
  if (!['edited', 'location_edited', 'work_edited'].includes(action) || !details) return none('other');
  const changed = Object.entries(details)
    .filter(([key]) => !BESIDE.has(key) && !(key === CREDIT && details.image_url !== undefined));
  const fields: EditedField[] = [];
  let unmarked = changed.length === 0;
  for (const [field, change] of changed) {
    if (!isRestorableField(field) || !isRecord(change) || change.old === undefined || change.new === undefined) return none('other');
    const edited = editedField(details, field);
    if (edited) fields.push(edited);
    else unmarked = true;
  }
  if (unmarked) return none('unmarked');
  const refused = fields.map(({ field, old }) => refusalOf(field, old)).find(why => why !== null);
  return refused ? none(refused) : { fields, why: null };
}

/** The field's name inside a sentence or a button. */
export const restoredWord = (field: string): string => WORDS[field] ?? field;

/** The button's words: the one field it puts back or empties, or the values together. */
export function restoreLabel(fields: readonly Pick<EditedField, 'field' | 'old'>[]): string {
  const own = fields.filter(({ field }) => !fields.some(other => other.field === GOES_WITH[field]));
  if (own.length !== 1) return 'Restore the old values';
  const [{ field, old }] = own;
  return `${isEmpty(old) ? 'Remove the' : 'Restore the old'} ${restoredWord(field)}`;
}
