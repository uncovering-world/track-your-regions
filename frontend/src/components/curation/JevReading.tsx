/**
 * What Jev makes of a review card's question (ADR-0087), said the same way on every card (#2188).
 *
 * Jev answers a closed question with the option it picks and a confidence, which is the margin
 * over its other options. A low margin is a near coin toss rather than a weak yes, so a card says
 * a level and never the figure: Jev is sure at `JEV_LEVELS.sure` or more, leans from
 * `JEV_LEVELS.leaning`, and does not know below that (`readingLevel`). The figure is the admin's,
 * in a tooltip behind the words, and a curator never reads it.
 *
 * Where a reading contradicts the card's own hard evidence, the card says that Jev disagrees with
 * it in place of the suggestion (`disagrees`): Jev reads the evidence, and the evidence wins.
 *
 * The review page introduces Jev once, by the first reading on it, behind ⓘ (`JevIntroProvider`,
 * mounted by `ReviewBench`). A reading drawn outside it carries no ⓘ.
 */

import {
  createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { Box, Tooltip } from '@mui/material';
import { useAuth } from '../../hooks/useAuth';
import { HelpHint } from './HelpHint';

/**
 * Where each level starts on the margin Jev returns. One constant, so that the calibration on
 * curators' answers (#929) moves every card's levels at once.
 */
export const JEV_LEVELS = { sure: 0.5, leaning: 0.2 } as const;

export type JevLevel = 'sure' | 'leaning' | 'unknown';

/** The level a reading is said at. */
export function readingLevel(confidence: number): JevLevel {
  if (confidence >= JEV_LEVELS.sure) return 'sure';
  if (confidence >= JEV_LEVELS.leaning) return 'leaning';
  return 'unknown';
}

/**
 * How sure Jev has to be before a card acts on its reading: the one-button confirmation of the
 * component-items card takes a candidate from here, and a line about an arriving place, a hint
 * moved last and the sources card's *suggested* mark are drawn from here. At 0.9 or more Jev's
 * answers agreed with independent labels on 99 % of a thousand entries (#1249's measurement),
 * against 92 % over all of them. It lies inside the *sure* level, so a control that takes this set
 * names it by other words than the level's.
 */
export const JEV_SURE = 0.9;

/** What Jev is, behind the ⓘ by the first reading on the review page. */
export const JEV_INTRO = "A model that reads this card's evidence and suggests an answer. It does not decide.";

/** A reading under the leaning level, whatever it picked. */
export const JEV_DOES_NOT_KNOW = 'Jev does not know';

/** A reading that contradicts the card's own hard evidence, in place of the suggestion. */
export const JEV_DISAGREES = "Jev disagrees with the card's evidence";

/**
 * A reading's words at its level: `sure` where Jev is sure (by default "Jev is sure: the same
 * place"), "Jev leans to the same place" where it leans, and that it does not know below that.
 */
export function levelWords(confidence: number, what: string, sure = `Jev is sure: ${what}`): string {
  switch (readingLevel(confidence)) {
    case 'sure': return sure;
    case 'leaning': return `Jev leans to ${what}`;
    case 'unknown': return JEV_DOES_NOT_KNOW;
  }
}

/**
 * `levelWords` for words that hold markup: a place's name set apart in bold
 * inside the sentence (#3081), which a string cannot carry.
 */
export function levelNode(confidence: number, what: ReactNode): ReactNode {
  switch (readingLevel(confidence)) {
    case 'sure': return <>Jev is sure: {what}</>;
    case 'leaning': return <>Jev leans to {what}</>;
    case 'unknown': return JEV_DOES_NOT_KNOW;
  }
}

/**
 * What Jev makes of a candidate or a hint: the component's own place or another; and, for a
 * candidate item, a part inside the component or a wider place that holds it (#1944).
 */
const PLACE_WORDS = {
  same: 'the same place',
  other: 'another place',
  part_of: 'a part inside the component',
  contains: 'a wider place that holds the component',
} as const;

/** A reading that the facts Jev was sent do not decide, whatever its level. */
export const JEV_FACTS_DO_NOT_DECIDE = 'Jev cannot tell from these facts';

/** Jev's reading of whether a candidate or a hint is the component's place, at its level. */
export function placeReadingWords(
  judgement: { judgement: keyof typeof PLACE_WORDS | 'unsure'; confidence: number },
): string {
  if (judgement.judgement === 'unsure') return JEV_FACTS_DO_NOT_DECIDE;
  return levelWords(judgement.confidence, PLACE_WORDS[judgement.judgement]);
}

/** The ⓘ the first reading on the review page claims: its owner, and how a reading claims it. */
interface IntroSlot {
  owner: string | null;
  claim: (id: string, at: HTMLElement) => () => void;
}

const JevIntroContext = createContext<IntroSlot | null>(null);

/** Whether `a` stands before `b` in the document. */
const precedes = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/**
 * Lets the first reading on the page carry the ⓘ that introduces Jev. First is by the page's
 * order, not by which reading arrived first: readings come from separate calls, and the one at
 * the top is the one a curator meets first.
 */
export function JevIntroProvider({ children }: { children: ReactNode }) {
  const claims = useRef(new Map<string, HTMLElement>());
  const [owner, setOwner] = useState<string | null>(null);
  const settle = useCallback(() => {
    let first: [string, HTMLElement] | undefined;
    for (const claim of claims.current) {
      if (!first || precedes(claim[1], first[1])) first = claim;
    }
    setOwner(first?.[0] ?? null);
  }, []);
  const claim = useCallback((id: string, at: HTMLElement) => {
    claims.current.set(id, at);
    settle();
    return () => {
      claims.current.delete(id);
      settle();
    };
  }, [settle]);
  const slot = useMemo(() => ({ owner, claim }), [owner, claim]);
  return <JevIntroContext.Provider value={slot}>{children}</JevIntroContext.Provider>;
}

/**
 * One reading, inline in the line the caller draws it in: its words, the figure behind them for
 * an admin, and the ⓘ where it is the first on the review page. Where `disagrees`, the words are
 * the disagreement, and the admin reads what Jev said behind them.
 */
export function JevReading({ confidence, words, disagrees = false, intro = true }: {
  confidence: number;
  /** What the reading says, at its level: `levelWords` or `levelNode`, or a line's own words where the line is drawn only from `JEV_SURE`. */
  words: ReactNode;
  /** The reading contradicts the card's own hard evidence. */
  disagrees?: boolean;
  /**
   * Whether this reading may carry the ⓘ: not where it stands inside a `<label>`, which may hold
   * no button, so the ⓘ goes to the next reading on the page.
   */
  intro?: boolean;
}) {
  const { isAdmin } = useAuth();
  const slot = useContext(JevIntroContext);
  const claim = intro ? slot?.claim : undefined;
  const id = useId();
  const at = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => (claim && at.current ? claim(id, at.current) : undefined), [claim, id]);

  const shown = disagrees ? JEV_DISAGREES : words;
  const percent = `${Math.round(confidence * 100)} %`;
  const behind = disagrees ? <>{words} · confidence {percent}</> : `Confidence ${percent}`;
  return (
    <Box component="span" ref={at}>
      {isAdmin ? (
        <Tooltip title={behind} describeChild>
          <Box component="span" tabIndex={0}>{shown}</Box>
        </Tooltip>
      ) : shown}
      {slot?.owner === id && (
        <>
          {' '}
          {/* Inside a row that picks on a click: opening the intro picks nothing. */}
          <Box component="span" onClick={(event) => event.stopPropagation()}>
            <HelpHint icon="info" text={JEV_INTRO} label="What Jev is" />
          </Box>
        </>
      )}
    </Box>
  );
}
