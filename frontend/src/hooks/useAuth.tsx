import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { jwtDecode } from 'jwt-decode';
import type { AuthState, LoginCredentials } from '../types/auth';
import type { DeletionPending, PublicUser, SessionStarted } from '../api/auth';
import {
  login as apiLogin,
  register as apiRegister,
  logout as apiLogout,
  getCurrentUser,
  finishSignUp as apiFinishSignUp,
  changePassword as apiChangePassword,
  deleteAccount as apiDeleteAccount,
  resetPassword as apiResetPassword,
  cancelDeletion as apiCancelDeletion,
  setLastGoogleEmail,
  clearLastGoogleEmail,
  type ChangePasswordInput,
  type FinishSignUpInput,
  type ResetPasswordInput,
} from '../api/auth';
import {
  getAccessToken as getGlobalAccessToken, getHeldAccount, setAccessToken as setGlobalAccessToken, readToEnd, refreshSession, renewed,
  setHeldAccount, setRefreshSuccessListener,
} from '../api/fetchUtils';
import { queryKeys } from '../api/queryKeys';
import { forgetStoredOtherThan, forgetTraveller } from '../components/shared/visitRemovals';

// =============================================================================
// JWT Payload Type
// =============================================================================

interface JWTPayload {
  sub: number;
  uuid: string;
  role: 'user' | 'curator' | 'admin';
  iat: number;
  exp: number;
}

// =============================================================================
// Context Type
// =============================================================================

