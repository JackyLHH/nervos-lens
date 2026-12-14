export const locales = ["zh", "en"] as const;
export type Locale = typeof locales[number];

export const languageTag = { zh: "zh-CN", en: "en" } as const;

export function isLocale(value: string): value is Locale {
  return value === "zh" || value === "en";
}

export function choose<T>(locale: Locale, chinese: T, english: T): T {
  return locale === "zh" ? chinese : english;
}
