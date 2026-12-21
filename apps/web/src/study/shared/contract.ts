import * as content from "../../content/content.js";
import type { Language } from "../../shared/i18n";
import type { SceneView } from "../../shared/viewer/contracts";

export const LESSON_STORAGE_PREFIX = "soma.lesson-v1:";

export type LessonText = { vi: string; en: string; html?: ("vi" | "en")[] };
export const emptyLessonText: LessonText = { vi: "", en: "" };
export type LessonMode = "content" | "questions" | "content_questions";
export type ModelTagPosition = { x: number; y: number };
export type ModelTag = { structureId: string; text: Pick<LessonText, "vi" | "en">; position?: ModelTagPosition };
export type LessonQuestion = {
  id: string;
  prompt: LessonText;
  choices: { id: string; text: LessonText }[];
  explanation: LessonText;
  view?: SceneView;
  notes?: ModelTag[];
  notesAfterCheck?: boolean;
} & ({ answerId: string; answerIds?: never } | { answerId?: never; answerIds: string[] });

type StepContent = { id: string; title: LessonText; instruction: LessonText; showModel?: boolean; mode?: LessonMode;
  questions?: LessonQuestion[]; sceneRef?: string; questionRef?: string; labelIds?: string[]; singleQuestion?: boolean;
  modelTags?: ModelTag[] };
export type LessonScene = { modelIds?: string[]; targetId: string; visibleIds?: string[]; view?: SceneView };
export type LessonStep = StepContent & ({ kind: "text" } | LessonScene & { kind: "observe" });
export type LessonImageCrop = { zoom: number; x: number; y: number };
export type StudyDocumentKind = "lesson" | "quiz";
export type LessonLocale = { language: Language; fallback: boolean };

export function lessonDisplayLocale(language: Language): LessonLocale {
  return { language, fallback: true };
}

export function studyFileExtension(variant: StudyDocumentKind) {
  return variant === "quiz" ? ".somaquiz" : ".somalesson";
}

export const studyFileExtensions = [studyFileExtension("lesson"), studyFileExtension("quiz")];

export type Lesson = {
  id: string;
  kind?: StudyDocumentKind;
  version: number;
  createdAt?: number;
  updatedAt?: number;
  title: LessonText;
  summary: LessonText;
  author?: string;
  schoolName?: string;
  schoolLogo?: string;
  schoolLogoCrop?: LessonImageCrop;
  cover?: string;
  coverCrop?: LessonImageCrop;
  modelId: string;
  modelIds?: string[];
  preloadModelIds?: string[];
  scene?: LessonScene;
  sceneRef?: string;
  steps: LessonStep[];
  languages?: ("vi" | "en")[];
};
export type QuizDocument = Lesson & { kind: "quiz" };

export function nextLessonRevision(version: number, previous: Lesson | undefined, now: number): Pick<Lesson, "version" | "createdAt" | "updatedAt"> {
  return content.next_lesson_revision(version, previous, now);
}

export function newLessonId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, "0")).join("");
}

export function isLessonDocument(value: unknown) {
  return !(value && typeof value === "object" && "kind" in value && value.kind !== "lesson");
}

export function isQuizDocument(value: unknown): value is { kind: "quiz" } {
  return !!value && typeof value === "object" && "kind" in value && value.kind === "quiz";
}

export function studyDocumentVariant(lesson: Lesson): StudyDocumentKind {
  return isQuizDocument(lesson) ? "quiz" : "lesson";
}

type ValidationReason = "details" | "stepText" | "target" | "choices" | "scope";
export class LessonValidationError extends Error {
  readonly reason: ValidationReason;
  readonly step: number;

  constructor(reason: ValidationReason, message: string, step = 0) {
    super(message);
    this.reason = reason;
    this.step = step;
  }
}

export function lessonTextLanguage(value: LessonText, language: Language, fallback: boolean): Language {
  return fallback && !value[language].trim() ? (language === "vi" ? "en" : "vi") : language;
}

export function lessonText(value: LessonText, language: Language, fallback = true) {
  return value[lessonTextLanguage(value, language, fallback)].trim();
}

export function lessonLanguageTag(lesson: Lesson): "vi" | "en" | "vi/en" {
  const first = lesson.languages?.[0];
  if (first && lesson.languages?.length === 1) {
    return first;
  }
  if (lesson.languages && lesson.languages.length >= 2) {
    return "vi/en";
  }
  const hasVi = Boolean(lesson.title.vi?.trim() || lesson.summary.vi?.trim());
  const hasEn = Boolean(lesson.title.en?.trim() || lesson.summary.en?.trim());
  if (hasVi && !hasEn) return "vi";
  if (hasEn && !hasVi) return "en";
  return "vi/en";
}

