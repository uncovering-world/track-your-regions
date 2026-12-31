/**
 * CurationDialog — Shared dialog for curator actions on an experience.
 *
 * Supports editing (name, address, subtitle, description, type, picture, links, whom it
 * commemorates and, where the card can carry the line, what it depicts), rejecting, and
 * unrejecting an experience within a region, sets the parts of a place and the
 * wholes it is a part of (`PlaceParts`), and lists the places the object
 * is made of with the way to correct each (`CurationPlaces`). A rejection and
 * a removal from the region say why, picked from the region act's reasons
 * (#863); taking a rejection back asks nothing, since the place returns to
 * where its own points put it. The edit's
 * fields are held by the form layer (`useEditForm`, ADR-0076), which decides
 * what changed, what is sent and which field a refusal names. Ends with the
 * object's curation history (`CurationHistory`). Self-contained mutations that
 * invalidate the relevant query caches on success.
 */

import { memo, useId, useRef, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Alert,
  Box,
  Typography,
  Chip,
  Divider,
  FormControl,
  FormControlLabel,
  FormHelperText,
  Radio,
  RadioGroup,
  InputLabel,
  Select,
  MenuItem,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import UndoIcon from '@mui/icons-material/Undo';
import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchExperience,
  type Experience,
  type ExperienceDetail,
  type ImageCredit,
} from '../../api/experiences';
import {
  editExperience,
  rejectExperience,
  unrejectExperience,
  removeExperienceFromRegion,
  setExperienceState,
  fetchPlaceKinds,
  type PlaceKindStanding,
} from '../../api/curation';
import { useEditForm } from '../../hooks/useEditForm';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from './AnswerButton';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { PictureWithCredit } from './PictureWithCredit';
import { DescriptionCreditLine } from './DescriptionText';
import { ReadFailedNote } from './ReadFailedNote';
import { CurationPlaces } from './CurationPlaces';
import { CurationHistory } from './CurationHistory';
import { SubjectLinesFields, subjectValues } from './SubjectLinesFields';
import { isHouseOfALife, marksALife } from './LifeMarkerFields';
import { addressText } from '../../utils/placeAddress';
import { inscriptionLines, isCutInscription } from '../../utils/inscription';
import { NameField } from './NameField';
import { MakersField, makerValues, tidyMakers } from './MakersField';
import { PlacePins } from './AdmissionPins';
import { PlaceIdentifiers } from './PlaceIdentifiers';
import { SiteFindQuestions } from './SiteFindQuestions';
import { AddWork } from './AddWork';
import { mayBeFindOrigin, standsInWorldHeritage } from '../../utils/placeKinds';
import { HeritageFactsSection } from './HeritageFactsSection';
import { KindSeparation } from './KindSeparation';
import { PlaceDatesSection } from './PlaceDatesSection';
import { ClosuresSection } from './ClosuresSection';
import { ReplacementSection } from './ReplacementSection';
import { PlaceKinds } from './PlaceKinds';
import { PlaceParts } from '../curation/parts/PlaceParts';
import { OutlineField, useOutlineStanding } from './OutlineField';
import { PlaceShapeField } from './PlaceShapeField';
import { AddressField } from './AddressField';
import type { Reasoned } from './reasonList';
import { ReasonedButton } from './ReasonPick';
import { REGION_REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';
import { typeOptionsFor } from '../../utils/experienceTypes';
import { tidyLabel } from '@tyr/shared/labels';
import { SUBJECT_LINE_SOURCE_IDS } from '@tyr/shared/commemorates';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import { queryKeys } from '../../api/queryKeys';
import { NamedPlace } from './PlaceTitle';

/** Why a place is rejected from the region, or removed from it. */
type RegionRefusal = Reasoned<typeof REGION_REFUSAL_REASON_CODES>;

/**
 * What the dialog reads of a place. The region list's row carries it, and so
 * does the place's own read (`fetchExperience`) with the picture's credit
 * taken off its metadata, which is how a review card opens a place no region
 * list shows yet, a waiting arrival among them (#2293). The paragraph, whose
 * text it is and where the place is placed are the place's own read's, which
 * the dialog makes (`PlaceText`, #657).
 */
export type CurationTarget = Pick<Experience,
  | 'id' | 'name' | 'subtitle' | 'type'
  | 'image_url' | 'image_credit' | 'kind_id' | 'kind_name' | 'kinds'
  | 'missing_since' | 'source_membership' | 'gone' | 'is_rejected' | 'rejection_reason'>;

/** The place's paragraph and whose text it is, off the place's own read; null until it has answered. */
type PlaceText = Pick<ExperienceDetail, 'description' | 'description_source' | 'description_adapted'> | null;

interface CurationDialogProps {
  /** The experience to curate — null means dialog is closed */
  experience: CurationTarget | null;
  /** Region context for reject/unreject scope */
  regionId: number | null;
  /**
   * Whether the caller may reject or unreject a place in that region — the
   * region list's `curatesRegion` (#613). A curator may curate a place their
   * scope reaches inside a region it does not, and a reject there is refused.
   */
  curatesRegion: boolean;
  onClose: () => void;
  /** After a change that moved the place's marker, for a surface whose map shows it (#3883). */
  onMoved?: () => void;
}

/**
 * Whose photograph the preview under the Image URL box is showing, if anyone's.
 *
 * The credit goes with the stored picture and with nothing else: an address
 * typed and not yet saved has no credit until the save resolves one
 * (`PATCH /experiences/:id/edit` writes `metadata.imageCredit` beside
 * `image_url`), and a credit under somebody else's photograph names a person
 * for a picture that is not theirs. So both are read off one `stored`: the row,
 * or the detail read where a long list came without the row's picture (ADR-0342).
 */
function creditForPreview(editImageUrl: string, stored: StoredPicture | undefined): ImageCredit | null {
  if (editImageUrl !== (stored?.image_url || '')) return null;
  return stored?.image_credit ?? null;
}

type StoredPicture = Pick<CurationTarget, 'image_url' | 'image_credit'>;

/** What the edit form holds, named by the request body's keys (ADR-0076). */
type EditFields = Required<Pick<Parameters<typeof editExperience>[1],
  'name' | 'subtitle' | 'description' | 'type' | 'imageUrl' | 'websiteUrl' | 'wikipediaUrl' | 'descriptionAdapted'
  | 'commemorates' | 'inscription' | 'depicts' | 'makers' | 'shape'>> & { address: string };

/** The source whose run writes a place's description (ADR-0149). */
const UNESCO_SOURCE_ID = 1;

/**
 * Whether the place's card can carry the *Depicts* line: a source that reads it
 * holds the place, offered or still waiting for a curator (a kind carries its
 * source's id), or the line is there already.
 */
function carriesDepicts(
  experience: CurationTarget | null, depicts: readonly unknown[] | undefined, kinds: readonly PlaceKindStanding[] | undefined,
): boolean {
  return !!depicts?.length
    || !!experience?.kinds?.some(kind => SUBJECT_LINE_SOURCE_IDS.includes(kind.source_id))
    || !!kinds?.some(kind => kind.state === 'waiting' && SUBJECT_LINE_SOURCE_IDS.includes(kind.kindId));
}

/** Whether the UNESCO source holds the place, whose description is then UNESCO's text or a curator's word on it. */
function holdsUnescoText(experience: CurationTarget | null, stored: PlaceText): boolean {
  return !!experience?.kinds?.some(kind => kind.source_id === UNESCO_SOURCE_ID)
    || stored?.description_source === 'unesco';
}

/**
 * Whether the dialog asks whose the description is: of such a place's text once
 * the curator touched it, or once a curator already claimed it.
 */
function asksAuthorship(experience: CurationTarget | null, stored: PlaceText, description: string): boolean {
  if (!holdsUnescoText(experience, stored) || description.trim() === '') return false;
  const edited = description !== (stored?.description ?? '');
  const claimedOwn = !!stored?.description && !stored.description_source;
  return edited || !!stored?.description_adapted || claimedOwn;
}

/**
 * A changed description of such a place always says whose it is: a claimed
 * description without that word would read as the curator's own. The word goes
 * only where it was asked, so a text edited and then restored sends none.
 */
function withAdaptation(
  changes: Partial<EditFields>, experience: CurationTarget | null, stored: PlaceText, description: string, adapted: boolean,
): Partial<EditFields> {
  const { descriptionAdapted: asked, ...rest } = changes;
  return asksAuthorship(experience, stored, description) && (changes.description !== undefined || asked !== undefined)
    ? { ...rest, descriptionAdapted: adapted }
    : rest;
}

/**
 * Whose text the description being edited is, and the credit readers will see
 * under it (ADR-0149). Asked only of a text the curator has touched: UNESCO's
 * paragraph as the run wrote it is UNESCO's, and calling it anyone's own would
 * be untrue. An edit of it keeps its credit as an adaptation; the curator's own
 * text carries none.
 */
function DescriptionAuthorship({ experience, stored, description, adapted, onAdapted }: {
  experience: CurationTarget | null;
  stored: PlaceText;
  description: string;
  adapted: boolean;
  onAdapted: (adapted: boolean) => void;
}) {
  if (!holdsUnescoText(experience, stored) || description.trim() === '') return null;
  const edited = description !== (stored?.description ?? '');
  const asks = asksAuthorship(experience, stored, description);
  return (
    <>
      {asks && (
        <RadioGroup row value={adapted ? 'adapted' : 'own'} onChange={(_e, value) => onAdapted(value === 'adapted')}>
          <FormControlLabel value="adapted" control={<Radio size="small" />} label="Edit of UNESCO's text" />
          <FormControlLabel value="own" control={<Radio size="small" />} label="My own text" />
        </RadioGroup>
      )}
      <DescriptionCreditLine source={adapted ? 'unesco' : null} adapted={edited || !!stored?.description_adapted} />
    </>
  );
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

function CurationDialogComponent({ experience, regionId, curatesRegion, onClose, onMoved }: CurationDialogProps) {
  const queryClient = useQueryClient();
  const typeOptions = typeOptionsFor(experience?.kind_id);

  // A select's refusal is read out with it, as a text field's helper text is.
  const typeErrorId = useId();

  // Fetch full experience detail to get metadata.website
  const outlineBusy = useIsMutating({ mutationKey: queryKeys.experience.outlineWrite }) > 0;
  const detailQuery = useQuery({
    queryKey: queryKeys.experience.one(experience?.id),
    queryFn: () => fetchExperience(experience!.id),
    enabled: !!experience,
    staleTime: 300_000,
  });

  // Whether the outline is what puts the marker where it stands, which the Location field says (#3883).
  const outlineTitle = useRef<HTMLParagraphElement>(null);
  const standing = useOutlineStanding(experience?.id, detailQuery.data?.boundary_geojson != null);
  // The small map gives the focus back to its opener as it closes, so the section takes it after that.
  const showOutline = () => setTimeout(() => {
    outlineTitle.current?.focus({ preventScroll: true });
    outlineTitle.current?.scrollIntoView({ block: 'center' });
  });

  // The stored values. The description, the two links, and the line and the picture
  // a long list came without (ADR-0342) arrive with the detail read, and the form moves them in only where the curator has not
  // typed; the description's field waits for it. The name is compared and sent
  // as the endpoint stores it (`tidyLabel`, #835), and an emptied one, which
  // the endpoint refuses, holds the save back.
  const metadata = detailQuery.data?.metadata;
  const stored: PlaceText = detailQuery.data ?? null;
  const storedPicture: StoredPicture | undefined = experience?.image_url ? experience : detailQuery.data;
  const form = useEditForm<EditFields>({
    initial: {
      name: experience?.name ?? '',
      subtitle: experience?.subtitle ?? detailQuery.data?.subtitle ?? '',
      description: stored?.description ?? '',
      type: experience?.type ?? '',
      imageUrl: storedPicture?.image_url ?? '',
      websiteUrl: text(metadata?.website),
      wikipediaUrl: text(metadata?.wikipediaUrl),
      // The line readers are shown, so saving it untouched is no change and claims nothing (ADR-0312).
      address: addressText(detailQuery.data ?? {}) ?? '',
      // Whose text the description is, for a place the UNESCO source holds: an
      // edit of UNESCO's unless the curator once said it is their own.
      descriptionAdapted: stored?.description_source === 'unesco',
      // Whom the place commemorates, off the detail read, as the card names them
      // (#2144): sent whole once changed, an emptied list included.
      commemorates: subjectValues(detailQuery.data?.commemorates),
      // What its marker says, with the map's marks for a line break read as one, or as a curator typed it (ADR-0279).
      inscription: inscriptionLines(metadata?.inscription, detailQuery.data?.inscription_typed),
      // The figures the work depicts, the same way (#2421).
      depicts: subjectValues(detailQuery.data?.depicts),
      // Who made it and in what role, the same way (#2651).
      makers: makerValues(detailQuery.data?.makers),
      // What it is on the map (#2652), off the detail read; the field waits for it.
      shape: detailQuery.data?.shape ?? 'point',
    },
    resetKey: experience?.id ?? null,
    tidy: { name: tidyLabel, makers: tidyMakers },
    required: ['name'],
  });
  // The place's kinds as the dialog's kind rows read them, waiting ones included (#2022).
  const placeKinds = useQuery({
    queryKey: queryKeys.curation.placeKinds(experience?.id ?? 0),
    queryFn: () => fetchPlaceKinds(experience!.id),
    enabled: !!experience,
    staleTime: 0,
  });
  const showsDepicts = carriesDepicts(experience, detailQuery.data?.depicts, placeKinds.data?.kinds);

  const invalidateCaches = () => {
    invalidateExperiences(queryClient, {
      regionId,
      experienceId: experience?.id,
    });
  };

  // Every answer from this dialog goes through the one rule of the review page (#2718): the
  // pressed button works at once, the others wait, and a refusal says why beside it. The dialog
  // closes or says it saved without waiting for the queue's re-read.
  const answerOptions = { placeId: experience?.id, regionId, waitsForQueue: false } as const;
  const edit = useReviewAnswer({ ...answerOptions, scope: 'edit' });
  // Handing the address back is saved at once, and its refusal is said under the field.
  const addressBack = useReviewAnswer({ ...answerOptions, scope: 'address' });
  const [saved, setSaved] = useState(false);
  // Every source of the place stopped listing it, as a curator recorded it.
  const recordedDelisted = experience?.source_membership === 'former';
  const lifecycle = useReviewAnswer({ ...answerOptions, scope: 'lifecycle' });
  // Rejecting, unrejecting and removing answer the region's question, and share its line.
  const region = useReviewAnswer({ ...answerOptions, scope: 'region' });

  const takeFormerBack = () => lifecycle.press({
    // Taking *former* back asks nothing; whether the place stands is the Dates section's.
    send: () => setExperienceState(experience!.id, {
      membership: 'present',
      // The region the curator has open, which the log names (#863).
      ...(regionId ? { regionId } : {}),
      // The row as this dialog is showing it. The server compares it under the
      // write lock and refuses if someone answered in between, so a stale
      // dialog cannot undo an answer it never saw.
      expected: {
        membership: experience!.source_membership ?? 'present',
        flagged: experience!.missing_since != null,
      },
    }),
    onSaved: onClose,
  });

  if (!experience) return null;

  // The reason, and the curator's words under "Other…", which the rejection keeps as its reason.
  const handleReject = (reasonCode: RegionRefusal['reasonCode'], note?: string) => {
    if (!regionId) return;
    region.press({ send: () => rejectExperience(experience.id, { regionId, reasonCode, reason: note }), onSaved: onClose });
  };
  const handleRemove = (reasonCode: RegionRefusal['reasonCode'], note?: string) => {
    if (!regionId) return;
    region.press({
      send: () => removeExperienceFromRegion(experience.id, regionId, { reasonCode, note }),
      onSaved: () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.regions.placeCountsAll });
        onClose();
      },
    });
  };

  const handleUnreject = () => {
    if (!regionId) return;
    region.press({ send: () => unrejectExperience(experience.id, regionId), onSaved: onClose });
  };

  const marker = marksALife(experience.kinds, detailQuery.data);
  // Its name and types are made of the lives it marks. Assumed until they are read, so no type is offered for a moment.
  const madeOfLives = experience.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID && marker
    && (!detailQuery.isSuccess || form.values.commemorates.length > 0);
  const imageUrl = form.values.imageUrl;
  const isRejected = experience.is_rejected;
  // Every write from this dialog, including the lifecycle correction: they all
  // act on the same row, and one left enabled while another is in flight is an
  // invitation to send two verdicts about the same object.
  const isPending = edit.busy || addressBack.busy || region.busy || lifecycle.busy || outlineBusy;

  return (
    <Dialog
      open={!!experience}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle sx={{ pb: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="h6" sx={{ flex: 1 }}>
            Curate Experience
          </Typography>
          {experience.kind_name && (
            <Chip label={experience.kind_name} size="small" variant="outlined" />
          )}
        </Box>
      </DialogTitle>

      <DialogContent>
        {/* What the place is offered as, kind by kind, above what it is called (#2022).
            Keyed by the place: the next one opens with no kind half taken out. */}
        <PlaceKinds
          key={`kinds-${experience.id}`} experienceId={experience.id} regionId={regionId} unsavedEdits={form.dirty}
          markedLives={detailQuery.data?.commemorates?.filter(subject => subject.acts)}
        />
        {/* What the List says of a World Heritage Site, and its correction (#2648). */}
        <HeritageFactsSection
          key={`heritage-${experience.id}`} experienceId={experience.id} name={experience.name} regionId={regionId}
          enabled={standsInWorldHeritage(experience)}
        />

        {/* The parts it is made of and the wholes it is a part of, above the form: each
            of its answers is saved at once, never by Save Changes (#2118, #2618). */}
        <PlaceParts
          key={`parts-${experience.id}`} experienceId={experience.id} regionId={regionId} isSite={standsInWorldHeritage(experience)}
        />

        {/* Edit Section */}
        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1.5 }}>
          Edit Details
        </Typography>

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mb: 2 }}>
          <NameField
            field={form.field('name', madeOfLives ? { helperText: 'Follows what the person did here, until you type your own' } : undefined)}
            articleName={detailQuery.data?.article_name}
            onPick={name => form.set('name', name)}
          />
          {/* Where it is, beside what it is called: a fact of the object, read as a
              field of this form. For a museum or a monument the one place is the
              object, and this field is the only row that place has anywhere (#583).
              Keyed on the object: this dialog is mounted for as long as the list is
              and reconciles across objects, and a place opened under one object must
              not stay open under the next — the form would correct the old row and
              report the new object. */}
          <CurationPlaces
            key={experience.id}
            experienceId={experience.id}
            experienceName={experience.name}
            regionId={regionId}
            regionNames={detailQuery.data?.leaf_region_names}
            objectMissingSince={experience.missing_since}
            onShowOutline={standing?.holdsMarker ? showOutline : undefined}
          />
          <AddressField
            key={`address-${experience.id}`}
            experienceId={experience.id}
            field={form.field('address', { helperText: 'Street and number, without the town' })}
            dirty={form.isDirty('address')}
            detail={detailQuery.data}
            answer={addressBack}
            busy={isPending}
            onHandedBack={() => form.resetField('address')}
          />
          {/* Two texts, each with its own meaning (#1795): the line under the
              name, and the paragraph a reader opens. */}
          <TextField
            label="Subtitle"
            {...form.field('subtitle', { helperText: 'One line under the name: what the place is' })}
            fullWidth
            size="small"
          />
          <TextField
            label="Description"
            {...form.field('description', { helperText: 'The paragraph a reader opens' })}
            disabled={!detailQuery.isSuccess}
            fullWidth
            size="small"
            multiline
            rows={2}
          />
          {/* The field waits for the stored paragraph; a read that failed says so
              and asks again, rather than leaving the field shut unexplained (#657). */}
          {detailQuery.isError && (
            <ReadFailedNote onRetry={() => { void detailQuery.refetch(); }} sx={{ mt: -1 }}>
              The stored address and description did not load, so they cannot be edited yet.
            </ReadFailedNote>
          )}
          {/* On a World Heritage place the curator says whose text the description is:
              an edit of UNESCO's keeps its credit as an adaptation, their own carries
              none (ADR-0149). The line under it is the credit readers will see. */}
          <DescriptionAuthorship
            experience={experience}
            stored={stored}
            description={form.values.description}
            adapted={form.values.descriptionAdapted}
            onAdapted={adapted => form.set('descriptionAdapted', adapted)}
          />
          {/* The kind's own types and nothing else, as `experienceTypes.ts` lists them
              for each kind — and no control at all for a museum, which is a kind
              without types (ADR-0045, #814). Nor for a place whose types are what
              the people it marks did there, ticked below (ADR-0281). */}
          {typeOptions.length > 0 && !madeOfLives && (
            <FormControl fullWidth size="small" error={!!form.errors.type}>
              <InputLabel>Type</InputLabel>
              <Select
                value={form.values.type}
                label="Type"
                SelectDisplayProps={{ 'aria-describedby': form.errors.type ? typeErrorId : undefined }}
                onChange={(e) => form.set('type', e.target.value)}
              >
                <MenuItem value="">None</MenuItem>
                {typeOptions.map(option => (
                  <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
                ))}
              </Select>
              {form.errors.type && <FormHelperText id={typeErrorId}>{form.errors.type}</FormHelperText>}
            </FormControl>
          )}
          {/* What it is on the map, which a curator's choice sets over the kind's rule
              for its type, read under the type it follows from (#2652). */}
          <PlaceShapeField
            value={form.values.shape}
            onChange={shape => form.set('shape', shape)}
            detail={detailQuery.data}
            kinds={experience.kinds ?? [{ kind_id: experience.kind_id, type: experience.type }]}
            disabled={isPending}
          />
          <OutlineField
            key={`outline-${experience.id}`} experienceId={experience.id} detail={detailQuery.data}
            busy={isPending} onAnswered={invalidateCaches} onMoved={onMoved} titleRef={outlineTitle}
          />
          <Box>
            <TextField
              label="Image URL"
              {...form.field('imageUrl')}
              fullWidth
              size="small"
              placeholder="https://commons.wikimedia.org/..."
            />
            {/* What the address in the box draws, as the create dialog shows it —
                so checking a picture is not a copy, a new tab and a way back. An
                emptied box draws nothing: the picture is the field's value, and
                the removal readers get is the removal the curator sees. */}
            {imageUrl && (
              <PictureWithCredit url={imageUrl} credit={creditForPreview(imageUrl, storedPicture)} alt="Picture preview" />
            )}
          </Box>
          <TextField
            label="Wikipedia URL"
            {...form.field('wikipediaUrl')}
            fullWidth
            size="small"
            placeholder="https://en.wikipedia.org/wiki/..."
          />
          <TextField
            label="Website URL"
            {...form.field('websiteUrl', { helperText: 'The place’s own website (a UNESCO site’s World Heritage page is kept apart)' })}
            fullWidth
            size="small"
            placeholder="https://..."
          />
          <SubjectLinesFields
            lines={{ commemorates: form.values.commemorates, depicts: form.values.depicts }}
            errors={{ commemorates: form.errors.commemorates, depicts: form.errors.depicts }}
            onChange={(line, subjects) => form.set(line, subjects)}
            showsDepicts={showsDepicts}
            marker={marker ? {
              place: { id: experience.id, regionId, people: detailQuery.data?.commemorates ?? [] },
              house: isHouseOfALife(experience.kinds, detailQuery.data),
              inscription: form.field('inscription'),
              cut: isCutInscription(metadata?.inscription, detailQuery.data?.inscription_typed),
            } : undefined}
            // Editable only once the stored lists are read: an unread list is not an empty one.
            disabled={isPending || !detailQuery.isSuccess}
          />
          <MakersField
            makers={form.values.makers}
            read={makerValues(detailQuery.data?.makers)}
            onChange={makers => form.set('makers', makers)}
            error={form.errors.makers}
            // Editable only once the stored list is read, as the subject lines are.
            disabled={isPending || !detailQuery.isSuccess}
          />
        </Box>

        {saved && (
          <Alert severity="success" sx={{ mb: 1 }}>
            Changes saved.
          </Alert>
        )}
        {form.formError && (
          <Alert severity="error" sx={{ mb: 1 }}>
            {form.formError}
          </Alert>
        )}

        <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
          {/* The form says a refused field under the field, and the rest in its own line. */}
          <AnswerButton
            size="small"
            variant="contained"
            startIcon={<SaveIcon />}
            busy={isPending}
            onClick={() => {
              setSaved(false);
              void form.submit(changes => edit.send({
                send: () => editExperience(experience.id, withAdaptation(changes, experience, stored, form.values.description, form.values.descriptionAdapted)),
                onSaved: () => setSaved(true),
              }));
            }}
            disabled={!form.dirty || form.missing
              || Object.keys(withAdaptation(form.changes(), experience, stored, form.values.description, form.values.descriptionAdapted)).length === 0}
          >
            Save Changes
          </AnswerButton>
        </Box>

        {/* Reject / Unreject Section */}
        {regionId && curatesRegion && (
          <>
            <Divider sx={{ my: 2 }} />

            {isRejected ? (
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1, color: 'error.main' }}>
                  Rejected
                </Typography>
                {experience.rejection_reason && (
                  <Alert severity="warning" variant="outlined" sx={{ mb: 1.5, py: 0 }}>
                    <Typography variant="caption">
                      Reason: {experience.rejection_reason}
                    </Typography>
                  </Alert>
                )}
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  <AnswerButton
                    size="small"
                    variant="outlined"
                    color="success"
                    startIcon={<UndoIcon />}
                    onClick={handleUnreject}
                    busy={isPending}
                  >
                    Unreject
                  </AnswerButton>
                  <ReasonedButton
                    label="Remove from region"
                    reasons={REGION_REFUSAL_REASON_CODES}
                    size="small"
                    color="error"
                    busy={isPending}
                    onRecord={(reasonCode, note) => handleRemove(reasonCode, note)}
                  />
                </Box>
                <AnswerRefusal reason={region.refusal} />
              </Box>
            ) : (
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                  Reject from Region
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                  Hides <NamedPlace name={experience.name} /> from this region. Other regions are not affected.
                </Typography>
                <ReasonedButton
                  label="Reject"
                  reasons={REGION_REFUSAL_REASON_CODES}
                  size="small"
                  color="error"
                  busy={isPending}
                  onRecord={(reasonCode, note) => handleReject(reasonCode, note)}
                />
                <AnswerRefusal reason={region.refusal} />
              </Box>
            )}
          </>
        )}

        {/* Whether the place still stands, and when and how it ended (#2649):
            the one surface a curator reaches a gone place from, since the
            review queue lets go of it once it is answered. */}
        <PlaceDatesSection
          key={`dates-${experience.id}`}
          experienceId={experience.id}
          name={experience.name}
          kindNames={experience.kinds && new Map(experience.kinds.map((kind) => [kind.kind_id, kind.kind_name]))}
          regionId={regionId}
          onAnswered={invalidateCaches}
        />

        {/* Its closures and seasons, and those of its named parts (#2649, #3378): added, ended, corrected or removed here. */}
        <ClosuresSection key={`closures-${experience.id}`} experienceId={experience.id} regionId={regionId} onAnswered={invalidateCaches} />

        {/* What stands where it stood, or stood where it stands (#3022). */}
        <ReplacementSection
          key={`replacement-${experience.id}`} experienceId={experience.id} name={experience.name}
          detail={detailQuery.data} onAnswered={invalidateCaches}
        />

        {/* Taking a delisting back. The review queue lists only rows a run
            flagged, so it lets go of an object the moment it is answered: this
            is the one surface a curator can still reach it from. */}
        {recordedDelisted && (
          <>
            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Recorded as delisted</Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              Readers no longer see it in today’s lists. A World Heritage Site is under “No longer listed”. Any other place is in no list until a source lists it again.
            </Typography>
            <AnswerRefusal reason={lifecycle.refusal} />
            <AnswerButton
              size="small"
              variant="outlined"
              busy={isPending}
              onClick={takeFormerBack}
            >
              It is still listed
            </AnswerButton>
          </>
        )}

        <KindSeparation experience={experience} regionId={regionId} onSeparated={onClose} />
        <PlacePins experienceId={experience.id} regionId={regionId} />
        {/* Keyed by the place, as the history is: the next one opens with its own identifiers. */}
        <PlaceIdentifiers
          key={`identifiers-${experience.id}`}
          experienceId={experience.id}
          // The place's own read, which a correction refreshes: the list row
          // the dialog opened from keeps the picture it was opened with.
          shown={detailQuery.data ? {
            name: detailQuery.data.name,
            imageUrl: detailQuery.data.image_url,
            imageCredit: detailQuery.data.image_credit,
            subtitle: detailQuery.data.subtitle,
            wikipediaUrl: text(metadata?.wikipediaUrl) || null,
            website: text(metadata?.website) || null,
          } : null}
          retryShown={detailQuery.isError ? () => { void detailQuery.refetch(); } : undefined}
        />
        <AddWork key={`works-${experience.id}`} placeId={experience.id} placeName={experience.name} regionId={regionId} />
        {/* Where a find comes from (#2242), for a place a find may come from:
            the run's proposals, the links confirmed, and a link made by hand. */}
        {mayBeFindOrigin(experience) && <SiteFindQuestions key={`finds-${experience.id}`} siteId={experience.id} />}
        {/* Keyed by the place: the next one opens with its history folded. */}
        <CurationHistory key={experience.id} experienceId={experience.id} regionId={regionId} />
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} disabled={isPending}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Memoised because it is mounted for as long as the list is, closed or not, and
 * the list re-renders on every scroll of it. Measured on Europe's 661 rows, one
 * wheel scroll spent 14 ms re-rendering a dialog nobody had opened. Kept mounted
 * rather than gated on `experience` so that closing it still fades out.
 */
export const CurationDialog = memo(CurationDialogComponent);
