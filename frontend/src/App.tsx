import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { RequireAuth } from "./auth/RequireAuth";
import { AppShell } from "./components/AppShell";
import { LoginPage } from "./pages/LoginPage";
import HomePage from "./pages/HomePage";
import SummariesPage from "./pages/SummariesPage";
import TrainingsPage from "./pages/TrainingsPage";
import RankingsPage from "./pages/RankingsPage";
import SettingsPage from "./pages/SettingsPage";
import ActivityPage from "./pages/ActivityPage";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* no navbar on /login (design: rankings_settings_login_design.md §3) */}
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <RequireAuth>
                <AppShell />
              </RequireAuth>
            }
          >
            <Route path="/" element={<HomePage />} />
            <Route path="/summaries" element={<SummariesPage />} />
            <Route path="/trainings" element={<TrainingsPage />} />
            <Route path="/rankings" element={<RankingsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/activities/new" element={<ActivityPage />} />
            <Route path="/activities/:id" element={<ActivityPage />} />
            <Route path="*" element={<HomePage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
