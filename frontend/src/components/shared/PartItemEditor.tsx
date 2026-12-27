/**
 * A serial site's part's Wikidata item, corrected on the part's own card
 * (#1944): the item gives the part its picture, subtitle, Wikipedia
 * article and official website, and a part whose reference led to something wider — the Praetorium
 * of Cologne showing a church of the Roman city — is given another item, has
 * it taken off, or hands it back to the run. Each act opens one step that
 * shows the part's fields now and after, and saves with a button that says
 * what it saves. Nothing is drawn for a place that is no part.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Chip, Link, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchPartItems, previewPartItem, releasePartItem, setPartItem, type PartItemPreview, type PartItems,
} from '../../api/curation';
import type { ImageCredit } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl, wikipediaTitleWords } from '../../utils/wikidataLinks';
import { heldPartsSentence } from './heldPartsWords';
import { DenseThumbnail } from './DenseThumbnail';

/** What the part shows now, off the dialog's own read. */
export interface PartShown {
  name: string;
  imageUrl: string | null;
  imageCredit: ImageCredit | null;
  subtitle: string | null;
  wikipediaUrl: string | null;
  website: string | null;
}

type Record = PartItems['records'][number];
type Field = PartItems['keeps'][number]['field'];
type KeptBecause = PartItems['keeps'][number]['because'];
type Step = 'give' | 'take-off' | 'release';

const ITEM_SHAPE = /^Q[1-9]\d{0,11}$/;

/** An item linked to its Wikidata page, or its words alone where no safe address is made of it. */
function ItemLink({ item, children }: { item: string; children: string }) {
  const href = safeHref(wikidataItemUrl(item));
  return href ? <Link href={href} target="_blank" rel="noopener noreferrer">{children}</Link> : <>{children}</>;
}

function None({ children = 'none' }: { children?: string }) {
  return <Typography variant="body2" component="span" color="text.disabled" sx={{ fontStyle: 'italic' }}>{children}</Typography>;
}

const KEPT_BECAUSE: { [because in KeptBecause]: string } = {
  curator: 'Edited by a curator',
  kind: 'Kept: this place has a kind of its own',
};

/** One field's row of the step's table: now and after, a field the part keeps shown as kept, and why. */
function FieldRow({ label, now, after, kept }: { label: string; now: React.ReactNode; after: React.ReactNode; kept: KeptBecause | null }) {
  return (
    <TableRow>
      <TableCell sx={{ color: 'text.secondary', width: 110 }}>{label}</TableCell>
      <TableCell>{now}</TableCell>
      <TableCell>{kept ? <><None>stays</None><Typography variant="caption" display="block" color="text.secondary">{KEPT_BECAUSE[kept]}</Typography></> : after}</TableCell>
    </TableRow>
  );
}

/**
 * The part's picture, subtitle, article and website now and after the write: `after`
 * the item named, or `from`, said in place of each field the part takes from
 * another site's chosen item on a release.
 */
function NowAndAfter({ shown, after, keeps, from }: {
  shown: PartShown; after: PartItemPreview | null; keeps: PartItems['keeps']; from?: string;
}) {
  const kept = (field: Field) => keeps.find(keep => keep.field === field)?.because ?? null;
  const text = (value: string | null, emptyWord?: string) => (value ? value : <None>{emptyWord}</None>);
  // An address has no blanks to break at, and the step is narrow.
  const address = (value: string | null) => (value ? <Box component="span" sx={{ overflowWrap: 'anywhere' }}>{value}</Box> : <None />);
  const later = (node: React.ReactNode) => (from ? <Typography variant="caption" color="text.secondary">{from}</Typography> : node);
  return (
    <Table size="small" sx={{ mb: 1 }}>
      <TableHead>
        <TableRow><TableCell /><TableCell>Now</TableCell><TableCell>After</TableCell></TableRow>
      </TableHead>
      <TableBody>
        <FieldRow
          label="Picture"
          kept={kept('image_url')}
          now={shown.imageUrl ? <DenseThumbnail imageUrl={shown.imageUrl} credit={shown.imageCredit} title={shown.name} width={72} height={54} /> : <None />}
          after={later(after?.imageUrl
            ? <DenseThumbnail imageUrl={after.imageUrl} credit={after.imageCredit} title={after.label ?? after.item} width={72} height={54} />
            : <None />)}
        />
        <FieldRow label="Subtitle" kept={kept('subtitle')} now={text(shown.subtitle)} after={later(text(after?.description ?? null, after ? 'none in English' : 'none'))} />
        <FieldRow
          label="Wikipedia"
          kept={kept('metadata.wikipediaUrl')}
          now={text(shown.wikipediaUrl ? wikipediaTitleWords(shown.wikipediaUrl) : null)}
          after={later(text(after?.articleUrl ? wikipediaTitleWords(after.articleUrl) : null))}
        />
        <FieldRow
          label="Official website"
          kept={kept('metadata.website')}
          now={address(shown.website)}
          after={later(address(after?.websiteUrl ?? null))}
        />
      </TableBody>
    </Table>
  );
}

