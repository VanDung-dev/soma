import { invoke, isTauri } from "@tauri-apps/api/core";
import { newLessonId } from "../contract";

type CloudCopy = { etag: string; sha256: string };
export type CloudLesson = { id: string; title?: string; etag: string; updated_at: string; trashed_until?: string };
type CloudPage = { items: CloudLesson[]; next_cursor: string };

async function accepted(response: Response) {
  if (!response.ok) throw (await response.json()).error;
  return response;
}

export async function lessonHash(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function findCloudCopy(id: string): Promise<CloudCopy | undefined> {
  if (isTauri()) return await invoke<CloudCopy | null>("find_cloud_lesson", { id }) ?? undefined;
  const response = await fetch(`/v1/study/${id}`, { method: "HEAD" });
  if (response.status === 404) return;
  if (response.status === 401) throw "unauthorized";
  const etag = response.headers.get("ETag"), sha256 = response.headers.get("X-Content-SHA256");
  if (!response.ok || !etag || !sha256) throw "unavailable";
  return { etag, sha256 };
}

export async function readCloudLessons(trashed = false): Promise<CloudLesson[]> {
  const lessons: CloudLesson[] = [];
  let cursor = "";
  do {
    const page: CloudPage = isTauri() ? await invoke("list_cloud_lessons", { trashed, cursor })
      : await (await accepted(await fetch(`/v1/${trashed ? "trash" : "study"}?cursor=${cursor}`))).json();
    lessons.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return lessons;
}

export async function fetchCloudLesson(id: string, etag: string) {
  const bytes: ArrayBuffer = isTauri() ? await invoke("download_lesson", { id, etag })
    : await (await accepted(await fetch(`/v1/study/${id}`, { headers: { "If-Match": etag } }))).arrayBuffer();
  return new Uint8Array(bytes);
}

export async function deleteCloudLesson(id: string, etag: string) {
  if (isTauri()) return invoke<void>("delete_cloud_lesson", { id, etag });
  await accepted(await fetch(`/v1/study/${id}`, { method: "DELETE", headers: { "If-Match": etag, "Idempotency-Key": newLessonId() } }));
}

export async function restoreCloudLesson(id: string) {
  if (isTauri()) return invoke<void>("restore_cloud_lesson", { id });
  await accepted(await fetch(`/v1/trash/${id}/restore`, { method: "POST" }));
}

export async function purgeCloudLesson(id: string, etag: string) {
  if (isTauri()) return invoke<void>("purge_cloud_lesson", { id, etag });
  await accepted(await fetch(`/v1/trash/${id}`, { method: "DELETE", headers: { "If-Match": etag } }));
}

export async function uploadLesson(id: string, bytes: Uint8Array<ArrayBuffer>, sha256: string, title: string, replaces?: string): Promise<string> {
  const label = encodeURIComponent(Array.from(title).slice(0, 200).join(""));
  if (isTauri()) return invoke("upload_lesson", bytes, { headers: { "soma-lesson-id": id, "soma-lesson-sha256": sha256, "soma-lesson-title": label, ...(replaces ? { "soma-lesson-replaces": replaces } : {}) } });
  const response = await accepted(await fetch(`/v1/study/${id}`, { method: "PUT", body: bytes, headers: {
    "Content-Type": "application/octet-stream", "Idempotency-Key": newLessonId(), "X-Content-SHA256": sha256, "X-Lesson-Title": label,
    ...(replaces ? { "If-Match": replaces } : { "If-None-Match": "*" }),
  } }));
  return response.headers.get("ETag")!;
}
