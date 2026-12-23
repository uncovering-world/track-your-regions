/**
 * How a World Heritage run's components resolved to their Wikidata items
 * (#1269), in the run's details: how many resolved, the references more than
 * one item carries (left without one, since picking would be guessing), the
 * components whose number Wikidata gives to another part of their site, and
 * the ones whose number is on an item refused for them (left without one too,
 * and named beside the item that states the number), and the sites with
 * components left without an item — Frontiers of the Roman Empire – Dacia's
 * 277 components carry no item on Wikidata at all.
 */

import { Box, Link, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import type { SyncLogDetail } from '../../api/admin';
import { plural } from '../../utils/plural';

type ComponentItems = NonNullable<SyncLogDetail['component_items']>;

const itemLink = (item: string, label: string = item) => (
  <Link key={item} href={`https://www.wikidata.org/wiki/${item}`} target="_blank" rel="noopener noreferrer" sx={{ mr: 0.75 }}>
    {label}
  </Link>
);

/** Components left without the item that states their number, for the reason `why`, each beside that item. */
function NumbersNotBelieved({ numbers, why }: { numbers: NonNullable<ComponentItems['notBelieved']>; why: (one: boolean) => string }) {
  if (numbers.length === 0) return null;
  return (
    <Box sx={{ mb: 1 }}>
      <Typography variant="body2">
        {plural(numbers.length, 'component')} left without an item, because {why(numbers.length === 1)}:
      </Typography>
      <Table size="small" sx={{ width: 'auto' }}>
        <TableHead>
          <TableRow>
            <TableCell>Number</TableCell>
            <TableCell>Component</TableCell>
            <TableCell>Item with this number on Wikidata</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {numbers.map(one => (
            <TableRow key={`${one.ref}-${one.name}`}>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>{one.ref}</TableCell>
              <TableCell>{one.name}</TableCell>
              <TableCell>{itemLink(one.item, one.label ?? one.item)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

export function ComponentItemsSummary({ items }: { items: ComponentItems }) {
  const notBelieved = items.notBelieved ?? [];
  return (
    <Box sx={{ mb: 3 }}>
      <Typography variant="subtitle2" color="text.secondary">Components and their Wikidata items</Typography>
      <Typography variant="body2" sx={{ mb: 1 }}>
        {items.resolved.toLocaleString()} of {items.total.toLocaleString()} {items.total === 1 ? 'component' : 'components'}
        {' '}resolved to an item of their own.
      </Typography>
      {items.failedSites > 0 && (
        <Typography variant="body2" color="warning.main" sx={{ mb: 1 }}>
          {plural(items.failedSites, 'site')} could not be recorded this run; their points keep what they held.
        </Typography>
      )}
      {items.ambiguous.length > 0 && (
        <Box sx={{ mb: 1 }}>
          <Typography variant="body2">
            {plural(items.ambiguous.length, 'reference')} more than one item carries, left without one:
          </Typography>
          {items.ambiguous.map(one => (
            <Typography key={`${one.site}-${one.ref}`} variant="body2" color="text.secondary" sx={{ pl: 2 }}>
              {one.ref}: {one.items.map(item => itemLink(item))}
            </Typography>
          ))}
        </Box>
      )}
      <NumbersNotBelieved
        numbers={notBelieved.filter(one => !one.refused)}
        why={one => `Wikidata gives ${one ? 'its' : 'their'} number to another part of the site`}
      />
      <NumbersNotBelieved
        numbers={notBelieved.filter(one => one.refused)}
        why={one => `the item with ${one ? 'its' : 'their'} number on Wikidata was refused for ${one ? 'it' : 'them'} or taken back`}
      />
      {items.unresolvedSites.length > 0 && (
        <Box>
          <Typography variant="body2">Sites with components left without an item:</Typography>
          {items.unresolvedSites.map(site => (
            <Typography key={site.site} variant="body2" color="text.secondary" sx={{ pl: 2 }}>
              {site.name}: {site.resolved} of {site.total}
            </Typography>
          ))}
        </Box>
      )}
    </Box>
  );
}
