import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, session } from './api.js';

const AuthContext = createContext(null);

/** @returns {{user: object|null, isAdmin: boolean, status: 'loading'|'ready'|'error',
 *   refresh: () => Promise<void>, startSession: (data) => void, signOut: () => void}} */
export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState(session.token ? 'loading' : 'ready');

  const signOut = useCallback(() => {
    session.token = null;
    setUser(null);
    setStatus('ready');
  }, []);

  const startSession = useCallback(({ token, user: signedInUser }) => {
    session.token = token;
    setUser(signedInUser);
    setStatus('ready');
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api.get('/auth/me');
      setUser(data.user);
      setStatus('ready');
    } catch (error) {
      // A 401 already signed the user out. Anything else is a connection
      // problem, which is no reason to throw away a valid session.
      if (error.status !== 401) setStatus('error');
    }
  }, []);

  useEffect(() => {
    session.onExpired = signOut;
    if (session.token) refresh();
  }, [refresh, signOut]);

  const value = useMemo(
    () => ({ user, isAdmin: user?.role === 'admin', status, refresh, startSession, signOut }),
    [user, status, refresh, startSession, signOut],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}
