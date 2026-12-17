/**
 * The warning under a candidate item whose component's own World Heritage
 * reference Wikidata gives to another item as well (#1944, `reference_carriers`
 * on the backend): Woerden-Centrum (1631-013) is offered Laurium Q2089258,
 * while Q18813285 carries the same reference. Two items claim one component,
 * so the curator reads both before confirming. Shown, never refused; each item
 * links to Wikidata, where its statement can be read.
 */

import { Fragment } from 'react';
import { Link, Typography } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { wikidataItemUrl } from '../../utils/wikidataLinks';

/** Another item that carries the reference, as the server names it. */
export interface ReferenceCarrier {
  item: string;
  label: string;
}

export function ReferenceCarriersWarning({ reference, carriers }: { reference: string | null; carriers: readonly ReferenceCarrier[] }) {
  if (carriers.length === 0) return null;
  return (
    <Typography variant="body2" sx={{ color: 'warning.dark', display: 'flex', gap: 0.5, alignItems: 'flex-start', mt: 0.25 }}>
      <WarningAmberIcon sx={{ fontSize: 16, mt: '2px' }} aria-hidden />
      <span>
        Wikidata gives this component’s reference{reference ? `, ${reference},` : ''} to{' '}
        {carriers.length === 1 ? 'another item' : 'other items'}:{' '}
        {carriers.map((carrier, index) => {
          const url = wikidataItemUrl(carrier.item);
          const name = carrier.label === carrier.item ? carrier.item : `${carrier.label} (${carrier.item})`;
          return (
            <Fragment key={carrier.item}>
              {index > 0 && ', '}
              {url ? <Link href={url} target="_blank" rel="noopener noreferrer">{name}</Link> : name}
            </Fragment>
          );
        })}
        . Check which one is the component before confirming.
      </span>
    </Typography>
  );
}