export function lessonMode({ instruction, questions, questionRef }: LessonStep): LessonMode {
  return content.lesson_section_mode({ instruction, questions, questionRef }) as LessonMode;
}

export function withLessonSectionMode(step: LessonStep): LessonStep {
  return { ...step, mode: lessonMode(step) };
}

export function lessonSectionDisplay({ mode, instruction, questions = [], questionRef }: LessonStep, language: Language, fallback: boolean) {
  const { instructionLanguage, questionIds } = content.lesson_section_display({ mode, instruction, questions, questionRef }, language, fallback) as {
    instructionLanguage?: Language; questionIds: string[];
  };
  const visible = new Set(questionIds);
  return { instructionLanguage, questions: questions.filter(question => visible.has(question.id)) };
}

export function removeLessonChoice(question: LessonQuestion, choiceId: string): LessonQuestion {
  return content.lesson_remove_choice(question, choiceId);
}

export function lessonQuestionDisplay({ id, prompt, explanation, choices, answerId, answerIds, view, notes, notesAfterCheck }: LessonQuestion,
  language: Language, fallback: boolean) {
  const display = content.lesson_question_display({ choices, answerId, answerIds }, language, fallback) as {
    choices: [string, Language][]; answerIds: string[]; canSubmit: boolean;
  };
  const texts = new Map(choices.map(choice => [choice.id, choice.text]));
  return { id, prompt, explanation, view, notes, notesAfterCheck, answerIds: display.answerIds, canSubmit: display.canSubmit,
    choices: display.choices.map(([id, language]) => ({ id, label: texts.get(id)?.[language].trim() ?? "" })) };
}

export type LessonQuestionDisplay = ReturnType<typeof lessonQuestionDisplay>;

export function selectLessonAnswer(current: readonly string[], id: string, checked: boolean, multiple: boolean): string[] {
  if (!multiple) return [id];
  return checked ? [...current, id] : current.filter(answer => answer !== id);
}

export function updateLessonAnswerIds(question: LessonQuestion, selected: string[]): LessonQuestion {
  const { answerId, answerIds, ...fields } = question;
  return selected.length > 1 ? { ...fields, answerIds: selected } : { ...fields, answerId: selected[0] ?? "" };
}

export function lessonSceneFields(scene: (LessonScene & { sceneRef?: string }) | undefined, modelIds: string[]): LessonScene & { sceneRef?: string } {
  return content.lesson_scene_fields(scene, modelIds);
}

export function lessonSnapshotFields(previous: LessonStep, requested: LessonStep): (keyof LessonScene | "kind")[] | undefined {
  const sceneData = ({ kind, showModel, modelIds, targetId, visibleIds, view }: LessonStep & Partial<LessonScene>) =>
    JSON.stringify({ kind, showModel, modelIds, targetId, visibleIds, view });
  return content.lesson_scene_snapshot_fields(sceneData(previous), sceneData(requested));
}

export function lessonSceneStep(lesson: Lesson, index: number) {
  return lesson.steps[content.lesson_scene_index(JSON.stringify(lesson), index)] as Exclude<LessonStep, { kind: "text" }> | undefined;
}

function validation(action: () => void) {
  try { action(); }
  catch (cause) {
    if (cause && typeof cause === "object" && "reason" in cause) {
      const error = cause as { reason: ValidationReason; message: string; step: number };
      throw new LessonValidationError(error.reason, error.message, error.step);
    }
    throw cause;
  }
}

export function readLesson(value: unknown, draft = false): Lesson {
  validation(() => content.validate_lesson(JSON.stringify(value) ?? "null", draft));
  return value as Lesson;
}

function membership(lesson: Lesson, members: (id: string) => readonly string[]) {
  const ids = new Set([
    ...lesson.steps.flatMap(step => step.kind === "text" ? [] : [step.targetId, ...(step.modelIds ?? [])]),
    ...(lesson.scene?.modelIds ?? []), ...(lesson.modelIds ?? []), lesson.modelId,
  ]);
  return Object.fromEntries([...ids].map(id => [id, members(id)]));
}

export function validateLessonTargets(lesson: Lesson, structureIds: readonly string[], members: (id: string) => readonly string[]) {
  validation(() => content.lesson_targets(JSON.stringify(lesson), structureIds, membership(lesson, members)));
}

export function lessonPreviewIssues(lesson: Lesson, structureIds: readonly string[], members: (id: string) => readonly string[]) {
  const issues = content.lesson_preview_issues(JSON.stringify(lesson), structureIds, membership(lesson, members)) as
    [string, { reason: ValidationReason; message: string; step: number }][];
  return new Map(issues.map(([id, error]) => [id, new LessonValidationError(error.reason, error.message, error.step)]));
}