/** The step's last line: one contained button that says what it saves, Cancel at the right. */
function SaveBar({ label, disabled, busy, onSave, onCancel }: {
  label: string; disabled: boolean; busy: boolean; onSave: () => void; onCancel: () => void;
}) {
  return (
    <Stack direction="row" alignItems="center" spacing={1}>
      <Button variant="contained" size="small" disabled={disabled} onClick={onSave}>{label}</Button>
      <Box sx={{ flex: 1 }} />
      {/* Held while a write is on its way, so a step closes only on its own answer. */}
      <Button size="small" disabled={busy} onClick={onCancel}>Cancel</Button>
    </Stack>
  );
}

function GiveStep({ experienceId, record, shown, keeps, pending, onSave, onCancel }: {
  experienceId: number; record: Record; shown: PartShown; keeps: PartItems['keeps']; pending: boolean;
  onSave: (item: string) => void; onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  const item = typed.trim().toUpperCase();
  const valid = ITEM_SHAPE.test(item) && item !== record.item;
  const preview = useQuery({
    queryKey: queryKeys.experience.partItemPreview(experienceId, record.recordId, item),
    queryFn: () => previewPartItem(experienceId, record.recordId, item),
    enabled: valid,
    staleTime: 300_000,
    retry: false,
  });
  const found = valid ? preview.data : undefined;
  return (
    <>
      <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mb: 1 }}>Which Wikidata item is this part?</Typography>
      <TextField
        size="small" fullWidth label="Wikidata item" placeholder="Q12345" value={typed}
        onChange={e => setTyped(e.target.value)} sx={{ mb: 1 }}
        helperText={typed !== '' && !ITEM_SHAPE.test(item) ? 'An item is a Q and its number, as Wikidata shows it' : ' '}
      />
      {valid && preview.isLoading && <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Reading {item} from Wikidata…</Typography>}
      {valid && preview.isError && <Alert severity="error" sx={{ mb: 1 }}>{(preview.error as Error).message}</Alert>}
      {found && (
        <>
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1, mb: 1 }}>
            <DenseThumbnail imageUrl={found.imageUrl} credit={found.imageCredit} title={found.label ?? found.item} width={80} height={60} reserve />
            <Box>
              <Typography variant="body2">
                <ItemLink item={found.item}>{found.label ?? found.item}</ItemLink> · {found.item}
              </Typography>
              {found.description && <Typography variant="body2" color="text.secondary">{found.description}</Typography>}
              {found.metres !== null && (
                <Typography variant="caption" color="text.secondary">
                  {found.metres.toLocaleString()} m from the part’s point on the World Heritage List
                </Typography>
              )}
            </Box>
          </Stack>
          {found.heldBy && (
            <Alert severity="warning" sx={{ mb: 1 }}>
              {found.item} is already {found.heldBy.name}. Merge the two if they are one place, or take it off there first.
            </Alert>
          )}
          <NowAndAfter shown={shown} after={found} keeps={keeps} />
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
            {record.item ? `Kept as your choice: the next run does not put ${record.item} back.` : 'Kept as your choice: no run changes it.'}
          </Typography>
        </>
      )}
      <SaveBar
        label={found ? `Save: this part is ${found.item}` : 'Save'}
        disabled={!found || found.heldBy !== null || pending}
        onSave={() => found && onSave(found.item)}
        busy={pending}
        onCancel={onCancel}
      />
    </>
  );
}

/** What a released part's fields become where another site's record of it holds a curator's choice; undefined where none does. */
function fromOtherChoice(choice: Record['otherChoice']): string | undefined {
  if (!choice) return undefined;
  return choice.item ? `${choice.item}’s, chosen in ${choice.siteName}` : `none: no item was chosen in ${choice.siteName}`;
}

