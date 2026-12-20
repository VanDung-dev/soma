import type { Language } from "../../shared/preferences/i18n";
import type { LessonText } from "./contract";

export type LessonLocale = { language: Language; fallback: boolean };

export function lessonDisplayLocale(language: Language): LessonLocale {
  return { language, fallback: true };
}

export function lessonTextLanguage(value: LessonText, language: Language, fallback: boolean): Language {
  return fallback && !value[language].trim() ? (language === "vi" ? "en" : "vi") : language;
}
