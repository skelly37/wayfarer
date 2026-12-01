/**
 * Minimal i18n. Every file in src/locales/en/*.json is deep-merged into one dictionary,
 * so each feature owns its own file (e.g. locales/en/home.json) and adds its own keys.
 * Usage: const { t } = useT();  t("nav.home");  t("activity.heart_rate.avg", { bpm: 120 })
 */
type Dict = { [k: string]: string | Dict };

const modules = import.meta.glob<Dict>("../locales/en/*.json", { eager: true, import: "default" });

function merge(a: Dict, b: Dict): Dict {
  const out: Dict = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k];
    out[k] = typeof v === "object" && typeof cur === "object" ? merge(cur, v) : v;
  }
  return out;
}

const dictionary: Dict = Object.values(modules).reduce<Dict>((acc, m) => merge(acc, m), {});

export function t(key: string, vars?: Record<string, string | number>): string {
  let cur: string | Dict | undefined = dictionary;
  for (const part of key.split(".")) {
    if (typeof cur !== "object") {
      cur = undefined;
      break;
    }
    cur = cur[part];
  }
  if (typeof cur !== "string") return key; // visible fallback, easy to spot missing keys
  return vars ? cur.replace(/\{(\w+)\}/g, (_, n) => String(vars[n] ?? `{${n}}`)) : cur;
}

export function useT() {
  return { t };
}
