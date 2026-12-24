import { invoke, isTauri } from "@tauri-apps/api/core";
import { isLessonDocument, isQuizDocument, LESSON_STORAGE_PREFIX, readLesson } from "../contract";
import type { Lesson } from "../contract";
import { lessonJob } from "./archive";
import { lesson_draft_matches, lesson_draft_paths, prepare_browser_lesson_draft, restore_lesson_draft, validate_lesson_file } from "../../../content/content.js";
import { getContent } from "../../../shared/core";
import { getCatalog } from "../../../shared/catalog/load";
import type { Catalog } from "../../../shared/catalog/types";
import { loadBrowserLessonContent, loadLessonImages, prepareImportedLesson, readLessonImageBytes, removeLessonImages, retainBrowserLessonContent, retainBrowserLessonImages, storeBrowserLessonContent, storeBrowserLessonImages } from "./images";
import type { LessonImages } from "./images";
import { lessonImagePaths } from "../rich-text";
import { lessonContentOnly } from "../sections";

type BrowserDraft = {
  metadata: string;
  contents: [string, string][];
  compacted: [string, string][];
  paths: string[];
  imagePaths: string[];
};

async function readStoredLesson(id: string, raw: string) {
  const paths = new Set(lesson_draft_paths(raw));
  if (!paths.size) return readLesson(JSON.parse(raw), true);
  let contents = new Map<string, string>();
  try { contents = await loadBrowserLessonContent(id, paths); }
  catch (error) { console.error("Saved lesson resources could not be opened", id, error); }
  return readLesson(JSON.parse(restore_lesson_draft(raw, [...contents])), true);
}

export async function listStudyDocuments() {
  const documents: Lesson[] = [];
  const invalidKeys: string[] = [];
  const accepts = (value: unknown) => isLessonDocument(value) || isQuizDocument(value);
  if (isTauri()) {
    for (const [key, raw] of await invoke<[string, string | null][]>("list_saved_lessons")) {
      try {
        if (raw === null) throw new Error("Missing study document");
        const value = JSON.parse(raw);
        if (!accepts(value)) throw new Error("Unknown study document type");
        documents.push(readLesson(value, true));
      } catch { invalidKeys.push(key); }
    }
    return { documents, invalidKeys };
  }
  const keys = Object.keys(localStorage).filter(key => key.startsWith(LESSON_STORAGE_PREFIX));
  for (const key of keys) {
    try {
      const id = key.slice(LESSON_STORAGE_PREFIX.length);
      const lesson = await withLessonLock(id, async () => {
        const raw = localStorage.getItem(key);
        return raw === null ? undefined : readStoredLesson(id, raw);
      });
      if (!lesson) continue;
      if (!accepts(lesson)) throw new Error("Unknown study document type");
      if (key !== LESSON_STORAGE_PREFIX + lesson.id) throw new Error("Lesson ID does not match its storage key");
      documents.push(lesson);
    } catch {
      invalidKeys.push(key);
    }
  }
  return { documents, invalidKeys };
}

export async function saveLesson(lesson: Lesson, previous?: Lesson, incoming: LessonImages = new Map()) {
  readLesson(lesson, true);
  const imagePaths = lessonImagePaths(lesson);
  const additions = new Map([...incoming].filter(([path]) => imagePaths.has(path)));
  if (isTauri()) {
    const previousPaths = previous ? lessonImagePaths(previous) : new Set<string>();
    const entries = [...additions].filter(([path]) => !previousPaths.has(path));
    const images = await readLessonImageBytes(entries);
    return invoke<void>("save_lesson", { id: lesson.id, json: JSON.stringify(lesson), expected: previous ? JSON.stringify(previous) : null,
      incoming: images.map(([path, bytes]) => [path, Array.from(bytes)]) });
  }
  return withLessonLock(lesson.id, async () => {
    const key = LESSON_STORAGE_PREFIX + lesson.id;
    const current = localStorage.getItem(key);
    const stored = current !== null && previous ? JSON.stringify(await readStoredLesson(lesson.id, current)) : undefined;
    if (current !== null && !previous || !lesson_draft_matches(stored, previous && JSON.stringify(previous))) {
      throw new Error("The lesson changed in another tab.");
    }
    const images = await loadLessonImages(lesson.id);
    const previousPaths = new Set(images.keys());
    const newImages = new Map([...additions].filter(([path]) => !previousPaths.has(path)));
    for (const [path, blob] of newImages) images.set(path, blob);
    const plan = prepare_browser_lesson_draft(JSON.stringify(lesson),
      previous && JSON.stringify(previous), [...images].map(([path, blob]) => [path, blob.size])) as BrowserDraft;
    const { metadata, contents, compacted, paths } = plan;
    try {
      await storeBrowserLessonImages(lesson.id, newImages);
      await storeBrowserLessonContent(lesson.id, new Map(contents));
      if (localStorage.getItem(key) !== current) throw new Error("The lesson changed in another tab.");
      localStorage.setItem(key, metadata);
    } catch (error) {
      await retainBrowserLessonImages(lesson.id, previousPaths, current).catch(cleanupError => console.error("Lesson image rollback failed", cleanupError));
      throw error;
    }
    try {
      if (compacted.length) await storeBrowserLessonContent(lesson.id, new Map(compacted));
      await retainBrowserLessonContent(lesson.id, new Set(paths), () => localStorage.getItem(key) === metadata);
    }
    catch (error) { console.error("Lesson resource cleanup failed", error); }
    try { await retainBrowserLessonImages(lesson.id, new Set(plan.imagePaths), metadata); }
    catch (error) { console.error("Lesson image cleanup failed", error); }
  });
}

