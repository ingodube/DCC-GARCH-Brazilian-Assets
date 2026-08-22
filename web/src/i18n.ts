import en from "../../dashboard/locales/en.json";
import pt from "../../dashboard/locales/pt-BR.json";
import type { Language } from "./types";

type Catalog = Record<string, string>;
const catalogs: Record<Language, Catalog> = { en, "pt-BR": pt };

export function tr(language: Language, key: string, values: Record<string, string | number> = {}): string {
  const template = catalogs[language][key] ?? catalogs.en[key] ?? key;
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), template);
}

export function formatPercent(language: Language, value: number, digits = 2): string {
  return new Intl.NumberFormat(language === "pt-BR" ? "pt-BR" : "en-US", { style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

export function formatNumber(language: Language, value: number, digits = 2): string {
  return new Intl.NumberFormat(language === "pt-BR" ? "pt-BR" : "en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

export function initialLanguage(): Language {
  const query = new URLSearchParams(window.location.search).get("lang");
  if (query === "pt-BR" || query === "en") return query;
  const stored = window.localStorage.getItem("portfolio-language");
  return stored === "pt-BR" ? "pt-BR" : "en";
}
