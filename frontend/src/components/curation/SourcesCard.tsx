/**
 * Two data sources that describe one place differently (#1246), as a table
 * (#2703, the maintainer's mock of 2026-12-01): one column per source's record,
 * headed by the record and the kinds that read it, one row per fact they
 * contradict, and a choice per row.
 *
 * The Statue of Liberty reads "Picture | UNESCO 307's photograph, readers see
 * this | Wikidata Q9202's" and "Wikipedia article | Liberty Island, readers see
 * this | Statue of Liberty". The value readers see now is tinted and chosen to
 * begin with, so "Keep what readers see" keeps the place as it is, and "Save
 * my choices" writes the picks. The facts both sources agree on, or that only
 * one of them reports, are named in one line under the table rather than
 * asked. A choice stands until one of the sources sends something different.
 * Where Jev is very sure of a value (`JEV_SURE`) it carries a small "suggested"
 * mark (#1260), drawn through `JevReading`; never chosen for the curator.
 *
 * Two kinds that read one item are one column (#2212), and two records that
 * hold one value are one choice: picking either picks the value. A kind that
 * refused the place is no source of it and is not on the card
 * (`placeViewsSql`, #2212).
 *
 * A contested name has one more choice under its values: the title of the
 * place's English article, where no source gives it (#3476).
 */

import { Fragment, useState, type ReactNode } from 'react';
import { alpha, type Theme } from '@mui/material/styles';
import { Box, Card, CardContent, Link, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { onWholeMinute } from '@tyr/shared/precision';
import { chooseSourceViews, suggestSourceViews } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { offeredArticleName } from '../../utils/articleName';
import { distanceLabel } from '../../utils/moveDescription';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl, wikipediaTitleWords } from '../../utils/wikidataLinks';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { PictureWithCredit } from '../shared/PictureWithCredit';
import { PointPreviewDialog } from '../shared/PointPreviewDialog';
import type { MapPin } from '../shared/PointPreviewPins';
import { VIEW_FIELD_WORD } from './feed/rowSpecific';
import { minuteCellSize } from './minuteCell';
import { ItemHeader } from './queueCard';
import { JEV_SURE, JevReading } from './JevReading';
import { namedSaid, SAID } from './selection/answerWords';
import { sourceIdHref, worldHeritagePartsHref } from './SourceId';
import { kindsOf, recordsOf, viewGroups, type SourceView, type SourceViewField, type ViewGroup } from './sourceGroups';
import { PictureClassMark } from './PictureClassMark';
import { useNamedAnswer } from './useNamedAnswer';
import { placeInSentence } from '@tyr/shared/commemorates';

type QuietField = NonNullable<ReviewQueueItem['quiet_fields']>[number];

const FIELD_LABEL: Record<SourceViewField['field'], string> = {
  name: 'Name',
  subtitle: 'Subtitle',
  imageUrl: 'Picture',
  location: 'Location',
  wikipediaUrl: 'Wikipedia article',
};

const SMALL = { fontSize: 13, lineHeight: 1.45 } as const;
const SEEN_TINT = (theme: Theme) => alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.18 : 0.1);

/** A record a column stands for: the views of one source's record, every field together. */
interface Column {
  key: string;
  /** One view of the record, for its id, its page and whether it is a component's. */
  lead: SourceView;
  /** The kinds that read it, in the order the server sent them. */
  kinds: string[];
}

const recordKey = (view: SourceView) => `${view.component ? 'component' : 'item'}|${view.external_id}`;

/** The card's columns: each record any fact is read from, once, in the order the server sent them. */
function columnsOf(fields: readonly SourceViewField[]): Column[] {
  return recordsOf(fields.flatMap(field => field.views)).map(views => ({
    key: recordKey(views[0]),
    lead: views[0],
    kinds: [...new Set(views.map(view => view.kind_name))],
  }));
}

/**
 * A column's head: the record, linked where it names a page, and the kinds that read
 * it: "Wikidata Q9202 (Public art, Monuments & memorials)". A serial site's view of
 * one of its components is the component's record, linked to the list's table of
 * the property's parts, where its row is (#2183).
 */
