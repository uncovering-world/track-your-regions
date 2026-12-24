/**
 * The portrait of a person whose life a place was part of, as readers see it,
 * and a curator's way to change it (ADR-0316): another picture on Wikimedia
 * Commons, none, or Wikidata's again. Wikidata states a stamp for Yulii
 * Khariton, on which his face is hard to see.
 *
 * It stands in the place's curation dialog above what the person did there
 * (`LifeMarkerFields`) and is saved by its own button, never by the dialog's
 * *Save Changes*: that one saves this place, and the portrait is the person's,
 * at each of their places. So the editor says how far it reaches before
 * anything is pressed, and the answers appear only once it is open.
 *
 * A pasted address is shown first as readers will get it, cut round and as
 * small, since the cut is what goes wrong. It is saved only once the picture
 * has come: an address of no file would leave the person without a face
 * everywhere. Whose picture it is is read when it is saved, so until then its
 * credit is the file's own page.
 *
 * The choice is in the history of the place it was made at. A curator at
 * another of the person's places is told here that there was one, and where.
 */

import { useState } from 'react';
import { Box, Button, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { commonsFilePage, commonsPictureAt } from '@tyr/shared/pictures';
import { setPersonPortrait, type PersonPortraitBody } from '../../api/curation';
import type { ExperienceDetail, PersonPortrait as Portrait } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from './AnswerButton';
import { PersonPortrait } from './PersonPortrait';
import { NamedPlace } from './PlaceTitle';

/** A person as the place's own read names them. */
type PersonOfPlace = ExperienceDetail['commemorates'][number];

/** A picture not saved yet, credited by its file's page. */
const previewOf = (imageUrl: string): Portrait => ({
  image_url: imageUrl,
  image_credit: { author: null, license: null, licenseUrl: null, detailsUrl: commonsFilePage(imageUrl), attributionRequired: true },
});

/** That a curator decided this portrait, and at which place, whose history says when and who. */
function ChoiceLine({ person, placeId }: { person: PersonOfPlace; placeId: number }) {
  if (!person.portrait_choice) return null;
  const { place } = person.portrait_choice;
  const did = person.portrait ? 'A curator chose this portrait' : 'A curator removed the portrait';
  return (
    <Typography variant="caption" color="text.secondary" component="div">
      {did}
      {place && (place.id === placeId ? ' here' : <> at <NamedPlace name={place.name} /></>)}.
    </Typography>
  );
}

/** The editor's address and what it draws; `usable` is the picture to save, once it has come and is another than readers see. */
function usePastedPicture(shown: Portrait | undefined) {
  const [address, setAddress] = useState('');
  const [settled, setSettled] = useState<{ picture: string; whole: boolean } | null>(null);
  const picture = commonsPictureAt(address);
  const whole = settled !== null && settled.picture === picture ? settled.whole : null;
  const same = picture !== null && picture === shown?.image_url;
  return {
    address, setAddress, picture, whole, same,
    refused: address.trim() !== '' && picture === null,
    usable: whole && !same ? picture : null,
    onSettled: (arrived: boolean) => { if (picture !== null) setSettled({ picture, whole: arrived }); },
  };
}

/** What stands beside the preview: that it is on its way or did not load, that readers have it already, or what it shows. */
function previewWords({ whole, same }: { whole: boolean | null; same: boolean }): string {
  if (whole === null) return 'Loading the picture…';
  if (whole === false) return 'This picture did not load. Check its address.';
  return same ? 'Readers see this picture now.' : 'As readers will see it';
}

export function PersonPortraitField({ person, placeId, regionId, disabled }: {
  person: PersonOfPlace;
  placeId: number;
  regionId: number | null;
  disabled: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [noneInWikidata, setNoneInWikidata] = useState(false);
  const pasted = usePastedPicture(person.portrait);
  const answer = useReviewAnswer({ placeId, regionId, scope: `portrait-${person.qid}`, waitsForQueue: false });

  const close = () => {
    setOpen(false);
    pasted.setAddress('');
  };
  const say = (body: PersonPortraitBody) => {
    setNoneInWikidata(false);
    answer.press({
      send: () => setPersonPortrait(placeId, person.qid, body),
      onSaved: ({ portrait }) => {
        // The person's other places hold the portrait too: every place's own read is asked again.
        queryClient.invalidateQueries({ queryKey: queryKeys.experience.all });
        setNoneInWikidata(body.show === 'wikidata' && portrait === null);
        close();
      },
    });
  };

  return (
    <Box role="group" aria-label={`Portrait of ${person.label}`}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <PersonPortrait name={person.label} portrait={person.portrait} />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2">Portrait of {person.label}</Typography>
          <ChoiceLine person={person} placeId={placeId} />
          {noneInWikidata && !person.portrait_choice && (
            <Typography variant="caption" color="text.secondary" component="div" role="status">Our copy of Wikidata has no portrait of them.</Typography>
          )}
        </Box>
        {!open && <Button size="small" onClick={() => setOpen(true)} disabled={disabled} sx={{ ml: 'auto', flexShrink: 0 }}>Change portrait</Button>}
      </Box>
      {open && (
        <Box sx={{ mt: 1, mb: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography variant="body2" color="text.secondary">
            A change is saved at once and shows at every place of {person.label}.
          </Typography>
          <TextField
            label="Picture on Wikimedia Commons"
            value={pasted.address}
            onChange={event => pasted.setAddress(event.target.value)}
            error={pasted.refused}
            helperText={pasted.refused ? 'This is not the address of a picture on Wikimedia Commons' : 'The address of the file or of its page'}
            placeholder="https://commons.wikimedia.org/wiki/File:…"
            disabled={disabled}
            fullWidth
            size="small"
            spellCheck={false}
            slotProps={{ htmlInput: { maxLength: 2000 } }}
          />
          {pasted.picture && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <PersonPortrait name={person.label} portrait={previewOf(pasted.picture)} onSettled={pasted.onSettled} />
              <Typography variant="caption" color={pasted.whole === false ? 'error' : 'text.secondary'} role="status">{previewWords(pasted)}</Typography>
            </Box>
          )}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <AnswerButton
              size="small" variant="contained" busy={answer.busy} disabled={disabled || pasted.usable === null}
              onClick={() => { if (pasted.usable) say({ show: 'picture', imageUrl: pasted.usable }); }}
            >
              Save portrait
            </AnswerButton>
            {person.portrait && (
              <AnswerButton size="small" busy={answer.busy} disabled={disabled} onClick={() => say({ show: 'none' })}>Remove portrait</AnswerButton>
            )}
            {person.portrait_choice && (
              <AnswerButton size="small" busy={answer.busy} disabled={disabled} onClick={() => say({ show: 'wikidata' })}>Use Wikidata’s portrait</AnswerButton>
            )}
            <Button size="small" onClick={close} disabled={answer.busy}>Cancel</Button>
          </Box>
          <AnswerRefusal reason={answer.refusal} />
        </Box>
      )}
    </Box>
  );
}
