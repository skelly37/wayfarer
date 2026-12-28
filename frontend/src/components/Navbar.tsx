import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { getJson } from "../api/client";
import type { Profile } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useApi } from "../hooks/useApi";
import { t } from "../i18n";

const NAV_STATE_KEY = "wayfarer_nav_state";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface NavMemory {
  tabs: Record<string, string>;
  lastTab?: string;
}

function cleanTabSearch(search: string): string {
  const p = new URLSearchParams(search);
  p.delete("detail");
  p.delete("modal");
  const s = p.toString();
  return s ? `?${s}` : "";
}

const TABS = [
  { to: "/", key: "nav.home", end: true },
  { to: "/summaries", key: "nav.summaries" },
  { to: "/trainings", key: "nav.trainings" },
  { to: "/rankings", key: "nav.rankings" },
];
const TAB_PATHS = new Set(TABS.map((x) => x.to));

function loadNavMemory(): NavMemory {
  try {
    const raw = sessionStorage.getItem(NAV_STATE_KEY);
    if (!raw) return { tabs: {} };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.tabs && typeof parsed.tabs === "object") {
      const tabs: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed.tabs)) {
        if (TAB_PATHS.has(k) && typeof v === "string" && (v === "" || v.startsWith("?"))) {
          tabs[k] = v;
        }
      }
      const lastTab = typeof parsed.lastTab === "string" && TAB_PATHS.has(parsed.lastTab) ? parsed.lastTab : undefined;
      return { tabs, lastTab };
    }
  } catch {
    // ignore storage/parse errors
  }
  return { tabs: {} };
}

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
  const [navMem, setNavMem] = useState<NavMemory>(loadNavMemory);
  const menuRef = useRef<HTMLDivElement>(null);
  const profile = useApi(() => getJson<Profile>("/api/v1/profile"), []).data;

  // Back is shown only on sub-views (anything that is not a main tab); it restores the full previous URL.
  const isMain = TABS.some((x) => loc.pathname === x.to);
  const showBack = !isMain;
  const curClean = isMain ? cleanTabSearch(loc.search) : "";

  useEffect(() => {
    if (!isMain) return;
    setNavMem((prev) => {
      if (prev.tabs[loc.pathname] === curClean && prev.lastTab === loc.pathname) return prev;
      const nextTabs = { ...prev.tabs, [loc.pathname]: curClean };
      if (loc.pathname === "/" && (prev.tabs["/"] ?? "") !== curClean) {
        const d = new URLSearchParams(curClean).get("date");
        if (d && ISO_DATE.test(d)) nextTabs["/summaries"] = `?preset=7d&date=${d}`;
        else delete nextTabs["/summaries"];
      }
      const next: NavMemory = { tabs: nextTabs, lastTab: loc.pathname };
      try {
        sessionStorage.setItem(NAV_STATE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, [isMain, loc.pathname, curClean]);

  const tabTo = (base: string): string => {
    if (base === loc.pathname) return base + curClean;
    if (base === "/summaries" && loc.pathname === "/" && (navMem.tabs["/"] ?? "") !== curClean) {
      const d = new URLSearchParams(curClean).get("date");
      return d && ISO_DATE.test(d) ? `/summaries?preset=7d&date=${d}` : "/summaries";
    }
    return base + (navMem.tabs[base] ?? "");
  };

  const backFallback = navMem.lastTab ? tabTo(navMem.lastTab) : tabTo("/");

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
          <button
            className="nav-back"
            style={{ visibility: showBack ? "visible" : "hidden" }}
            onClick={() => (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0 ? navigate(-1) : navigate(backFallback))}
          >
            ← {t("nav.back")}
          </button>
          <span className="brand">WAYFARER</span>
        </div>
        <nav className="nav-tabs nav-desktop">
          {TABS.map((x) => (
            <NavLink key={x.to} to={tabTo(x.to)} end={x.end} className={({ isActive }) => (isActive ? "active" : "")}>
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
              <button
                onClick={() => {
                  try {
                    sessionStorage.removeItem(NAV_STATE_KEY);
                  } catch {
                    // ignore storage errors
                  }
                  logout();
                }}
              >
                🚪 {t("nav.profile_menu.logout")}
              </button>
            </div>
          )}
        </div>
      </header>
      <nav className="nav-tabs nav-bottom">
        {TABS.map((x) => (
          <NavLink key={x.to} to={tabTo(x.to)} end={x.end} className={({ isActive }) => (isActive ? "active" : "")}>
            {t(x.key)}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