function RecordItem({ experienceId, record, shown, keeps }: { experienceId: number; record: Record; shown: PartShown; keeps: PartItems['keeps'] }) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step | null>(null);
  const done = async () => {
    setStep(null);
    // The part's picture and subtitle show on every list and card that holds it.
    invalidateExperiences(queryClient, { experienceId });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.partItems(experienceId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.identifiers(experienceId) }),
      // Each site's card draws its parts' pictures from its own locations read, and a part may be in several.
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.locationsAll }),
    ]);
  };
  const save = useMutation({
    mutationFn: (item: string | null) => setPartItem(experienceId, record.recordId, { item, shown: record.item }),
    onSuccess: done,
  });
  const release = useMutation({
    mutationFn: () => releasePartItem(experienceId, record.recordId, record.item),
    onSuccess: done,
  });
  const failure = save.error ?? release.error;
  const pending = save.isPending || release.isPending;
  // A step starts or ends with no refusal of the step before it still shown.
  const open = (next: Step | null) => {
    save.reset();
    release.reset();
    setStep(next);
  };
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1, mb: 1 }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography variant="body2" color="text.secondary">Wikidata item</Typography>
        {record.item
          ? <Typography variant="body2" component="span"><ItemLink item={record.item}>{record.item}</ItemLink></Typography>
          : <None />}
        {record.chosen && <Chip size="small" label="a curator’s choice" variant="outlined" />}
      </Stack>
      <Typography variant="caption" color="text.secondary" display="block">
        Part {record.ref} of {record.siteName}. Its item gives it a picture, a subtitle, a Wikipedia article and an official website.
      </Typography>
      {record.item && heldPartsSentence(record.holds) && (
        // Shown, never refused (#1944): the curator corrects it with the buttons below.
        <Alert severity="warning" sx={{ mt: 1 }}>{heldPartsSentence(record.holds)} It may name more than this part.</Alert>
      )}
      {failure && <Alert severity="error" sx={{ mt: 1 }}>{(failure as Error).message}</Alert>}
      {step === null && (
        <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
          <Button size="small" variant="outlined" onClick={() => open('give')}>
            {record.item ? 'Give this part another item' : 'Give this part an item'}
          </Button>
          {record.item && <Button size="small" variant="outlined" onClick={() => open('take-off')}>Take it off this part</Button>}
          {record.chosen && <Button size="small" variant="outlined" onClick={() => open('release')}>Let the run decide again</Button>}
        </Stack>
      )}
      {step !== null && (
        <Box sx={{ border: 1, borderColor: 'primary.main', borderRadius: 1, p: 1.5, mt: 1 }}>
          {step === 'give' && (
            <GiveStep
              experienceId={experienceId} record={record} shown={shown} keeps={keeps} pending={pending}
              onSave={item => save.mutate(item)} onCancel={() => open(null)}
            />
          )}
          {step === 'take-off' && (
            <>
              <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mb: 1 }}>Take {record.item} off this part?</Typography>
              <NowAndAfter shown={shown} after={null} keeps={keeps} />
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
                Kept as your choice: the next run does not put it back.
              </Typography>
              <SaveBar label={`Save: take ${record.item} off`} disabled={pending} busy={pending} onSave={() => save.mutate(null)} onCancel={() => open(null)} />
            </>
          )}
          {step === 'release' && (
            <>
              <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mb: 1 }}>Let the run decide this part’s item again?</Typography>
              <NowAndAfter shown={shown} after={null} keeps={keeps} from={fromOtherChoice(record.otherChoice)} />
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
                {record.otherChoice
                  ? `The next run gives this record the item its World Heritage reference leads to. The part shows what a curator chose for it in ${record.otherChoice.siteName}.`
                  : 'Until the next run, which gives this part the item its World Heritage reference leads to, with that item’s picture.'}
              </Typography>
              <SaveBar label="Save: let the run decide" disabled={pending} busy={pending} onSave={() => release.mutate()} onCancel={() => open(null)} />
            </>
          )}
        </Box>
      )}
    </Box>
  );
}

/** A part's items, one per record of it in a site; nothing for a place that is no part. */
export function PartItemEditor({ experienceId, shown }: { experienceId: number; shown: PartShown }) {
  const query = useQuery({
    queryKey: queryKeys.experience.partItems(experienceId),
    queryFn: () => fetchPartItems(experienceId),
    staleTime: 30_000,
  });
  // A read that failed is said, not taken for a place that is no part: the curator would lose the acts unawares.
  if (query.isError) {
    return (
      <Alert
        severity="error" sx={{ mb: 1 }}
        action={<Button color="inherit" size="small" onClick={() => query.refetch()}>Try again</Button>}
      >
        Could not read this part’s items: {query.error.message}
      </Alert>
    );
  }
  const records = query.data?.records ?? [];
  if (records.length === 0) return null;
  return (
    <Box sx={{ mb: 1 }}>
      {records.map(record => (
        <RecordItem key={record.recordId} experienceId={experienceId} record={record} shown={shown} keeps={query.data?.keeps ?? []} />
      ))}
    </Box>
  );
}
