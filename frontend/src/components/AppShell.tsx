import { Outlet } from "react-router-dom";
import { SettingsProvider } from "../settings/SettingsContext";
import { Navbar } from "./Navbar";

/** Layout for every authenticated page: navbar + settings context. */
export function AppShell() {
  return (
    <SettingsProvider>
      <Navbar />
      <div className="page">
        <Outlet />
      </div>
    </SettingsProvider>
  );
}
