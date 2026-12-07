import { useCallback, useEffect, useState } from 'react';
import { AuthContext } from './authStore';
import {
  fetchCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
  setCsrfToken,
} from '../services/api';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    setLoading(true);
    const current = await fetchCurrentUser();
    setUser(current);
    setLoading(false);
    return current;
  }, []);

  useEffect(() => {
    let active = true;
    fetchCurrentUser().then((current) => {
      if (!active) return;
      setUser(current);
      setLoading(false);
    });

    const handleUnauthorized = () => {
      setCsrfToken('');
      setUser(null);
    };
    window.addEventListener('neuromed:unauthorized', handleUnauthorized);
    return () => {
      active = false;
      window.removeEventListener('neuromed:unauthorized', handleUnauthorized);
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const res = await loginUser(credentials);
    if (res.ok) {
      setUser(res.user);
    }
    return res;
  }, []);

  const register = useCallback(async (payload) => {
    const res = await registerUser(payload);
    if (res.ok) {
      setUser(res.user);
    }
    return res;
  }, []);

  const logout = useCallback(async () => {
    await logoutUser();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: Boolean(user),
        isAdmin: user?.role === 'admin',
        isPatient: user?.role === 'patient',
        isClinicianOrAdmin: user?.role === 'clinician' || user?.role === 'admin',
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
