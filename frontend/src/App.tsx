import { useMemo, type ReactNode } from 'react';
import { Box, CssBaseline, ThemeProvider, Alert } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Routes, Route, useLocation } from 'react-router';
import { Header } from './components/Header';
import { MainDisplay } from './components/MainDisplay';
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
import { AppAddressProvider } from './hooks/useAppAddress';

// The admin panel and the review queue are a signed-in admin's and curator's
// screens, and the account page one a visitor opens rarely: route-level
// chunks, so the visitor who opens the map downloads none of them (#643), nor
// Discover, which is a chunk of its own for whoever opens it. A new admin or
// curator screen goes under one of these routes, or is lazy where it mounts,
// and lands in a chunk of its own.
const AdminDashboard = lazyChunk(() => import('./components/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const ReviewPage = lazyChunk(() => import('./components/curation/ReviewPage').then(m => ({ default: m.ReviewPage })));
const DiscoverPage = lazyChunk(() => import('./components/discover/DiscoverPage').then(m => ({ default: m.DiscoverPage })));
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

/** The map screen: the panel and the map in all the height there is (`MainDisplay`). The site's bar is the panel's (`PanelBar`). */
function MainContent() {
  return (
    // The dynamic viewport: on a phone `100vh` is the height with the browser's
    // bars hidden, which puts the panel's last rows under them.
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100dvh', overflow: 'hidden' }}>
      <MainDisplay />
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
      <ChunkBoundary isPage fallback={<LoadingSpinner />}><DiscoverPage /></ChunkBoundary>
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
