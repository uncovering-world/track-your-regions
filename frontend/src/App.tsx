import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { Container, Box, CssBaseline, ThemeProvider, IconButton, Tooltip, Alert } from '@mui/material';
import CollapseIcon from '@mui/icons-material/ChevronLeft';
import ExpandIcon from '@mui/icons-material/ChevronRight';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Routes, Route, useLocation } from 'react-router';
import { Header } from './components/Header';
import { NavigationPane } from './components/NavigationPane';
import { MainDisplay, setExplorationModeListener } from './components/MainDisplay';
import { DiscoverPage } from './components/discover/DiscoverPage';
import { AuthCallbackHandler } from './components/auth';
import { useSignedInAgain } from './components/auth/useSignedInAgain';
import { LoadingSpinner } from './components/shared/LoadingSpinner';
import { ChunkBoundary } from './components/shared/ChunkBoundary';
import { SiteFooter } from './components/shared/SiteFooter';
import { VisitRefusedSnackbar } from './components/shared/VisitRefusedSnackbar';
import { lazyChunk } from './utils/lazyChunk';
import { NavigationProvider } from './hooks/useNavigation';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { MapsAppProvider } from './hooks/useMapsApp';
import { ReadingLanguagesProvider } from './hooks/useReadingLanguages';
import { AppThemeProvider, useAppTheme, createAppTheme } from './theme';
import { parseAppUrl } from './utils/appUrl';
import { AppAddressProvider } from './hooks/useAppAddress';

// The admin panel and the review queue are a signed-in admin's and curator's
// screens, and the account page one a visitor opens rarely: route-level
// chunks, so the visitor who opens the map or Discover downloads none of them
// (#643). A new admin or curator screen goes under one of these routes, or is
// lazy where it mounts, and lands in a chunk of its own.
const AdminDashboard = lazyChunk(() => import('./components/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const ReviewPage = lazyChunk(() => import('./components/curation/ReviewPage').then(m => ({ default: m.ReviewPage })));
const AccountPage = lazyChunk(() => import('./components/auth/AccountPage').then(m => ({ default: m.AccountPage })));
// A letter's link opens these two, and nothing else on the site does.
const FinishSignUpPage = lazyChunk(() => import('./components/auth/FinishSignUpPage').then(m => ({ default: m.FinishSignUpPage })));
const ResetPasswordPage = lazyChunk(() => import('./components/auth/ResetPasswordPage').then(m => ({ default: m.ResetPasswordPage })));
const PrivacyPage = lazyChunk(() => import('./components/site/PrivacyPage').then(m => ({ default: m.PrivacyPage })));
const LegalNoticePage = lazyChunk(() => import('./components/site/LegalNoticePage').then(m => ({ default: m.LegalNoticePage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60000, // 1 minute
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function MainContent() {
  // A link to a card opens with the panel open (MainDisplay), so the navigation
  // starts collapsed: collapsing it once the region arrives slid the whole page
  // sideways under the reader (#1639).
  const location = useLocation();
  const [navCollapsed, setNavCollapsed] = useState(
    () => parseAppUrl(location.pathname, location.search)?.experienceId != null,
  );

  // Listen for exploration mode changes from MainDisplay
  useEffect(() => {
    setExplorationModeListener((exploring) => {
      setNavCollapsed(exploring);
    });
    return () => setExplorationModeListener(() => {});
  }, []);

  // Below the phone breakpoint the page is one column (#2784): the navigation
  // above the map at the screen's width, or, folded, nothing but its toggle at
  // the start of the region's title row, and the map with its panel under it
  // filling the rest of the screen (`MainDisplay`). Side by side, a folded rail
  // and a 280 px panel beside the map ran off a 390 px screen. The column is a
  // chain of flex boxes down to the panel, so the panel's list gets a height of
  // its own to scroll in rather than lengthening the page.
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        // The dynamic viewport: on a phone `100vh` is the height with the
        // browser's bars hidden, which puts the panel's last rows under them.
        height: '100dvh',
        overflow: 'hidden',
      }}
    >
      <Header />
      <Container
        maxWidth="xl"
        sx={{ flex: 1, pt: { xs: 1, sm: 3 }, minHeight: 0, overflow: 'auto', display: { xs: 'flex', sm: 'block' }, flexDirection: 'column' }}
      >
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: { xs: 1, sm: 2 }, flex: { xs: '1 0 auto' } }}>
          {/* Left Navigation - Collapsible */}
          <Box
            sx={{
              width: { xs: '100%', sm: navCollapsed ? 48 : 320 },
              // Folded on a phone, the box holds only its toggle, laid over the
              // title row's start, where MainDisplay leaves room for it.
              height: { xs: navCollapsed ? 0 : 'auto', sm: 'auto' },
              flexShrink: 0,
              transition: 'width 0.3s ease',
              position: 'relative',
            }}
          >
            {/* Collapse/Expand Toggle */}
            <Tooltip title={navCollapsed ? 'Show navigation' : 'Hide navigation'} placement="right">
              <IconButton
                onClick={() => setNavCollapsed(!navCollapsed)}
                size="small"
                sx={{
                  position: 'absolute',
                  right: { xs: navCollapsed ? 'auto' : 4, sm: 4 },
                  left: { xs: navCollapsed ? 0 : 'auto', sm: 'auto' },
                  top: { xs: navCollapsed ? 0 : 8, sm: 8 },
                  zIndex: 10,
                  bgcolor: 'background.paper',
                  border: 1,
                  borderColor: 'divider',
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                {navCollapsed ? <ExpandIcon fontSize="small" /> : <CollapseIcon fontSize="small" />}
              </IconButton>
            </Tooltip>

            {/* Navigation Content */}
            <Box
              sx={{
                opacity: navCollapsed ? 0 : 1,
                visibility: navCollapsed ? 'hidden' : 'visible',
                // A hidden pane still takes its height, which on a phone is a
                // screen of nothing above the map.
                display: { xs: navCollapsed ? 'none' : 'block', sm: 'block' },
                transition: 'opacity 0.2s ease, visibility 0.2s ease',
              }}
            >
              <NavigationPane />
            </Box>
          </Box>

          {/* Main Content Area */}
          <Box
            sx={{
              flex: { xs: '1 0 auto', sm: 1 },
              minWidth: 0,
              display: { xs: 'flex', sm: 'block' },
              flexDirection: 'column',
              // The folded toggle sits over the title row's start on a phone.
              '& [data-map-title]': { pl: { xs: navCollapsed ? 5 : 0, sm: 0 } },
            }}
          >
            <MainDisplay />
          </Box>
        </Box>
      </Container>
      {/* Under the scrolling part, in the place of its bottom margin: inside it, the line slid down as the map arrived. */}
      <SiteFooter />
    </Box>
  );
}

/**
 * A page that is no map: the header, a chunk of its own, and the line that ends every page. The
 * router keeps this one component from page to page, so the boundary is the address's: a page that
 * could not be loaded does not leave the next one blank.
 */
function TextPage({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'auto' }}>
      <Header />
      <ChunkBoundary key={pathname} fallback={<LoadingSpinner />}>{children}</ChunkBoundary>
      <SiteFooter />
    </Box>
  );
}

/** The account area. The page itself says what a signed-out visitor sees. */
function AccountContent() {
  const sentBack = useSignedInAgain();
  return <TextPage><AccountPage {...sentBack} /></TextPage>;
}

/** Where a sign-in or a link in a letter lands: a few words in the middle of the screen, and the same last line. */
function Landing({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <ChunkBoundary fallback={<LoadingSpinner />}>{children}</ChunkBoundary>
      <SiteFooter />
    </Box>
  );
}

/**
 * The curator's queue, behind the same role check the API enforces.
 *
 * The gate here is convenience, not security: every action the page offers is
 * refused server-side for anyone without scope over the experience.
 */
function CurationReview() {
  const { isCurator, isLoading } = useAuth();

  if (isLoading) return null;
  if (!isCurator) {
    return (
      <TextPage>
        <Alert severity="info" sx={{ m: 3 }}>
          The review queue is for curators. Ask an admin for curator access if you need it.
        </Alert>
      </TextPage>
    );
  }

  return <TextPage><ReviewPage /></TextPage>;
}

function DiscoverContent() {
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        overflow: 'hidden',
      }}
    >
      <Header />
      <DiscoverPage />
      <SiteFooter />
    </Box>
  );
}