function withLessonLock<T>(id: string, action: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request(LESSON_STORAGE_PREFIX + id, action) : action();
}

export async function removeLesson(lesson: Lesson) {
  if (isTauri()) return invoke<void>("remove_lesson", { id: lesson.id, expected: JSON.stringify(lesson) });
  return withLessonLock(lesson.id, async () => {
    const key = LESSON_STORAGE_PREFIX + lesson.id;
    const current = localStorage.getItem(key);
    if (!current || !lesson_draft_matches(JSON.stringify(await readStoredLesson(lesson.id, current)), JSON.stringify(lesson))) {
      throw new Error("The lesson changed in another tab.");
    }
    localStorage.removeItem(key);
    await retainBrowserLessonContent(lesson.id, new Set(), () => localStorage.getItem(key) === null)
      .catch(error => console.error("Lesson resource cleanup failed", error));
    await removeLessonImages(lesson.id, () => localStorage.getItem(key) === null).catch(error => console.error("Lesson image cleanup failed", error));
  });
}

export async function unpackStudyDocument(name: string, bytes: Uint8Array<ArrayBuffer>) {
  await getContent();
  validate_lesson_file(name, bytes.byteLength);
  const result = await lessonJob({ operation: "open", name, bytes });
  const images: LessonImages = new Map(result.images!.map(([path, bytes, mime]) => [path, new Blob([bytes], { type: mime })]));
  const lesson: unknown = JSON.parse(result.json!);
  if (result.preloadModelIds?.length && lesson && typeof lesson === "object") {
    Object.assign(lesson, { preloadModelIds: result.preloadModelIds });
  }
  return { lesson, images };
}

export async function importStudyDocument(file: File) {
  await getContent();
  validate_lesson_file(file.name, file.size);
  const { lesson, images } = await unpackStudyDocument(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!isLessonDocument(lesson) && !isQuizDocument(lesson)) throw new Error("Unknown study document type");
  return { lesson: readLesson(lesson, true), images };
}

export async function saveImportedLesson(lesson: Lesson, images: LessonImages, previous?: Lesson) {
  const storedImages = await loadLessonImages(lesson.id);
  const { importedLesson, additions } = await prepareImportedLesson(lesson, previous, storedImages, images);
  await saveLesson(importedLesson, previous, additions);
  return importedLesson;
}

export async function packStudyDocument(lesson: Lesson, language: string, catalog?: Catalog, fileImages?: LessonImages) {
  const ownedCatalog = catalog ? undefined : await getCatalog();
  let modelIds: string[];
  try { modelIds = (catalog ?? ownedCatalog!).lessonModels(lesson); }
  finally { ownedCatalog?.free(); }
  const paths = lessonImagePaths(lesson);
  const images = fileImages ? [...fileImages].filter(([path]) => paths.has(path)) : [...await loadLessonImages(lesson.id, paths)];
  return lessonJob({ operation: "export", json: JSON.stringify(lesson), language, modelIds,
    images: await readLessonImageBytes(images) });
}

export async function exportLesson(lesson: Lesson, language: string, catalog?: Catalog, fileImages?: LessonImages) {
  const exportedLesson = isQuizDocument(lesson) ? lesson : lessonContentOnly(lesson);
  const result = await packStudyDocument(exportedLesson, language, catalog, fileImages);
  if (isTauri()) return invoke<void>("export_lesson_file", result.bytes!, {
    headers: { "soma-lesson-filename": encodeURIComponent(result.name!) },
  });
  const url = URL.createObjectURL(new Blob([result.bytes!], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = result.name!;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
