import { invoke } from "@tauri-apps/api/core";
import { isQuizDocument, readLesson } from "./contract";
import type { Lesson, QuizDocument } from "./contract";
import type { LessonImages } from "./images";
import { packStudyDocument, unpackStudyDocument } from "./source";

export type StudyFileRequest = { id: string; name: string; progress_id: string };
export type OpenStudyFile<T extends Lesson> = StudyFileRequest & { lesson: T; images: LessonImages };

export type NativeStudyFile =
  | ({ variant: "lesson" } & OpenStudyFile<Lesson>)
  | ({ variant: "quiz" } & OpenStudyFile<QuizDocument>);

export async function readStudyFile(request: StudyFileRequest): Promise<NativeStudyFile> {
  const bytes = await invoke<ArrayBuffer | number[]>("read_study_file", { id: request.id });
  const { lesson: document, images } = await unpackStudyDocument(request.name, new Uint8Array(bytes));
  const lesson = readLesson(document, true);
  return isQuizDocument(lesson)
    ? { ...request, variant: "quiz", lesson, images }
    : { ...request, variant: "lesson", lesson, images };
}

export async function saveStudyFile(file: OpenStudyFile<Lesson>, lesson: Lesson, language: string) {
  const result = await packStudyDocument(lesson, language, undefined, file.images);
  await invoke("save_study_file", result.bytes!, { headers: { "soma-study-file": file.id } });
}

export function closeStudyFile(id: string) {
  return invoke("close_study_file", { id });
}
