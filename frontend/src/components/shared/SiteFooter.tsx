import { Box, Link, type SxProps, type Theme } from '@mui/material';
import { Link as RouterLink, useLocation } from 'react-router';
import { useSiteDetails } from '../../hooks/useSiteDetails';

/**
 * The thin line that ends every page (#1177): *Privacy*, and *Legal notice*
 * where this deployment names who runs it. Last in a column as tall as the
 * screen, it stands at the column's foot. It takes a caption's height and lies
 * over nothing, a map's credit least of all.
 */
export function SiteFooter({ sx }: { sx?: SxProps<Theme> }) {
  const { data } = useSiteDetails();
  const { pathname } = useLocation();
  const link = (to: string, label: string) => (
    <Link
      component={RouterLink} to={to} aria-current={pathname === to ? 'page' : undefined}
      variant="caption" color="text.secondary" underline="hover" sx={{ lineHeight: '24px' }}
    >
      {label}
    </Link>
  );
  return (
    <Box component="footer" sx={[{ display: 'flex', gap: 2, px: 2, mt: 'auto', flexShrink: 0 }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {link('/privacy', 'Privacy')}
      {data?.operatorName && link('/legal-notice', 'Legal notice')}
    </Box>
  );
}
