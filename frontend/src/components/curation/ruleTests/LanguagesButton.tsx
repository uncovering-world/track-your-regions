/**
 * A place's count of Wikipedia languages as a button that lists them (#2179):
 * each language named in its own words (*Deutsch*, *Русский*, `editionLanguageName`)
 * and linking the place's article there. Cathedral Square's 15 open on English,
 * Русский, Deutsch and the rest.
 *
 * The list came with the figures, so the popover reads nothing when it opens.
 * It behaves as the Wikivoyage articles' button does (`GuideArticlesButton`):
 * a button rather than a hover, so a touch screen and a keyboard reach it, and
 * Escape, a click outside or the close button closes it.
 */

import { useId, useState, type MouseEvent } from 'react';
import { Box, IconButton, Link, Popover, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { articleEdition } from '@tyr/shared/wikipedia';
import type { AdmissionFigures } from '../../../api/admissionFigures';
import { editionLanguageName } from '../../../utils/editionLanguageNames';
import { safeHref } from '../../../utils/safeHref';
import { testFigure } from './ruleTestWords';
import { placeInSentence } from '@tyr/shared/commemorates';

type Language = AdmissionFigures['languages'][number];

/** The language an edition's articles are in: `simple` is English, `zh-min-nan` its own code. */
const languageOf = (language: Language): string => articleEdition(language.url)?.language ?? language.host;

function LanguageLine({ language }: { language: Language }) {
  const code = languageOf(language);
  const href = safeHref(language.url);
  const name = editionLanguageName(code);
  return (
    <Box component="li" sx={{ py: 0.25, breakInside: 'avoid' }}>
      {href ? (
        <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover" variant="body2" lang={code} title={language.title}>
          {name}
        </Link>
      ) : <Typography variant="body2" component="span" lang={code}>{name}</Typography>}
    </Box>
  );
}

export function LanguagesButton({ count, languages, placeName }: {
  /** The editions the rule counted. */
  count: number;
  /** The editions the copy holds, each with its article; it may lag the count by a run. */
  languages: AdmissionFigures['languages'];
  placeName: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const popoverId = useId();
  const headingId = useId();
  const open = anchor !== null;
  const sorted = [...languages].sort((a, b) => editionLanguageName(languageOf(a)).localeCompare(editionLanguageName(languageOf(b))));
  return (
    <>
      <Link
        component="button"
        type="button"
        underline="always"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label={`${testFigure(count)} Wikipedia languages, the articles about ${placeInSentence(placeName)}`}
        onClick={(event: MouseEvent<HTMLElement>) => setAnchor(event.currentTarget)}
        sx={{ font: 'inherit', verticalAlign: 'baseline', textDecorationStyle: 'dotted' }}
      >
        {`${testFigure(count)} ▾`}
      </Link>
      <Popover
        id={popoverId}
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-labelledby': headingId,
            sx: { p: 1.5, width: 420, maxWidth: 'calc(100vw - 32px)' },
          },
        }}
      >
        <Stack direction="row" alignItems="flex-start" spacing={1} sx={{ mb: 1 }}>
          <Typography id={headingId} variant="subtitle2" sx={{ flex: 1, minWidth: 0 }}>
            {`Wikipedia in ${testFigure(count)} ${count === 1 ? 'language' : 'languages'}`}
          </Typography>
          <IconButton size="small" aria-label="Close" onClick={() => setAnchor(null)} sx={{ mt: -0.5, mr: -0.5 }}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
        {sorted.length === 0 ? (
          <Typography variant="body2">
            The articles are not listed yet. They appear after the kind’s next run.
          </Typography>
        ) : (
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', columns: '3 120px', maxHeight: 320, overflowY: 'auto' }}>
            {sorted.map((language) => <LanguageLine key={language.host} language={language} />)}
          </Box>
        )}
      </Popover>
    </>
  );
}
