import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { getJson } from "../api/client";
import type { Profile } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useApi } from "../hooks/useApi";
import { t } from "../i18n";

const TABS = [
  { to: "/", key: "nav.home", end: true },
  { to: "/summaries", key: "nav.summaries" },
  { to: "/trainings", key: "nav.trainings" },
  { to: "/rankings", key: "nav.rankings" },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const profile = useApi(() => getJson<Profile>("/api/v1/profile"), []).data;

  // Back is shown only on sub-views (anything that is not a main tab); it restores the full previous URL.
  const isMain = TABS.some((x) => loc.pathname === x.to);
  const showBack = !isMain;

  useEffect(() => {
    const h = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const name = profile?.name || user?.name || "";

  return (
    <>
      <header className="navbar">
        <div className="navbar-left">
          <button className="nav-back" style={{ visibility: showBack ? "visible" : "hidden" }} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))}>
            ← {t("nav.back")}
          </button>
          <span className="brand">WAYFARER</span>
        </div>
        <nav className="nav-tabs nav-desktop">
          {TABS.map((x) => (
            <NavLink key={x.to} to={x.to} end={x.end} className={({ isActive }) => (isActive ? "active" : "")}>
              {t(x.key)}
            </NavLink>
          ))}
        </nav>
        <div className="profile" ref={menuRef}>
          <button className="avatar" onClick={() => setOpen((o) => !o)} aria-label={t("nav.profile_menu.aria")}>
            {profile?.photoUrl ? <img src={profile.photoUrl} alt="" referrerPolicy="no-referrer" /> : initials(name) || "👤"}
          </button>
          {open && (
            <div className="profile-menu">
              {(name || user?.email) && (
                <div className="profile-menu-header">
                  {name && <span className="profile-menu-welcome">{t("nav.profile_menu.welcome", { name })}</span>}
                  {user?.email && <span className="profile-menu-email">{user.email}</span>}
                </div>
              )}
              <button
                onClick={() => {
                  setOpen(false);
                  navigate("/settings");
                }}
              >
                ⚙️ {t("nav.profile_menu.settings")}
              </button>
              <button onClick={logout}>🚪 {t("nav.profile_menu.logout")}</button>
            </div>
          )}
        </div>
      </header>
      <nav className="nav-tabs nav-bottom">
        {TABS.map((x) => (
          <NavLink key={x.to} to={x.to} end={x.end} className={({ isActive }) => (isActive ? "active" : "")}>
            {t(x.key)}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
