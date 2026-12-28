import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { t } from "../i18n";

// Only local paths, mirrors the check done by the backend.
function safeReturn(returnPath: string | null): string {
  return returnPath && returnPath.startsWith("/") && !returnPath.startsWith("//") ? returnPath : "/";
}

export function LoginPage() {
  const { user, loading } = useAuth();
  const [searchParams] = useSearchParams();
  const returnTo = safeReturn(searchParams.get("returnTo"));

  if (loading) return null;
  if (user) return <Navigate to={returnTo} replace />;

  // Full page navigation: the backend redirects to Google and, after the
  // callback, back to returnTo with a session cookie set.
  const href = `/api/v1/auth/login?returnTo=${encodeURIComponent(returnTo)}`;

  return (
    <main className="login">
      <div className="login-card">
        <h1>🧭 WAYFARER</h1>
        <p>{t("login.subtitle")}</p>
        {searchParams.get("error") && <p className="login-error">{t("login.error")}</p>}
        <a className="google-btn" href={href}>
          <span className="google-btn-icon">G</span> {t("login.sign_in_google")}
        </a>
      </div>
    </main>
  );
}
