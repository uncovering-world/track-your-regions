/**
 * Whom a place commemorates, and what its marker says (ADR-0277), on Map
 * mode's card and Discover's panel alike.
 *
 * On a famous person's marker each person has a line of their own that says
 * what happened there and when: "Elin Pelin lived, worked and died here", "Ada
 * Lovelace lived near here", "George Frideric Handel lived and died here,
 * 1723–1759". Where the inscription was read as no act, the line says "A place
 * in the life of J. R. R. Tolkien". A list a curator corrected there reads the same way (ADR-0279).
 * Under each stands who they were, "Austrian dramatist and poet (1791–1872)",
 * where Wikidata says it (#3363), and beside both is their portrait (ADR-0313).
 * On every other place the line is `CommemoratesLine`'s.
 *
 * Under it stands the inscription, in its own language and script, which tells
 * apart the nine plaques of Maurice Ravel. It is somebody else's text: drawn as
 * text, `dir="auto"`, as a quotation. `PlaceMapCredit` below it carries the
 * map's credit. A long one is folded (`foldedInscription`).
 */

import { useLayoutEffect, useState } from 'react';
import { Box, Link, Typography } from '@mui/material';
import type { ExperienceDetail } from '../../api/experiences';
import { foldedInscription, inscriptionText } from '../../utils/inscription';
import { safeHref } from '../../utils/safeHref';
import { CommemoratesLine } from './CommemoratesLine';
import { lifeWords, whoWords } from './lifeWords';
import { PersonPortrait } from './PersonPortrait';

/** One person: their portrait, what they did here, the name linked to their article as `CommemoratesLine` links it, and who they were under it. */
function LifeLine({ subject }: { subject: ExperienceDetail['commemorates'][number] }) {
  const { before, after } = lifeWords({ acts: subject.acts, near: subject.near, from: subject.from_year, until: subject.until_year });
  const href = safeHref(subject.article_url);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, '& + &': { mt: 1 } }}>
      <PersonPortrait name={subject.label} portrait={subject.portrait} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2">
          {before}
          {href ? (
            <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover" onClick={(event) => event.stopPropagation()}>
              {subject.label}
            </Link>
          ) : subject.label}
          {after}
        </Typography>
        {subject.description && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ lineHeight: 1.3 }}>{whoWords(subject.description)}</Typography>
        )}
      </Box>
    </Box>
  );
}

/** What the marker says, quoted as it stands. */
function Inscription({ text, mb, onHeightChange }: { text: string; mb: number; onHeightChange?: () => void }) {
  const [open, setOpen] = useState(false);
  // Before paint, so the rows under an open card in the list never overlap it.
  useLayoutEffect(() => { onHeightChange?.(); }, [open, text, onHeightChange]);
  const folded = foldedInscription(text);
  return (
    <Box component="figure" sx={{ m: 0, mb }}>
      <Typography component="figcaption" variant="caption" color="text.secondary">Inscription</Typography>
      <Typography
        component="blockquote"
        variant="body2"
        color="text.secondary"
        dir="auto"
        sx={{
          m: 0,
          paddingInlineStart: 1.25,
          borderInlineStart: '3px solid',
          borderColor: 'divider',
          whiteSpace: 'pre-line',
          overflowWrap: 'anywhere',
        }}
      >
        {open || folded === null ? text : folded}
      </Typography>
      {folded !== null && (
        <Link
          component="button"
          type="button"
          variant="caption"
          underline="hover"
          aria-expanded={open}
          onClick={(event) => { event.stopPropagation(); setOpen(!open); }}
        >
          {open ? 'Show less' : 'Show the whole inscription'}
        </Link>
      )}
    </Box>
  );
}

export function MarkedLives({ details, mb = 1.5, onHeightChange }: {
  details: Pick<ExperienceDetail, 'id' | 'commemorates' | 'metadata' | 'inscription_typed'> | undefined;
  mb?: number;
  /** Told before paint when the inscription opens or folds, where the card stands in a measured row. */
  onHeightChange?: () => void;
}) {
  if (!details) return null;
  const lives = details.commemorates.filter(subject => subject.acts);
  const others = details.commemorates.filter(subject => !subject.acts);
  const inscription = inscriptionText(details.metadata?.inscription, details.inscription_typed);
  return (
    <>
      {lives.length > 0 && (
        <Box sx={{ mb: inscription ? 1 : mb }}>
          {lives.map(subject => <LifeLine key={subject.qid} subject={subject} />)}
        </Box>
      )}
      <CommemoratesLine subjects={others} mb={mb} />
      {/* Keyed by the place: the panel is reused, and the next place's inscription opens folded. */}
      {inscription && <Inscription key={details.id} text={inscription} mb={mb} onHeightChange={onHeightChange} />}
    </>
  );
}
