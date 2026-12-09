import type { Lesson as OriginalLesson } from "../lessons/shared/contract";
import { lessonSceneStep } from "../lessons/shared/contract";
import { listLessons as listOriginalLessons } from "../lessons/shared/source";
import { emptyLessonText } from "./shared/contract";
import type { Lesson, LessonStep } from "./shared/contract";
import { loadLessonImages, storeLessonImages } from "./shared/images";
import { lessonImagePaths } from "./shared/rich-text";
import { listLessons, saveLesson } from "./shared/source";
import { listQuizzes as listOriginalQuizzes } from "./store";

const migratedPrefix = "soma.quiz-migration-v1:";

function fromLesson(source: OriginalLesson): Lesson | undefined {
  const steps = source.steps.flatMap((step, index): LessonStep[] => {
    if (!step.questions?.length && !step.questionRef) return [];
    const questionStep = { ...step, instruction: emptyLessonText, mode: "questions" as const };
    const scene = step.kind === "text" ? lessonSceneStep(source, index) : undefined;
    if (!scene) return [questionStep];
    const { modelIds, targetId, visibleIds, view, sceneRef } = scene;
    return [{ ...questionStep, kind: "observe", modelIds, targetId, visibleIds, view, sceneRef }];
  });
  if (!steps.length) return;
  return { ...source, id: `quiz-from-${source.id}`, kind: "quiz", version: 1, steps };
}

export async function loadQuizLibrary(originalLessons?: readonly OriginalLesson[]) {
  const migrate = async () => {
    const library = await listLessons();
    const copies = listOriginalQuizzes();
    const originals = originalLessons ?? (await listOriginalLessons()).lessons;
    const existing = new Set(library.lessons.map(quiz => quiz.id));
    let failed = copies.unreadable;

    async function copy(quiz: Lesson, sourceId?: string) {
      const key = migratedPrefix + quiz.id;
      try {
        if (localStorage.getItem(key)) return;
        if (existing.has(quiz.id)) {
          localStorage.setItem(key, "1");
          return;
        }
        if (quiz.steps.some(step => step.questionRef)) throw new Error("Could not read all source questions");
        if (sourceId) {
          const paths = lessonImagePaths(quiz);
          const images = await loadLessonImages(sourceId, paths);
          const used = new Map([...images].filter(([path]) => paths.has(path)));
          if (used.size !== paths.size) throw new Error("Could not copy all quiz images");
          await storeLessonImages(quiz.id, used);
        }
        await saveLesson(quiz);
        library.lessons.push(quiz);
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
