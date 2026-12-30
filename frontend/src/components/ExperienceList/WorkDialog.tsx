import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Box, Button, Dialog, IconButton, Link, Typography, useMediaQuery, useTheme } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import EditNoteIcon from '@mui/icons-material/EditNote';
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import { safeHref } from '../../utils/safeHref';
import { wikipediaWords } from '../../utils/wikidataLinks';
import { claimLabel } from '../../utils/workClaims';
import { OtherCastsLine } from '../shared/OtherCastsLine';
import { FindOriginLine } from '../shared/FindOriginLine';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { LazyTripsSection, LazyVisitDateLine } from '../shared/lazyVisitTrips';
import { LIGHTBOX_WIDTH } from '../shared/PictureLightbox';
import { workRowKey } from '../shared/visitRemovals';
import { useReaderEdition } from '../shared/WikipediaArticleLink';
import { otherCopyWords, workLines, type WallWork } from './WorkTile';

interface WorkDialogProps<W extends WallWork> {
  /** The works of the list it was opened from, which it steps through. */
  works: readonly W[];
  /** How many the list holds, where it has not read them all. */
  total?: number;
  work: W;
  /** The place that shows it, which a trip added here names (#2653); null where several do and a trip is added from its own page. */
  venueId: number | null;
  seen: boolean;
  canTick: boolean;
  waits: boolean;
  onTick: (work: W, at: HTMLElement) => void;
  onShow: (workId: number) => void;
  onClose: () => void;
  /** A curator's way into correcting this work; absent for everyone else. */
  onCorrect?: (work: W) => void;
  /** Where it is shown, for a work opened from the wall of several places. */
  children?: ReactNode;
}

/** One work, large, with whose photograph it is and all the catalogue says of it, and the next one beside it. */
export function WorkDialog<W extends WallWork>({ works, total = works.length, work, venueId, seen, canTick, waits, onTick, onShow, onClose, onCorrect, children }: WorkDialogProps<W>) {
  const isPhone = useMediaQuery(useTheme().breakpoints.down('sm'));
  const at = works.findIndex(each => each.id === work.id);
  const step = (by: number) => { const next = works[at + by]; if (next) onShow(next.id); };
  const byKey = (event: KeyboardEvent) => {
    // A field and an open menu have arrows of their own: the date of a trip is chosen here.
    if (event.target instanceof Element && event.target.closest('input, [role="combobox"], [role="listbox"]')) return;
    if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
  };
  const claim = claimLabel(work.curated_fields);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" fullScreen={isPhone} onKeyDown={byKey} aria-labelledby={`work-${work.id}`}>
      <IconButton aria-label="Close" onClick={onClose} sx={{ position: 'absolute', top: 8, right: 8, zIndex: 1, bgcolor: 'background.raised', '&:hover': { bgcolor: 'background.shade200' } }}>
        <CloseIcon />
      </IconButton>
      <WorkPicture key={work.id} work={work} />
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
        <Typography id={`work-${work.id}`} variant="h5" component="h2" sx={{ textWrap: 'balance' }}>{work.name}</Typography>
        <Typography color="text.secondary" sx={{ mt: 0.25 }}>{workLines(work).join(' · ')}</Typography>
        <FindOriginLine content={work} />
        <OtherCastsLine content={work} whole />
        {children}
        {claim && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{claim}</Typography>}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, mt: 2 }}>
          {canTick && (
            <Button variant="contained" color={seen ? 'success' : 'primary'} aria-pressed={seen} disabled={waits} startIcon={seen ? <CheckIcon /> : undefined} onClick={event => onTick(work, event.currentTarget)}>
              {seen ? 'Seen' : 'I saw it'}
            </Button>
          )}
          <WorkArticle key={work.id} work={work} />
          {onCorrect && <Button color="inherit" startIcon={<EditNoteIcon />} onClick={() => onCorrect(work)}>Correct this work</Button>}
        </Box>
        {canTick && <LazyVisitDateLine at={workRowKey(work.id)} />}
        {canTick && seen && venueId !== null && <LazyTripsSection visitOf={{ of: 'work', id: work.id }} venueId={venueId} />}
      </Box>
      {works.length > 1 && (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 'auto', px: { xs: 1, sm: 2 }, py: 1, borderTop: 1, borderColor: 'divider' }}>
          <Button color="inherit" startIcon={<NavigateBeforeIcon />} disabled={at <= 0} onClick={() => step(-1)}>Previous</Button>
          <Typography color="text.secondary" aria-live="polite">{`${at + 1} of ${total.toLocaleString()}`}</Typography>
          <Button color="inherit" endIcon={<NavigateNextIcon />} disabled={at === works.length - 1} onClick={() => step(1)}>Next</Button>
        </Box>
      )}
    </Dialog>
  );
}

/** The picture whole on a ground of one height, so stepping from a portrait to a landscape moves nothing under it. */
function WorkPicture({ work }: { work: WallWork }) {
  const [failed, setFailed] = useState(false);
  const otherCopy = otherCopyWords(work, 'whole');
  const url = extractImageUrl(work.image_url);
  const src = url ? toThumbnailUrl(url, LIGHTBOX_WIDTH) : '';
  if (!src) return <Box sx={{ height: 48, flexShrink: 0 }} />;
  if (failed) {
    return (
      <Typography color="text.secondary" sx={{ px: { xs: 2, sm: 3 }, pt: 7, pb: 2 }}>
        This picture could not be loaded. Its source may no longer be serving it.
      </Typography>
    );
  }
  return (
    <Box sx={{ flexShrink: 0 }}>
      <Box sx={{ height: 'min(56vh, 620px)', bgcolor: 'background.shade100' }}>
        <Box component="img" src={src} alt={work.name} onError={() => setFailed(true)} sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain' }} />
      </Box>
      <Box sx={{ px: { xs: 2, sm: 3 }, pt: 0.5 }}>
        <ImageCreditLine credit={work.image_credit} surface="full" />
        {otherCopy && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{otherCopy}</Typography>}
      </Box>
    </Box>
  );
}

/** The article a works run chose (#1608, #2717), in the reader's first language where its item has one (#2209); no link where none is stored. */
function WorkArticle({ work }: { work: WallWork }) {
  const edition = useReaderEdition(work.wikipedia_url);
  const article = safeHref(edition?.url ?? work.wikipedia_url);
  if (!article) return null;
  const words = wikipediaWords(edition, work.wikipedia_url);
  return <Link href={article} target="_blank" rel="noopener noreferrer" aria-label={`${work.name} on ${words}`}>{words}</Link>;
}
