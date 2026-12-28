/**
 * Minimal i18n. Every file in src/locales/en/*.json is deep-merged into one dictionary,
 * so each feature owns its own file (e.g. locales/en/home.json) and adds its own keys.
 * Usage: const { t } = useT();  t("nav.home");  t("activity.heart_rate.avg", { bpm: 120 })
 */
type Dictionary = { [key: string]: string | Dictionary };

const modules = import.meta.glob<Dictionary>("../locales/en/*.json", { eager: true, import: "default" });

function merge(base: Dictionary, override: Dictionary): Dictionary {
  const result: Dictionary = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = result[key];
    result[key] = typeof value === "object" && typeof current === "object" ? merge(current, value) : value;
  }
  return result;
}

const dictionary: Dictionary = Object.values(modules).reduce<Dictionary>((accumulator, entry) => merge(accumulator, entry), {});

export function t(key: string, vars?: Record<string, string | number>): string {
  let current: string | Dictionary | undefined = dictionary;
  for (const part of key.split(".")) {
    if (typeof current !== "object") {
      current = undefined;
      break;
    }
    current = current[part];
  }
  if (typeof current !== "string") return key; // visible fallback, easy to spot missing keys
  return vars ? current.replace(/\{(\w+)\}/g, (_, varName) => String(vars[varName] ?? `{${varName}}`)) : current;
}

export function useT() {
  return { t };
}
