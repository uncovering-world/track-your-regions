import { Link } from '@mui/material';

/** An address a person writes to. The server held it to one email address; it is encoded all the same. */
export function EmailLink({ address }: { address: string }) {
  return <Link href={`mailto:${address.split('@').map(encodeURIComponent).join('@')}`}>{address}</Link>;
}
