/**
 * The museum a cast stands at, added from the cast's own card (ADR-0355): The
 * Burghers of Calais in Pasadena have a pin of their own because the catalogue
 * lacks the Norton Simon Museum. A press asks Wikidata which museum that is and
 * opens the new-place form filled in with it; once the curator creates it, the
 * cast is that museum's work and its pin goes.
 */

import { useState } from 'react';
import { Button, CircularProgress, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { fetchCastMuseum, type CastMuseum } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { LazyAddExperienceDialog } from '../shared/lazyCurationDialogs';

/** Why the form cannot open on what was read; null where it can. */
function whyNot({ museum, region }: CastMuseum): string | null {
  if (!museum) return 'Wikidata names no museum here.';
  if (museum.known) return `${museum.name} is already in the catalogue. Find it in the review queue or the search.`;
  if (!region) return `${museum.name} is in no region of this world view, so it cannot be added here.`;
  return null;
}

export function AddCastMuseumButton({ castId, name, worldViewId, onAdded }: {
  castId: number;
  /** Where the cast stands, which the button is called by. */
  name: string;
  worldViewId: number;
  /** Once the museum stands: the cast is no pin any more. */
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const read = useQuery({
    queryKey: queryKeys.experience.castMuseum(castId, worldViewId),
    queryFn: () => fetchCastMuseum(castId, worldViewId),
    enabled: false,
    retry: false,
  });
  // Asked again at every press: the museum may have joined the catalogue meanwhile.
  const press = async () => {
    const { data, isSuccess } = await read.refetch();
    // A read that failed still carries the answer before it.
    if (isSuccess) setOpen(whyNot(data) === null);
  };
  const { museum, region, kinds } = read.data ?? {};
  const note = read.isError ? read.error.message : read.data && whyNot(read.data);
  return (
    <>
      <Button
        size="small"
        variant="text"
        aria-label={`Add the museum of the cast at ${name}`}
        onClick={() => { void press(); }}
        disabled={read.isFetching}
        startIcon={read.isFetching ? <CircularProgress size={12} /> : undefined}
        sx={{ minWidth: 0, minHeight: 24, py: 0 }}
      >
        Add its museum
      </Button>
      <Typography variant="caption" color="text.secondary" role="status" sx={{ display: note ? 'block' : 'none' }}>{note}</Typography>
      {museum && region && !museum.known && (
        <LazyAddExperienceDialog
          key={museum.item}
          open={open}
          onClose={() => setOpen(false)}
          regionId={region.id}
          regionName={region.name}
          defaultKindId={kinds?.[0]}
          museumOfCast={{ castId, kinds: kinds ?? [], ...museum }}
          onCreated={onAdded}
        />
      )}
    </>
  );
}
