import { useCallback } from 'react';
import { useAuth } from '@clerk/clerk-react';

export const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

/** fetch() against the backend with the signed-in user's Clerk session token attached.
 *  The backend reads the user from this token, so no user ID ever goes in a URL. */
export function useApi() {
  const { getToken } = useAuth();
  return useCallback(async (path: string, init: RequestInit = {}) => {
    const token = await getToken();
    return fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
  }, [getToken]);
}
