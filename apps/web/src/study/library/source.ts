import { emptyLessonText, isLessonDocument, lessonSceneStep } from "../shared/contract";
import type { Lesson, LessonStep, QuizDocument } from "../shared/contract";
import { loadLessonImages } from "../shared/storage/images";
import { listLegacyQuizzes } from "./legacy-quiz-store";
import { lessonImagePaths } from "../shared/rich-text";
import { applySavedScene } from "../shared/sections";
import { listStudyDocuments, saveLesson } from "../shared/storage/source";

const migratedPrefix = "soma.quiz-migration-v1:";

function fromLesson(source: Lesson): QuizDocument | undefined {
  const steps = source.steps.flatMap((step, index): LessonStep[] => {
    if (!step.questions?.length && !step.questionRef) return [];
    const questionStep = { ...step, instruction: emptyLessonText, mode: "questions" as const };
    const scene = step.kind === "text" ? lessonSceneStep(source, index) : undefined;
    if (!scene) return [questionStep];
    return [applySavedScene(questionStep, scene)];
  });
  if (!steps.length) return;
  return { ...source, id: `quiz-from-${source.id}`, kind: "quiz", version: 1, steps };
}

export async function loadStudyLibrary() {
  const migrate = async () => {
    const library = await listStudyDocuments();
    const copies = listLegacyQuizzes();
    const originals = library.documents.filter(isLessonDocument);
    const existing = new Set(library.documents.map(document => document.id));
    let failed = copies.unreadable;

    async function copy(quiz: QuizDocument, sourceId?: string) {
      const key = migratedPrefix + quiz.id;
      try {
        if (localStorage.getItem(key)) return;
        if (existing.has(quiz.id)) {
          localStorage.setItem(key, "1");
          return;
        }
        if (quiz.steps.some(step => step.questionRef)) throw new Error("Could not read all source questions");
        const images = sourceId ? await loadLessonImages(sourceId, lessonImagePaths(quiz)) : undefined;
        await saveLesson(quiz, undefined, images);
        library.documents.push(quiz);
        existing.add(quiz.id);
        localStorage.setItem(key, "1");
      } catch (cause) {
        failed++;
        console.error("Could not copy a saved quiz", quiz.id, cause);
      }
    }

    for (const original of originals) {
      const quiz = fromLesson(original);
      if (quiz) await copy(quiz, original.id);
    }
    for (const old of copies.quizzes) {
      const steps: LessonStep[] = old.questions.length ? [{
        id: "questions", kind: "text", title: old.title, instruction: emptyLessonText, mode: "questions", questions: old.questions,
      }] : [];
      await copy({ id: old.id, kind: "quiz", version: 1, title: old.title, summary: emptyLessonText, modelId: "", steps });
    }
    return { ...library, failed };
  };
  return navigator.locks ? navigator.locks.request(migratedPrefix, migrate) : migrate();
}
