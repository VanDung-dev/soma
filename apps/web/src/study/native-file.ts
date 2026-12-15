import { invoke } from "@tauri-apps/api/core";
import { readLesson } from "./contract";
import type { Lesson } from "./contract";
import type { LessonImages } from "./images";
import { packStudyDocument, unpackStudyDocument } from "./source";
import { readLesson as readQuiz } from "../quiz/shared/contract";
import type { Lesson as Quiz } from "../quiz/shared/contract";

export type StudyFileRequest = { id: string; name: string; progress_id: string };
export type OpenStudyFile<T extends Lesson> = StudyFileRequest & { lesson: T; images: LessonImages };

export type NativeStudyFile =
  | ({ variant: "lesson" } & OpenStudyFile<Lesson>)
  | ({ variant: "quiz" } & OpenStudyFile<Quiz>);

export async function readStudyFile(request: StudyFileRequest): Promise<NativeStudyFile> {
  const bytes = await invoke<ArrayBuffer | number[]>("read_study_file", { id: request.id });
  const { lesson, images } = await unpackStudyDocument(request.name, new Uint8Array(bytes));
  return request.name.toLowerCase().endsWith(".somaquiz")
    ? { ...request, variant: "quiz", lesson: readQuiz(lesson, true), images }
    : { ...request, variant: "lesson", lesson: readLesson(lesson, true), images };
}

export async function saveStudyFile(file: OpenStudyFile<Lesson>, lesson: Lesson, language: string) {
  const result = await packStudyDocument(lesson, language, undefined, file.images);
  await invoke("save_study_file", result.bytes!, { headers: { "soma-study-file": file.id } });
}

export function closeStudyFile(id: string) {
  return invoke("close_study_file", { id });
}
