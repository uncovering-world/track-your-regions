/** OpenStreetMap's credit on a place's card, as its attribution guideline asks: the words, linked to the licence (ADR-0059 decision 3). */
import { Link } from '@mui/material';

export function OsmCreditLink() {
  return (
    <Link
      href="https://www.openstreetmap.org/copyright"
      target="_blank"
      rel="noopener noreferrer"
      color="inherit"
      underline="hover"
    >
      © OpenStreetMap contributors
    </Link>
  );
}
