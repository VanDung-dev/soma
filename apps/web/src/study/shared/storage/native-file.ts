import { invoke } from "@tauri-apps/api/core";
import { lessonImagePaths } from "../rich-text";
import { readLesson } from "../contract";
import type { Lesson } from "../contract";
import type { LessonImages } from "./images";
import { packStudyDocument, unpackStudyDocument } from "./source";

export type StudyFileRequest = { id: string; name: string; progress_id: string };
export type OpenStudyFile = StudyFileRequest & { lesson: Lesson; images: LessonImages };

export async function readStudyFile(request: StudyFileRequest): Promise<OpenStudyFile> {
  const bytes = await invoke<ArrayBuffer | number[]>("read_study_file", { id: request.id });
  const { lesson: document, images } = await unpackStudyDocument(request.name, new Uint8Array(bytes));
  const lesson = readLesson(document, true);
  return { ...request, lesson, images };
}

export async function saveStudyFile(file: OpenStudyFile, lesson: Lesson, language: string, images = file.images) {
  const paths = lessonImagePaths(lesson);
  const referenced = new Map([...images].filter(([path]) => paths.has(path)));
  const result = await packStudyDocument(lesson, language, undefined, referenced);
  await invoke("save_study_file", result.bytes!, { headers: { "soma-study-file": file.id } });
  file.images.clear();
  for (const [path, blob] of referenced) file.images.set(path, blob);
}

export function closeStudyFile(id: string) {
  return invoke("close_study_file", { id });
}
