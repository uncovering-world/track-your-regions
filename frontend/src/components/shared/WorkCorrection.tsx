/**
 * A curator's correction to one work: its title, who made it, when, and which
 * photograph it is shown by.
 *
 * The body of `WorkPreviewDialog` wherever a curator may correct the work it
 * shows, and only the body — the dialog decides where a work can be looked at,
 * this decides what a correction says and sends. One mode, opened already
 * editing, as the point's form is (#583): there is no look to go back to.
 *
 * The two questions it exists for are different in kind. **An attribution can be
 * wrong**: the *Borghese Gladiator* in the Louvre is credited to Nicolas Cordier,
 * who restored one of its arms in the 17th century, where Agasias of Ephesus
 * carved it — and the credit under its own photograph on Commons says so. **Or
 * the order can be unvouched for**, which is not the same thing at all: the
 * stored order is a query planner's rather than the source's (ADR-0040), so a
 * work of three reads "3 artists" until somebody says who led it. The second is
 * a claim with nothing changed, which is why "Confirm these makers" is an action
 * of its own rather than something only an edit can produce — without it a
 * curator looking at an order that is already right has nothing to press, and
 * `work-makers-unconfirmed` in Catalogue Checks goes on counting the work.
 *
 * The picture is corrected here, with the credit that belongs to it. The
 * endpoint resolves the credit from Commons for whatever address this sends and
 * writes the two in one statement (ADR-0043), so the form neither asks for a
 * credit nor shows the stored one under an address that is not yet saved — the
 * rule `PictureWithCredit` is built on (#801).
 *
 * Sends only what changed. The endpoint refuses an empty body, so a save with
 * nothing to say is not offered rather than refused.
 *
 * The mutation lives here rather than in the caller, so the invalidation does
 * too — and it has to reach further than a place's. `invalidateExperiences`
 * drops the caches of the object the curator came from; a work is one row shared
 * by every museum showing it (ADR-0025 decision 2), so every museum's contents
 * list is dropped beside them, or the promise this form makes about the reach
 * would be false on the next card opened in the same session.
 */

import { Alert, Button, Stack, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { editWork, type WorkEditResult } from '../../api/curation';
import type { ImageCredit } from '../../api/experiences';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { allAttributed, creators } from '../../utils/creatorList';
import { reachOutcome, WorkReach } from './WorkReach';
import { madeWords } from './periodWords';
import { correctedMade } from '@tyr/shared/lifetime';
import { queryKeys } from '../../api/queryKeys';
import { sameNames, sameOrder, useWorkFields, WorkFields, type Correction } from './WorkFields';
import type { WorkToCorrect } from './workToCorrect';

/** What became of the makers: "confirmed as Raphael", "attributed to Francisco Goya". */
function makersOutcome(work: WorkToCorrect, artists: string[], attributed: string[]): string {
  const named = creators(artists, attributed, 'inside');
  if (!named) return 'left with no maker recorded';
  if (sameOrder(artists, work.artists) && sameNames(attributed, work.attributedArtists)) return `confirmed as ${named}`;
  return allAttributed(artists, attributed) ? named : `made by ${named}`;
}

/**
 * A saved picture by whose it is, read off the reply rather than promised:
 * Commons may name nobody, or may not answer inside the five seconds the
 * endpoint waits, and a picture the catalogue shows with no credit is worth
 * saying out loud. A credit may hold a licence and no name, so the name decides.
 */
const pictureWords = (credit: ImageCredit | null | undefined): string =>
  (credit?.author ? `a picture by ${credit.author}` : 'a picture no photographer could be found for');

/** What the curator changed, as one line for wherever the caller reports its answers. */
export function correctionOutcome(work: WorkToCorrect, correction: Correction, reply: WorkEditResult): string {
  const changes: string[] = [];
  if (correction.name !== undefined) changes.push(`retitled “${correction.name}”`);
  if (correction.artists !== undefined) changes.push(makersOutcome(work, correction.artists, correction.attributedArtists ?? []));
  if (correction.made !== undefined) {
    changes.push(correction.made === null
      ? 'left undated'
      : `dated ${madeWords(correctedMade(work.made, correction.made))}`);
  }
  if (correction.copyImageUrl !== undefined) {
    const museum = work.ownCopy?.museum ?? work.museumName;
    changes.push(correction.copyImageUrl === ''
      ? `shown at ${museum} by the shared picture`
      : `given ${pictureWords(reply.copyImageCredit)} of the copy at ${museum}`);
  }
  if (correction.imageUrl !== undefined) {
    changes.push(correction.imageUrl === '' ? 'left without a picture' : `given ${pictureWords(reply.imageCredit)}`);
  }
  const sentences = [`${work.name}: ${changes.join(', ')}.`];
  sentences.push(`The source will no longer overwrite ${claimedFields(reply.claimed)}.`);
  // The picture of one museum's own copy is that museum's alone (#3823).
  const shared = Object.keys(correction).some(field => field !== 'copyImageUrl');
  const reach = shared && reachOutcome(work.venues, work.venueCount ?? 1);
  if (reach) sentences.push(reach);
  return sentences.join(' ');
}

/** The columns a correction claimed, as the outcome names them to a person. */
const CLAIM_WORDS: Record<string, string> = {
  name: 'its title',
  artists: 'who made it',
  made: 'when it was made',
  image_url: 'which photograph it is shown by',
  copy_image_url: 'which photograph this museum’s own copy is shown by',
};

/** The claimed columns as a sentence, dropping any key this screen cannot name. */
function claimedFields(claimed: ReadonlyArray<string>): string {
  const words = claimed.map(key => CLAIM_WORDS[key]).filter(Boolean);
  if (words.length === 0) return 'what you changed';
  if (words.length === 1) return words[0];
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

export function WorkCorrection({ work, onDone, onCancel }: {
  work: WorkToCorrect;
  /** The outcome line, for wherever the caller reports the rest of its answers. */
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useWorkFields(work);
  const { correction, nothingToSave, refused } = form;

  const save = useMutation({
    mutationFn: () => editWork(work.experienceId, work.treasureId, correction),
    onSuccess: (reply) => {
      invalidateExperiences(queryClient, { experienceId: work.experienceId, regionId: work.regionId });
      // A work is one row shared by every museum showing it (ADR-0025 decision
      // 2), and the helper above reaches only the object the curator came from.
      // *The Great Wave off Kanagawa* hangs in eleven, and their lists are held
      // for five minutes — so without the prefix, the form's own promise that
      // the correction is what every one of them shows would be false on the
      // next card opened in the same session.
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.contentsAll });
      onDone(correctionOutcome(work, correction, reply));
    },
  });

  return (
    <Stack spacing={2}>
      <WorkReach venues={work.venues} count={work.venueCount ?? 1} />

      <WorkFields form={form} work={work} />

      {save.isError && (
        <Alert severity="error">
          {save.error instanceof Error ? save.error.message : 'The correction could not be saved.'}
        </Alert>
      )}

      <Stack direction="row" spacing={1} alignItems="center">
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
          Saving claims what you change: the source stops overwriting that field at every later
          run, while everything else about this work still follows it.
        </Typography>
        <Button onClick={onCancel} disabled={save.isPending}>Cancel</Button>
        <Button
          variant="contained"
          onClick={() => save.mutate()}
          disabled={save.isPending || nothingToSave || refused}
        >
          Save
        </Button>
      </Stack>
    </Stack>
  );
}