function ColumnHead({ column }: { column: Column }) {
  const { lead } = column;
  const href = safeHref(lead.component
    ? worldHeritagePartsHref(lead.external_id) ?? lead.source_page
    : sourceIdHref(lead.external_id, lead.source_page));
  const site = wikidataItemUrl(lead.external_id) ? 'Wikidata' : 'UNESCO';
  const name = lead.component ? `UNESCO component ${lead.external_id}` : `${site} ${lead.external_id}`;
  return (
    <>
      {href ? <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover">{name}</Link> : name}
      <Box component="span" sx={{ display: 'block', color: 'text.secondary' }}>{column.kinds.join(', ')}</Box>
    </>
  );
}

/**
 * The facts the card does not ask about, in one line: "The same in both: name,
 * subtitle. Location: 36 m apart, not asked." `records` is how many columns the
 * card draws, which "both" or "all" counts.
 */
export function quietLine(quiet: readonly QuietField[], records: number): string | null {
  const word = (field: QuietField['field']) => VIEW_FIELD_WORD[field === 'location' ? 'location' : field];
  const named = (why: QuietField['why']) => quiet.filter(one => one.why === why && !(one.field === 'location' && one.metres != null));
  const sentences: string[] = [];
  const same = named('agree').map(one => word(one.field));
  if (same.length > 0) sentences.push(`The same in ${records > 2 ? 'all' : 'both'}: ${same.join(', ')}.`);
  for (const one of quiet) {
    if (one.field === 'location' && one.metres != null) sentences.push(`Location: ${distanceLabel(one.metres)} apart, not asked.`);
  }
  const single = named('one_source').map(one => word(one.field));
  if (single.length > 0) sentences.push(`Only one source has: ${single.join(', ')}.`);
  const chosen = named('answered').map(one => word(one.field));
  if (chosen.length > 0) sentences.push(`A curator chose: ${chosen.join(', ')}.`);
  return sentences.length > 0 ? sentences.join(' ') : null;
}

const coordinates = (view: SourceView) => (view.latitude == null || view.longitude == null
  ? '' : `${view.latitude.toFixed(5)}, ${view.longitude.toFixed(5)}`);

function ViewValue({ field, view, experienceId }: { field: SourceViewField['field']; view: SourceView; experienceId: number }) {
  if (field === 'imageUrl' && view.image_url) {
    return (
      <>
        <PictureWithCredit url={view.image_url} credit={view.image_credit} alt={`${view.kind_name}’s picture`} width={330} />
        {/* A curator choosing between two pictures reads which is a map or a drawing (#2192). */}
        <PictureClassMark experienceId={experienceId} url={view.image_url} />
      </>
    );
  }
  if (field === 'location') {
    // A point given to the whole minute may stand a kilometre or more off (#1853): said in its cell (#2158).
    const { latitude, longitude } = view;
    const rough = latitude != null && longitude != null && onWholeMinute(longitude, latitude);
    return (
      <>
        <Box component="span">{coordinates(view)}</Box>
        {rough && (
          <Box component="span" sx={{ ...SMALL, display: 'block', color: 'text.secondary' }}>
            given only to the whole minute: anywhere in a cell of about {minuteCellSize(latitude)}
          </Box>
        )}
      </>
    );
  }
  // The title is what a curator weighs, with its language where it is not English (#1964), linked to the article itself.
  if (field === 'wikipediaUrl') {
    const href = safeHref(view.value);
    const title = view.value ? wikipediaTitleWords(view.value) : '';
    return href ? <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover">{title}</Link> : <>{title}</>;
  }
  return <>{view.value}</>;
}

/**
 * The location row's way to the map: each source's point, readers' one first,
 * every pin labelled with its source (#2202). Each pin offers "keep this point":
 * the same answer as choosing that source's point and saving, with the card's
 * other choices as they stand, so the curator who reads the answer off the
 * ground gives it there.
 */
function BothPoints({ name, placeId, groups, onKeep, pending }: {
  name: string;
  /** The place the points are of, whose outline the map draws where it has one (#2205). */
  placeId: number;
  /** The point's values: one pin per point, labelled with every source that gives it (#2212). */
  groups: readonly ViewGroup[];
  /** Answer the point with this view's membership, as saving with it chosen would. */
  onKeep: (membershipId: number) => void;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const located = groups.filter(({ lead }) => lead.latitude != null && lead.longitude != null);
  if (located.length < 2) return null;
  const pins: MapPin[] = [...located]
    .sort((a, b) => Number(b.lead.shown) - Number(a.lead.shown))
    .map(({ lead, views }) => ({
      latitude: lead.latitude!, longitude: lead.longitude!,
      label: `${[...new Set(views.map(view => view.source_name))].join(' and ')}${lead.shown ? ' · readers see' : ''}`,
      action: { label: 'keep this point', disabled: pending, onPick: () => { setOpen(false); onKeep(lead.membership_id); } },
    }));
  return (
    <>
      <Link component="button" type="button" underline="hover" onClick={() => setOpen(true)} sx={{ ...SMALL, display: 'block', textAlign: 'left' }}>
        {pins.length === 2 ? 'both' : `all ${pins.length}`} on the map
      </Link>
      <PointPreviewDialog
        open={open}
        onClose={() => setOpen(false)}
        name={`${placeInSentence(name, 'start')}: where each source puts it`}
        latitude={pins[0].latitude}
        longitude={pins[0].longitude}
        pins={pins}
        placesOf={[placeId]}
      />
    </>
  );
}

/** What the curator is told once the answer landed. */
function outcomeOf(name: string, changed: readonly SourceViewField['field'][], named: string | null): string {
  const place = placeInSentence(name, 'start');
  if (changed.length === 0) return named ? namedSaid(named) : `${place}: keeps what readers see`;
  const taken = `now shows ${changed.map(field => VIEW_FIELD_WORD[field]).join(', ')} from the source you chose`;
  return named ? `${namedSaid(named)}, ${taken}` : `${place}: ${taken}`;
}

/** A small mark beside a value: "readers see this" in the tint, "suggested" in grey. */
function Mark({ seen = false, children }: { seen?: boolean; children: ReactNode }) {
  return (
    <Box component="span" sx={{
      ...SMALL, display: 'inline-block', mt: 0.5, mr: 0.75, px: seen ? 1 : 0, borderRadius: 1,
      bgcolor: seen ? SEEN_TINT : undefined, color: seen ? 'text.primary' : 'text.secondary',
    }}
    >
      {children}
    </Box>
  );
}

/** One record's value of one fact, as a choice: a radio, the value, and what readers see. */
function ViewCell({ field, view, group, chosen, suggested, experienceId, onPick }: {
  field: SourceViewField['field'];
  view: SourceView;
  group: ViewGroup;
  /** Whether the value this view holds is the one chosen. */
  chosen: boolean;
  /** How sure Jev is that this value is the one to show, where it is sure enough to mark it. */
  suggested: number | undefined;
  experienceId: number;
  onPick: () => void;
}) {
  // Readers see the value, whichever record holds it: two records of one value both say so.
  const seen = group.views.some(one => one.shown);
  // One radio per value, all of a fact's in one native group so the arrow keys move between them;
  // a record holding a value an earlier column holds already points to it instead of a second radio.
  const first = group.views[0] === view;
  return (
    <Box component={first ? 'label' : 'div'} sx={{ display: 'flex', gap: 0.75, alignItems: 'flex-start', cursor: first ? 'pointer' : 'default', minWidth: 0 }}>
      {first ? (
        <Box component="input" type="radio" name={`${experienceId}-${field}`} checked={chosen} onChange={onPick}
          aria-label={`${FIELD_LABEL[field]}: ${group.views.map(one => one.source_name).join(' and ')}`} sx={{ mt: 0.5, flex: 'none' }} />
      ) : <Box sx={{ width: 13, flex: 'none' }} />}
      <Box sx={{ minWidth: 0 }}>
        <ViewValue field={field} view={view} experienceId={experienceId} />
        {!first && <Box sx={SMALL}>{`the same as ${group.views[0].source_name}`}</Box>}
        {first && (seen || suggested !== undefined) && (
          <Box>
            {seen && <Mark seen>readers see this</Mark>}
            {suggested !== undefined && <Mark><JevReading confidence={suggested} words="suggested" intro={false} /></Mark>}
          </Box>
        )}
      </Box>
    </Box>
  );
}

/** The one choice of a contested name that no source gives, across the sources' columns: the title of its English article. */
function ArticleNameChoice({ title, experienceId, columns, chosen, onPick }: {
  title: string; experienceId: number; columns: number; chosen: boolean; onPick: () => void;
}) {
  return (
    <tr>
      <Box component="td" colSpan={columns} sx={{ ...cell, pt: 0 }}>
        <Box component="label" sx={{ display: 'inline-flex', gap: 0.75, alignItems: 'flex-start', cursor: 'pointer' }}>
          <Box component="input" type="radio" name={`${experienceId}-name`} checked={chosen} onChange={onPick}
            aria-label="Name: the title of its English Wikipedia article" sx={{ mt: 0.5, flex: 'none' }} />
          <Box>
            {title}
            <Box component="span" sx={{ ...SMALL, display: 'block', color: 'text.secondary' }}>the title of its English Wikipedia article</Box>
          </Box>
        </Box>
      </Box>
    </tr>
  );
}

const cell = {
  py: 1.25, pr: 1.5, verticalAlign: 'top', textAlign: 'left', borderBottom: 1, borderColor: 'divider',
} as const;

export function SourcesCard({ item, onDone }: {
  item: ReviewQueueItem;
  onDone: (message?: string) => void;
}) {
  const fields = item.source_views ?? [];
  const kinds = kindsOf(fields);
  const columns = columnsOf(fields);
  const rows = fields.map(field => ({ field, groups: viewGroups(field) }));
  // What readers see, chosen to begin with: keeping is the answer that changes nothing.
  const readersSee = Object.fromEntries(
    fields.map(field => [field.field, field.views.find(view => view.shown)?.membership_id ?? null]),
  );
  // Only the curator's own picks are held: the rest follows the place as it is read again, so a
  // name written by an answer whose second half was refused is not chosen away by the next one.
  const [ownPicks, setOwnPicks] = useState<Record<string, number>>({});
  const chosen: Record<string, number | null> = { ...readersSee, ...ownPicks };
  // The title of its English article, where the name is asked and nobody gives that one, and whether it is the name chosen.
  const names = fields.find(field => field.field === 'name');
  const articleName = names ? offeredArticleName(item.article_name, [item.name, ...names.views.map(view => view.value)]) : null;
  // The title itself is held: another one, read again after the article's address changed, is not the one picked.
  const [pickedTitle, setPickedTitle] = useState<string | null>(null);
  const ownName = pickedTitle === articleName ? articleName : null;
  const picked = (field: string, membershipId: number) => chosen[field] === membershipId && !(field === 'name' && ownName);
  const changes = (ownName ? 1 : 0) + fields.filter(field => {
    if (field.field === 'name' && ownName) return false;
    const pick = chosen[field.field];
    return pick != null && !field.views.find(view => view.membership_id === pick)?.shown;
  }).length;

  // Every answer writes the whole card's choices, so each settles it. The choices
  // to send are handed in, since a pin on the map answers with the choices as they
  // stand plus its own point, before the state has moved.
  const answer = useReviewAnswer({ placeId: item.id, onDone });
  const naming = useNamedAnswer(item.id, onDone);
  const save = (picks: Record<string, number | null>, said: string, named = ownName) => {
    // A name no source gives is the place's own, so its choice names no source and keeps it.
    const choose = () => chooseSourceViews(item.id, fields.map(field => ({
      field: field.field, membershipId: named && field.field === 'name' ? null : picks[field.field] ?? null,
    })));
    answer.press({
      send: () => (named ? naming(named, choose) : choose()),
      said,
      outcome: data => outcomeOf(item.name, data.changed, named),
    });
  };
  const keepPoint = (membershipId: number) => {
    setOwnPicks(previous => ({ ...previous, location: membershipId }));
    save({ ...chosen, location: membershipId }, SAID.saved);
  };

  // Jev's suggestion, where this deployment asks Jev (#1260): a mark where it is
  // sure, never chosen for the curator. A failed read shows none.
  const { data: suggestions } = useQuery({
    // Keyed by the views too: a suggestion is about the views it was asked
    // for, and a card showing new ones asks again.
    queryKey: queryKeys.experience.viewSuggestions(item.id, JSON.stringify(fields)),
    queryFn: () => suggestSourceViews(item.id),
    staleTime: 300_000,
    retry: false,
  });
  const suggestedFor = (field: string, group: ViewGroup) => {
    const confidence = suggestions?.suggestions
      .find(one => one.field === field && group.views.some(view => view.membership_id === one.membershipId))?.confidence;
    return confidence !== undefined && confidence >= JEV_SURE ? confidence : undefined;
  };
  const pick = (field: string, membershipId: number) => {
    setOwnPicks(previous => ({ ...previous, [field]: membershipId }));
    if (field === 'name') setPickedTitle(null);
  };
  const pickArticleName = () => {
    setOwnPicks(({ name: _source, ...others }) => others);
    setPickedTitle(articleName);
  };
  const quiet = quietLine(item.quiet_fields ?? [], columns.length);

  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} kinds={kinds} />

        <Box sx={{ overflowX: 'auto' }}>
          <Box component="table" sx={{
            width: '100%', minWidth: { xs: 96 + 160 * columns.length, sm: 140 + 200 * columns.length }, borderCollapse: 'collapse', tableLayout: 'fixed',
            borderTop: 1, borderColor: 'divider', fontSize: 14, lineHeight: 1.45,
          }}
          >
            <thead>
              <tr>
                <Box component="th" scope="col" sx={{ ...cell, ...SMALL, width: { xs: 96, sm: 140 }, fontWeight: 500, color: 'text.secondary', py: 1 }}>Field</Box>
                {columns.map(column => (
                  <Box component="th" scope="col" key={column.key} sx={{ ...cell, ...SMALL, fontWeight: 500, py: 1 }}>
                    <ColumnHead column={column} />
                  </Box>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ field, groups }) => {
                const offered = field.field === 'name' ? articleName : null;
                return (
                <Fragment key={field.field}>
                <tr>
                  <Box component="th" scope="row" rowSpan={offered ? 2 : undefined} sx={{ ...cell, fontWeight: 600 }}>
                    <Typography variant="body2" component="span" sx={{ fontWeight: 600 }}>{FIELD_LABEL[field.field]}</Typography>
                    {field.field === 'location' && field.metres != null && (
                      <Box component="span" sx={{ ...SMALL, display: 'block', fontWeight: 400, color: 'text.secondary' }}>
                        {distanceLabel(field.metres)} apart
                      </Box>
                    )}
                    {field.field === 'location' && (
                      <BothPoints name={item.name} placeId={item.id} groups={groups} onKeep={keepPoint} pending={answer.busy} />
                    )}
                  </Box>
                  {columns.map((column) => {
                    const view = field.views.find(one => recordKey(one) === column.key);
                    const group = view && groups.find(one => one.views.includes(view));
                    return (
                      <Box component="td" key={column.key} sx={offered ? { ...cell, borderBottom: 0 } : cell}>
                        {view && group ? (
                          <ViewCell
                            field={field.field}
                            view={view}
                            group={group}
                            chosen={group.views.some(one => picked(field.field, one.membership_id))}
                            suggested={suggestedFor(field.field, group)}
                            experienceId={item.id}
                            onPick={() => pick(field.field, group.lead.membership_id)}
                          />
                        ) : <Typography variant="body2" color="text.disabled" component="span">—</Typography>}
                      </Box>
                    );
                  })}
                </tr>
                {offered && (
                  <ArticleNameChoice
                    title={offered} experienceId={item.id} columns={columns.length}
                    chosen={ownName !== null} onPick={pickArticleName}
                  />
                )}
                </Fragment>
                );
              })}
            </tbody>
          </Box>
        </Box>

        {quiet && <Typography color="text.secondary" sx={{ ...SMALL, mt: 1 }}>{quiet}</Typography>}

        <AnswerRefusal reason={answer.refusal} />
        {/* Current first, and neither coloured (#2650). */}
        <Stack direction="row" spacing={1} sx={{ mt: 2 }} flexWrap="wrap" useFlexGap>
          <AnswerButton variant="outlined" color="inherit" busy={answer.busy} onClick={() => { setOwnPicks({}); setPickedTitle(null); save(readersSee, SAID.keptCurrent, null); }}>
            Keep what readers see
          </AnswerButton>
          <AnswerButton variant="outlined" color="inherit" busy={answer.busy} disabled={changes === 0} onClick={() => save(chosen, SAID.saved)}>
            Save my choices
          </AnswerButton>
        </Stack>
      </CardContent>
    </Card>
  );
}
