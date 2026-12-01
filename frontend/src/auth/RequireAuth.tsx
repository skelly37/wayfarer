import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "./AuthContext";

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return null;
  if (!user) {
    const back = encodeURIComponent(loc.pathname + loc.search);
    return <Navigate to={`/login?returnTo=${back}`} replace />;
  }
  return <>{children}</>;
}