/** Reads the global mode and creates a reactive MUI theme */
function ThemedApp() {
  const { mode } = useAppTheme();
  const theme = useMemo(() => createAppTheme(mode), [mode]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider>
        <MapsAppProvider>
          <ReadingLanguagesProvider>
          <NavigationProvider>
            <Routes>
              <Route path="/auth/callback" element={<Landing><AuthCallbackHandler /></Landing>} />
              <Route path="/verify-email" element={<Landing><FinishSignUpPage /></Landing>} />
              <Route path="/reset-password" element={<Landing><ResetPasswordPage /></Landing>} />
              <Route path="/account" element={<AccountContent />} />
              <Route path="/privacy" element={<TextPage><PrivacyPage PageLink={Link} /></TextPage>} />
              <Route path="/legal-notice" element={<TextPage><LegalNoticePage PageLink={Link} /></TextPage>} />
              <Route path="/admin/*" element={<ChunkBoundary fallback={<LoadingSpinner />}><AdminDashboard footer={<SiteFooter sx={{ pt: 3 }} />} /></ChunkBoundary>} />
              <Route path="/discover/*" element={<DiscoverContent />} />
              <Route path="/review" element={<CurationReview />} />
              <Route path="/*" element={<MainContent />} />
            </Routes>
            {/* A tick the server refused, said on whichever screen made it (#2856). */}
            <VisitRefusedSnackbar />
          </NavigationProvider>
          </ReadingLanguagesProvider>
        </MapsAppProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

function App() {
  return (
    <BrowserRouter>
      {/* One latest address for every reader and writer of it (#2308). */}
      <AppAddressProvider>
        <QueryClientProvider client={queryClient}>
          <AppThemeProvider>
            <ThemedApp />
          </AppThemeProvider>
        </QueryClientProvider>
      </AppAddressProvider>
    </BrowserRouter>
  );
}

export default App;
