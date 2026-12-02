import type { Language } from "../../i18n";
import type { LessonText } from "./contract";

export type LessonLocale = { language: Language; fallback: boolean };

export function lessonDisplayLocale(language: Language, previewLanguage?: Language): LessonLocale {
  return { language: previewLanguage ?? language, fallback: previewLanguage === undefined };
}

export function lessonTextLanguage(value: LessonText, language: Language, fallback: boolean): Language {
  return fallback && !value[language].trim() ? (language === "vi" ? "en" : "vi") : language;
}
