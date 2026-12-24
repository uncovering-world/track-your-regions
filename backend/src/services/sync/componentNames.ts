/**
 * A World Heritage component's name as this project reads it, for the run that
 * writes it and for the reference its parts' years are measured against
 * (`partYears/reference.ts`), which holds the names as the list gives them.
 */

import { capitalizedName, untypeset } from '@tyr/shared/labels';
import { feedText } from './unescoText.js';

/**
 * A component's name as text: read once, the feed's markup read, the list's
 * typesetting defects mended (`untypeset`, #1965, ADR-0147) and its first
 * letter a capital (`capitalizedName`, ADR-0160): the list names the rock-art
 * shelters of the Mediterranean Basin *mas de Torres* and *marmalo I*. Mended
 * here and not in `feedText`, which a site's own name goes through as well:
 * the source's view of a site (`reported_*`) keeps what the list says.
 */
export function componentText(name: string): string {
  return capitalizedName(untypeset(feedText(readOnce(name))));
}

/**
 * A name the portal sends decoded twice, read once (#1405): Birka and
 * Hovgården's component comes as "HovgÃ¥rden", the two UTF-8 bytes of "å"
 * read as two Latin-1 characters. A name with such a pair, every character of
 * it a byte, whose bytes are well-formed UTF-8, is that UTF-8; anything else —
 * a name that merely holds an "Ã", or bytes that do not decode — is kept.
 */
function readOnce(name: string): string {
  if (!/[\u00C2-\u00DF][\u0080-\u00BF]/.test(name) || /[^\u0000-\u00FF]/.test(name)) return name;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(name, 'latin1'));
  } catch {
    return name;
  }
}
