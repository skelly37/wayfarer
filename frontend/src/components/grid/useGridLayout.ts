import { useCallback, useMemo, useState } from "react";
import type { LayoutItem } from "../../api/types";
import { useSettings } from "../../settings/SettingsContext";
import { parseLayout } from "./layout";

export interface GridLayoutState {
  layout: LayoutItem[];
  editing: boolean;
  saving: boolean;
  error: boolean;
  start: () => void;
  cancel: () => void;
  done: () => Promise<void>;
  setDraft: (layout: LayoutItem[]) => void;
}

export function useGridLayout(settingKey: string, fallback: LayoutItem[]): GridLayoutState {
  const { get, save } = useSettings();
  const stored = useMemo(() => parseLayout(get(settingKey), fallback), [get, settingKey, fallback]);
  const [draft, setDraft] = useState<LayoutItem[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const start = useCallback(() => {
    setError(false);
    setDraft(stored);
  }, [stored]);
  const cancel = useCallback(() => setDraft(null), []);
  const done = useCallback(async () => {
    if (!draft) return;
    setSaving(true);
    setError(false);
    try {
      await save(settingKey, JSON.stringify(draft));
      setDraft(null);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }, [draft, save, settingKey]);

  return { layout: draft ?? stored, editing: draft !== null, saving, error, start, cancel, done, setDraft };
}
