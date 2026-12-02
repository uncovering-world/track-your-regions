/**
 * A Wikipedia link in the reader's language (#2209).
 *
 * The catalogue links one article per place, part and work: English for a
 * place, and for a work the one its run chose, English where it has one and
 * otherwise in another language (#2717). A reader who reads another language
 * first is offered the same item's article in the first of their languages it
 * has: `useReaderEdition` asks for it. The link's words say which language it
 * opens in, in that language's own name — "Wikipedia (Русский)", "Wikipedia
 * (Deutsch)" — since a reader who chose Russian and German should see which
 * one they got, and whoever follows a German article reads German. Where the
 * item has none of the reader's languages, or while the answer is on its way,
 * the stored link stands. Only Wikipedia articles are asked about; any other
 * address is left as it is.
 *
 * A curator's screens keep the stored article as the reference, since that is
 * what the catalogue holds and what a review row proposes, and offer the
 * reader's edition beside it (`ReaderEditionBeside`).
 */

import { useEffect, useState } from 'react';
import { Link } from '@mui/material';
import { fetchReaderEdition, type ReaderEdition } from '../../api/wikipediaEditions';
import { useReadingLanguages } from '../../hooks/useReadingLanguages';
import { ownLanguageName } from '../../utils/readingLanguages';
import { safeHref } from '../../utils/safeHref';
import { articleLanguage } from '../../utils/wikidataLinks';

/**
 * Each article's answer for each list of languages, for the page's life: an
 * edition does not change while a page is open, and a list scrolled back into
 * view asks nothing. A failed read is forgotten, so the next render asks again.
 * Kept here rather than in the query cache, so a link renders anywhere, a
 * provider or none.
 */
const answers = new Map<string, Promise<ReaderEdition | null>>();

/** The article's edition in the reader's first language ahead of English, or null for the stored link. */
export function useReaderEdition(article: string | null | undefined): ReaderEdition | null {
  const { order } = useReadingLanguages();
  const linked = articleLanguage(article) ? article! : null;
  const languages = order.slice(0, order.indexOf('en')).join(',');
  const key = linked && languages ? `${languages}|${linked}` : null;
  const [answer, setAnswer] = useState<{ key: string; edition: ReaderEdition | null } | null>(null);
  useEffect(() => {
    if (!key || !linked) return undefined;
    let live = true;
    let asked = answers.get(key);
    if (!asked) {
      asked = fetchReaderEdition(linked, languages.split(',')).catch(() => {
        answers.delete(key);
        return null;
      });
      answers.set(key, asked);
    }
    asked.then((edition) => { if (live) setAnswer({ key, edition }); }, () => undefined);
    return () => { live = false; };
  }, [key, linked, languages]);
  return answer && answer.key === key ? answer.edition : null;
}

/** The reader's edition of an English article, as a small link beside it on a curator's screen; nothing where it is English. */
export function ReaderEditionBeside({ article }: { article: string | null | undefined }) {
  const edition = useReaderEdition(article);
  const href = safeHref(edition?.url ?? null);
  if (!edition || !href) return null;
  return (
    <Link href={href} target="_blank" rel="noopener noreferrer" variant="caption" underline="hover"
      aria-label={`The same article in ${ownLanguageName(edition.language)}`}>
      {`(${ownLanguageName(edition.language)})`}
    </Link>
  );
}
