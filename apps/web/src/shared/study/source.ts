import { invoke, isTauri } from "@tauri-apps/api/core";
import { isLessonDocument, isQuizDocument, LESSON_STORAGE_PREFIX, readLesson, readQuizDocument } from "./contract";
import type { Lesson } from "./contract";
import { lessonJob } from "./archive";
import { lesson_draft_matches, lesson_draft_paths, next_lesson_revision, prepare_browser_lesson_draft, restore_lesson_draft, validate_lesson_file } from "../../content/content.js";
import { getCatalog, getContent } from "../core";
import type { Catalog } from "../catalog/types";
import { loadBrowserLessonContent, loadLessonImages, removeLessonImages, retainBrowserLessonContent, retainLessonImages, storeBrowserLessonContent } from "./images";
import type { LessonImages } from "./images";
import { lessonImagePaths } from "./rich-text";

type BrowserDraft = {
  metadata: string;
  contents: [string, string][];
  compacted: [string, string][];
  paths: string[];
  imagePaths: string[];
};

type StudyDocumentReader<T extends Lesson> = (value: unknown, draft: boolean) => T;

async function readStoredLesson<T extends Lesson>(id: string, raw: string, read: StudyDocumentReader<T>) {
  const paths = new Set(lesson_draft_paths(raw));
  if (!paths.size) return read(JSON.parse(raw), true);
  let contents = new Map<string, string>();
  try { contents = await loadBrowserLessonContent(id, paths); }
  catch (error) { console.error("Saved lesson resources could not be opened", id, error); }
  return read(JSON.parse(restore_lesson_draft(raw, [...contents])), true);
}

async function listStudyDocuments<T extends Lesson>(accepts: (value: unknown) => boolean, read: StudyDocumentReader<T>) {
  const lessons: T[] = [];
  const invalidKeys: string[] = [];
  if (isTauri()) {
    for (const [key, raw] of await invoke<[string, string | null][]>("list_saved_lessons")) {
      if (raw === null) invalidKeys.push(key);
      else {
        const value = JSON.parse(raw);
        if (accepts(value)) lessons.push(read(value, true));
      }
    }
    return { lessons, invalidKeys };
  }
  const keys = Object.keys(localStorage).filter(key => key.startsWith(LESSON_STORAGE_PREFIX));
  for (const key of keys) {
    try {
      const id = key.slice(LESSON_STORAGE_PREFIX.length);
      const lesson = await withLessonLock(id, async () => {
        const raw = localStorage.getItem(key);
        return raw === null || !accepts(JSON.parse(raw)) ? undefined : readStoredLesson(id, raw, read);
      });
      if (!lesson) continue;
      if (key !== LESSON_STORAGE_PREFIX + lesson.id) throw new Error("Lesson ID does not match its storage key");
      lessons.push(lesson);
    } catch {
      invalidKeys.push(key);
    }
  }
  return { lessons, invalidKeys };
}

export function listLessons() {
  return listStudyDocuments(isLessonDocument, readLesson);
}

export function listQuizDocuments() {
  return listStudyDocuments(isQuizDocument, readQuizDocument);
}

export async function saveLesson(lesson: Lesson, previous?: Lesson) {
  readLesson(lesson, true);
  if (isTauri()) return invoke<void>("save_lesson", { id: lesson.id, json: JSON.stringify(lesson), expected: previous ? JSON.stringify(previous) : null });
  return withLessonLock(lesson.id, async () => {
    const key = LESSON_STORAGE_PREFIX + lesson.id;
    const current = localStorage.getItem(key);
    const stored = current !== null && previous ? JSON.stringify(await readStoredLesson(lesson.id, current, readLesson)) : undefined;
    if (current !== null && !previous || !lesson_draft_matches(stored, previous && JSON.stringify(previous))) {
      throw new Error("The lesson changed in another tab.");
    }
    const images = await loadLessonImages(lesson.id);
    const { metadata, contents, compacted, paths, imagePaths } = prepare_browser_lesson_draft(JSON.stringify(lesson),
      previous && JSON.stringify(previous), [...images].map(([path, blob]) => [path, blob.size])) as BrowserDraft;
    await storeBrowserLessonContent(lesson.id, new Map(contents));
    localStorage.setItem(key, metadata);
    try {
      if (compacted.length) await storeBrowserLessonContent(lesson.id, new Map(compacted));
      await retainBrowserLessonContent(lesson.id, new Set(paths));
    }
    catch (error) { console.error("Lesson resource cleanup failed", error); }
    try { await retainLessonImages(lesson.id, new Set(imagePaths), metadata); }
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
    if (!current || !lesson_draft_matches(JSON.stringify(await readStoredLesson(lesson.id, current, readLesson)), JSON.stringify(lesson))) {
      throw new Error("The lesson changed in another tab.");
    }
    localStorage.removeItem(key);
    await retainBrowserLessonContent(lesson.id, new Set(), () => localStorage.getItem(key) === null)
      .catch(error => console.error("Lesson resource cleanup failed", error));
    await removeLessonImages(lesson.id, () => localStorage.getItem(key) === null).catch(error => console.error("Lesson image cleanup failed", error));
  });
}

export function nextLessonRevision(version: number, previous: Lesson | undefined, now: number): Pick<Lesson, "version" | "createdAt" | "updatedAt"> {
  return next_lesson_revision(version, previous, now);
}

export function newLessonId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, "0")).join("");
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

export async function importStudyDocument<T extends Lesson>(file: File, accepts: (value: unknown) => boolean, title: "Lesson" | "Quiz") {
  await getContent();
  validate_lesson_file(file.name, file.size);
  const { lesson, images } = await unpackStudyDocument(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!accepts(lesson)) throw new Error(`Expected a ${title} archive`);
  return { lesson: lesson as T, images };
}

export async function packStudyDocument(lesson: Lesson, language: string, catalog?: Catalog, fileImages?: LessonImages) {
  const ownedCatalog = catalog ? undefined : await getCatalog();
  let modelIds: string[];
  try { modelIds = (catalog ?? ownedCatalog!).lessonModels(lesson); }
  finally { ownedCatalog?.free(); }
  const paths = lessonImagePaths(lesson);
  const images = fileImages ? [...fileImages].filter(([path]) => paths.has(path)) : [...await loadLessonImages(lesson.id, paths)];
  return lessonJob({ operation: "export", json: JSON.stringify(lesson), language, modelIds,
    images: await Promise.all(images.map(async ([path, blob]): Promise<[string, Uint8Array<ArrayBuffer>]> => [path, new Uint8Array(await blob.arrayBuffer())])) });
}

export async function exportLesson(lesson: Lesson, language: string, catalog?: Catalog, fileImages?: LessonImages) {
  const result = await packStudyDocument(lesson, language, catalog, fileImages);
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