interface AuthContextType extends AuthState {
  /** Null once signed in, or what is answered for an account that waits to be erased (#1176): the tab changes nothing. */
  login: (credentials: LoginCredentials) => Promise<DeletionPending | null>;
  /** Asks for a sign-up letter to the address; there is no account yet, and nobody is signed in (ADR-0310). */
  register: (email: string) => Promise<void>;
  /** Makes the account behind a sign-up letter's link, and signs in to it. */
  finishSignUp: (input: FinishSignUpInput) => Promise<void>;
  changePassword: (input: ChangePasswordInput) => Promise<string>;
  /** Changes the forgotten password of the account at `email` by a letter's link, which ends every session of it. Signs a tab that is in that account out (#640). */
  resetPassword: (input: ResetPasswordInput, email: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Asks for the account to be deleted and signs this tab out; answers the moment it is erased after (#1176). */
  deleteAccount: (password: string | undefined) => Promise<string>;
  /** Keeps an account that waits to be erased, and signs in to it. */
  cancelDeletion: (deletionToken: string) => Promise<void>;
  getAccessToken: () => string | null;
  authFetch: <T>(url: string, options?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextType | null>(null);

// =============================================================================
// Token Management (in-memory only — no localStorage)
// =============================================================================

let accessToken: string | null = null;
let tokenExpiresAt: number | null = null;

function isTokenExpired(): boolean {
  if (!tokenExpiresAt) return true;
  // Consider token expired 30 seconds before actual expiry
  return Date.now() >= (tokenExpiresAt - 30000);
}

function parseToken(token: string): JWTPayload | null {
  try {
    return jwtDecode<JWTPayload>(token);
  } catch {
    return null;
  }
}

/** Keeps the address of an account that signs in with Google, for a quicker sign-in next time. */
function rememberGoogleEmail(user: PublicUser): void {
  if (user.email && user.authProvider === 'google') setLastGoogleEmail(user.email);
}

// =============================================================================
// Provider Component
// =============================================================================

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryClient = useQueryClient();

  // Derive auth state
  const isAuthenticated = user !== null;
  const isAdmin = user?.role === 'admin';
  const isCurator = user?.role === 'curator' || user?.role === 'admin';

  // Every change of who is signed in forgets what the last traveller left in
  // this tab: the query cache, and the client state kept outside it — the
  // Undo of their last untick (`forgetTraveller`). One function, so a new
  // path that changes the identity cannot forget half of it.
  const forgetIdentity = useCallback(() => {
    queryClient.clear();
    forgetTraveller();
  }, [queryClient]);
  // Whose session the tab holds, for a refresh and a call made with no token to
  // be compared with (`getHeldAccount`), written once the user is committed.
  useLayoutEffect(() => setHeldAccount(user?.id ?? null), [user]);

  // ==========================================================================
  // Token Refresh (cookie-based — no localStorage)
  // ==========================================================================

  const silentRefresh = useCallback(async (): Promise<boolean> => {
    // Uses centralized refreshSession() to share deduplication with apiFetch,
    // preventing token rotation race conditions that would revoke the entire family.
    const result = await refreshSession();
    if (!renewed(result)) {
      // Refused, the session is over: the tab is signed out the way an expired
      // session is, so no control is offered that would write with nothing.
      // Unreachable, nothing is known: the tab keeps its traveller and its
      // token, and a call that cannot renew says so (#2506).
      if (result.failed === 'refused') {
        accessToken = null;
        setGlobalAccessToken(null);
        tokenExpiresAt = null;
        if (getHeldAccount() !== null) window.dispatchEvent(new CustomEvent('auth:session-expired'));
        // A load that finds the session over: what the traveller before the
        // reload stored goes, as a sign-out takes it.
        else forgetStoredOtherThan(null);
      }
      return false;
    }

    accessToken = result.accessToken;
    setGlobalAccessToken(result.accessToken);

    const payload = parseToken(result.accessToken);
    if (payload) {
      tokenExpiresAt = payload.exp * 1000;
      setUser(result.user);
      return true;
    }

    return false;
  }, []);

  // ==========================================================================
  // Initial Load
  // ==========================================================================

  useEffect(() => {
    const initAuth = async () => {
      setIsLoading(true);
      try {
        // Clean up any leftover localStorage refresh token from old versions
        localStorage.removeItem('tyr-refresh-token');

        const success = await silentRefresh();
        if (!success) {
          setUser(null);
        }
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, [silentRefresh]);

  // Clear auth state when session expires (fired by apiFetch when refresh fails)
  useEffect(() => {
    const handleExpired = () => {
      accessToken = null;
      setGlobalAccessToken(null);
      tokenExpiresAt = null;
      setUser(null);
      // Mirror logout(): forget what the traveller left, so authenticated data
      // isn't displayed after the session is forcibly expired (e.g. expired
      // refresh cookie detected mid-session).
      forgetIdentity();
    };
    window.addEventListener('auth:session-expired', handleExpired);
    return () => window.removeEventListener('auth:session-expired', handleExpired);
  }, [forgetIdentity]);

  // Keep useAuth's local tokenExpiresAt + user state in sync with refreshes
  // triggered from outside the hook (ensureFreshToken before SSE, apiFetch
  // 401 retry). Without this, authFetch would still see the old expiry and
  // burn an extra /api/auth/refresh round-trip per token lifecycle.
  useEffect(() => {
    setRefreshSuccessListener((data) => {
      accessToken = data.accessToken;
      const payload = parseToken(data.accessToken);
      if (payload) tokenExpiresAt = payload.exp * 1000;
      // The refresh cookie is every tab's: a refresh can return the session
      // another tab signed in. That is a change of who is signed in like any
      // other, and forgets what the last traveller left here.
      const held = getHeldAccount();
      const changed = held !== null && held !== data.user.id;
      // A load holds no account to compare: what the tab stored is compared instead.
      if (held === null) forgetStoredOtherThan(data.user.id);
      setHeldAccount(data.user.id);
      setUser(data.user);
      if (changed) {
        forgetIdentity();
        return;
      }
      // The list is now cached per identity, so a login or logout no longer needs
      // this — the new identity simply addresses a different entry. What it still
      // covers is the case the key cannot see: a refresh that returns the same
      // user with a *different role*, where the key is unchanged but the answer
      // is not. Prefix match, so it reaches the identity-suffixed keys.
      queryClient.invalidateQueries({ queryKey: queryKeys.worldViews.all });
    });
    return () => setRefreshSuccessListener(null);
  }, [queryClient, forgetIdentity]);

  // ==========================================================================
  // Auth Actions
  // ==========================================================================

  /** The tab takes the session a sign-in started. */
  const adoptSession = useCallback((session: SessionStarted): void => {
    accessToken = session.accessToken;
    setGlobalAccessToken(session.accessToken);

    const payload = parseToken(session.accessToken);
    if (payload) {
      tokenExpiresAt = payload.exp * 1000;
    }

    setUser(session.user);

    // A new identity: forget what the last one left (`forgetIdentity`)
    forgetIdentity();
  }, [forgetIdentity]);

  const login = useCallback(async (credentials: LoginCredentials): Promise<DeletionPending | null> => {
    const answer = await apiLogin(credentials);
    if ('deletionToken' in answer) return answer;
    adoptSession(answer);
    return null;
  }, [adoptSession]);

  const finishSignUp = useCallback(async (input: FinishSignUpInput): Promise<void> => {
    adoptSession(await apiFinishSignUp(input));
  }, [adoptSession]);

  const changePassword = useCallback(async (input: ChangePasswordInput): Promise<string> => {
    const response = await apiChangePassword(input);

    // The server revoked every refresh token and issued a new pair for this
    // session. Adopt the access token exactly as login() does — the one held
    // here is not invalid, but the next silent refresh would run against a
    // cookie this session no longer matches if the pair were left half-adopted.
    accessToken = response.accessToken;
    setGlobalAccessToken(response.accessToken);

    const payload = parseToken(response.accessToken);
    if (payload) {
      tokenExpiresAt = payload.exp * 1000;
    }

    // No queryClient.clear() — the identity is unchanged, only the credential.
    return response.message;
  }, []);

  /** The tab holds no session any more, by its traveller's own choice. */
  const endSession = useCallback((): void => {
    accessToken = null;
    setGlobalAccessToken(null);
    tokenExpiresAt = null;
    setUser(null);

    // No identity: forget what the last one left (`forgetIdentity`)
    forgetIdentity();
    // A traveller who signs out leaves no address behind on the device: the
    // Google sign-in hint is personal contact data, kept between sessions only
    // until its owner chooses to leave (SECURITY.md § Data Classification, #2554).
    // A session that expires keeps it, as the account's own hint.
    clearLastGoogleEmail();
  }, [forgetIdentity]);

  const logout = useCallback(async (): Promise<void> => {
    // The token the server is to blacklist, taken before the state is cleared.
    const endingToken = getGlobalAccessToken();
    endSession();

    // Then notify server (fire and forget) — server clears cookie
    await apiLogout(endingToken);
  }, [endSession]);

  const deleteAccount = useCallback(async (password: string | undefined): Promise<string> => {
    const asked = getHeldAccount();
    const { erasedAfter } = await apiDeleteAccount(password);
    // The server has ended every session of the account, this one's cookie included. An
    // account another tab signed this one in to meanwhile is not the one that was asked about.
    if ((getHeldAccount() ?? asked) === asked) endSession();
    return erasedAfter;
  }, [endSession]);

  const resetPassword = useCallback(async (input: ResetPasswordInput, email: string): Promise<void> => {
    const asked = user?.email === email ? user.id : null;
    await apiResetPassword(input);
    // The server has ended the account's sessions, so only this tab's own state is left to end. It is
    // told nothing: the cookie is every tab's, and may be of another account signed in to in one of them.
    if (asked !== null && getHeldAccount() === asked) endSession();
  }, [endSession, user]);

  const cancelDeletion = useCallback(async (deletionToken: string): Promise<void> => {
    const session = await apiCancelDeletion(deletionToken);
    adoptSession(session);
    rememberGoogleEmail(session.user);
  }, [adoptSession]);

  // ==========================================================================
  // Token Access
  // ==========================================================================

  const getAccessToken = useCallback((): string | null => {
    return accessToken;
  }, []);

  // ==========================================================================
  // Authenticated Fetch
  // ==========================================================================

  const authFetch = useCallback(async function<T>(url: string, options: RequestInit = {}): Promise<T> {
    // Check if token needs refresh
    if (isTokenExpired()) {
      await silentRefresh();
    }

    const headers = new Headers(options.headers);
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    let response = await fetch(url, { ...options, headers });

    // If 401, try to refresh and retry once
    if (response.status === 401) {
      const refreshed = await silentRefresh();
      if (refreshed) {
        void readToEnd(response);
        headers.set('Authorization', `Bearer ${accessToken}`);
        response = await fetch(url, { ...options, headers });
      }
    }

    if (response.status === 204) {
      return [] as unknown as T;
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Request failed' }));
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    return response.json();
  }, [silentRefresh]);

  // ==========================================================================
  // Handle OAuth Result (called after code exchange completes)
  // ==========================================================================

  const handleOAuthResult = useCallback(async (oauthAccessToken: string): Promise<boolean> => {
    try {
      accessToken = oauthAccessToken;
      setGlobalAccessToken(oauthAccessToken);

      const payload = parseToken(oauthAccessToken);
      if (payload) {
        tokenExpiresAt = payload.exp * 1000;

        // Fetch full user profile
        const userProfile = await getCurrentUser(oauthAccessToken);
        setUser(userProfile);

        rememberGoogleEmail(userProfile);

        // A new identity: forget what the last one left (`forgetIdentity`)
        forgetIdentity();

        return true;
      }
    } catch (err) {
      console.error('OAuth result handling failed:', err);
    }

    return false;
  }, [forgetIdentity]);

  // Expose handleOAuthResult on window for the callback handler
  useEffect(() => {
    (window as unknown as { handleOAuthResult: typeof handleOAuthResult }).handleOAuthResult = handleOAuthResult;
    return () => {
      delete (window as unknown as { handleOAuthResult?: typeof handleOAuthResult }).handleOAuthResult;
    };
  }, [handleOAuthResult]);

  // ==========================================================================
  // Context Value
  // ==========================================================================

  const value: AuthContextType = {
    user,
    isAuthenticated,
    isLoading,
    isAdmin,
    isCurator,
    login,
    register: apiRegister,
    finishSignUp,
    changePassword,
    resetPassword,
    logout,
    deleteAccount,
    cancelDeletion,
    getAccessToken,
    authFetch,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// =============================================================================
// Hook
// =============================================================================

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
