/**
 * The card's subject lines as the place's curation dialog corrects them:
 * whom the place commemorates (#2144) and, where the card can carry the line,
 * what the work depicts (#2421). A subject stands on one line: moved, it leaves
 * its list and joins the other's end, so Garuda read as commemorated is listed
 * under *Depicts* instead, with the role it carries. Both lists are the
 * dialog's form values, sent whole.
 */
import type { CommemoratedSubject } from '../../api/experiences';
import { CommemoratesField, type CommemoratedSubjectValue, type SubjectLine } from './CommemoratesField';
import type { FieldProps } from '../../hooks/useEditForm';
import { LifeMarkerFields, withLives, type PlaceOfLives } from './LifeMarkerFields';

type Lines = Record<SubjectLine, CommemoratedSubjectValue[]>;

/** A subject as either line holds it, without what they did at a marker: only *Commemorates* says that. */
const bare = ({ item, label, articleUrl, description, role }: CommemoratedSubjectValue): CommemoratedSubjectValue =>
  ({ item, label, articleUrl, ...(description ? { description } : {}), ...(role ? { role } : {}) });

/** The two lists once `subject` moves off the line `from`, never listed twice. */
export function moveBetweenLines(lines: Lines, from: SubjectLine, subject: CommemoratedSubjectValue): Lines {
  const to: SubjectLine = from === 'commemorates' ? 'depicts' : 'commemorates';
  const already = lines[to].some(listed => listed.item === subject.item);
  return {
    ...lines,
    [from]: lines[from].filter(listed => listed.item !== subject.item),
    [to]: already ? lines[to] : [...lines[to], bare(subject)],
  } as Lines;
}

/**
 * One line's subjects as the detail read serves them, in the shape the edit
 * sends: who they were (#3363) and a role (#2485) only where the subject has one, and what they did there
 * only on a place of their life (ADR-0279), so any other line compares and sends as it always did.
 */
export function subjectValues(
  read: readonly (Pick<CommemoratedSubject, 'qid' | 'label' | 'article_url' | 'description' | 'acts' | 'near' | 'from_year' | 'until_year'> & { role?: string | null })[] | undefined,
): CommemoratedSubjectValue[] {
  return (read ?? []).map(subject => ({
    item: subject.qid, label: subject.label, articleUrl: subject.article_url, ...(subject.description ? { description: subject.description } : {}),
    ...(subject.role ? { role: subject.role } : {}),
    ...(subject.acts ? {
      acts: subject.acts, near: subject.near ?? false,
      ...(subject.from_year ? { fromYear: subject.from_year } : {}), ...(subject.until_year ? { untilYear: subject.until_year } : {}),
    } : {}),
  }));
}

export function SubjectLinesFields({ lines, errors, onChange, showsDepicts, marker, disabled }: {
  lines: Lines;
  errors: Partial<Record<SubjectLine, string>>;
  onChange: (line: SubjectLine, subjects: CommemoratedSubjectValue[]) => void;
  /** Whether the card can carry the *Depicts* line, and so the dialog corrects it. */
  showsDepicts: boolean;
  /** On a place of a famous person's life: a marker's inscription, corrected under the people with what each did there, and their portraits. */
  marker?: { place: PlaceOfLives; house: boolean; inscription: FieldProps<string>; cut: boolean };
  disabled: boolean;
}) {
  // A person who joins a marker's list, found or moved from *Depicts*, joins it as one whose life it marks.
  const setCommemorates = (subjects: CommemoratedSubjectValue[]) =>
    onChange('commemorates', marker ? withLives(lines.commemorates, subjects) : subjects);
  const move = (from: SubjectLine, subject: CommemoratedSubjectValue) => {
    const moved = moveBetweenLines(lines, from, subject);
    setCommemorates(moved.commemorates);
    onChange('depicts', moved.depicts);
  };
  return (
    <>
      <CommemoratesField
        subjects={lines.commemorates}
        elsewhere={showsDepicts ? lines.depicts : []}
        onChange={setCommemorates}
        onMove={showsDepicts ? subject => move('commemorates', subject) : undefined}
        error={errors.commemorates}
        disabled={disabled}
      />
      {marker && (
        <LifeMarkerFields
          subjects={lines.commemorates}
          place={marker.place}
          onChange={subjects => onChange('commemorates', subjects)}
          house={marker.house}
          inscription={marker.inscription}
          cut={marker.cut}
          disabled={disabled}
        />
      )}
      {showsDepicts && (
        <CommemoratesField
          line="depicts"
          subjects={lines.depicts}
          elsewhere={lines.commemorates}
          onChange={subjects => onChange('depicts', subjects)}
          onMove={subject => move('depicts', subject)}
          error={errors.depicts}
          disabled={disabled}
        />
      )}
    </>
  );
}
