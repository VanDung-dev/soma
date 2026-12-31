import { useSyncExternalStore } from "react";
import { loadAccount } from "../../../shared/account";
import { lessonText, newLessonId, readLesson, studyFileExtension } from "../contract";
import type { Lesson } from "../contract";
import { packStudyDocument, readSavedLesson, saveImportedLesson, unpackStudyDocument } from "./source";
import { deleteCloudLesson, fetchCloudLesson, findCloudCopy, lessonHash, purgeCloudLesson, readCloudLessons, restoreCloudLesson, uploadLesson } from "./upload";
import type { CloudLesson } from "./upload";

const problems = ["conflict", "removed", "unauthorized", "account", "quota_exceeded", "damaged", "unavailable"] as const;
export type CloudProblem = typeof problems[number];
export type CloudState = "off" | "waiting" | "syncing" | "synced" | CloudProblem;

type CloudLink = { account: string; etag: string; sent?: string; pending?: string };

export const cloudAvailable = import.meta.env.DEV;
const linkPrefix = "soma.lesson-cloud-v1:";
const settleTime = 3000;
const retryTime = 30000;

const activity = new Map<string, "syncing" | CloudProblem>();
const waiting = new Set<string>();
const running = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let flushing = false;
let lastUploadBytes = 0;

function readLink(id: string): CloudLink | undefined {
  if (!cloudAvailable) return;
  try {
    const link = JSON.parse(localStorage.getItem(linkPrefix + id) ?? "null") as Partial<CloudLink> | null;
    if (typeof link?.account === "string" && typeof link.etag === "string") return link as CloudLink;
  } catch { return; }
}

function writeLink(id: string, link: CloudLink) {
  localStorage.setItem(linkPrefix + id, JSON.stringify(link));
}

function report(id: string, state?: "syncing" | CloudProblem) {
  if (state) activity.set(id, state);
  else activity.delete(id);
  listeners.forEach(listener => listener());
}

export function cloudState(id: string): CloudState {
  const link = readLink(id);
  return activity.get(id) ?? (link ? link.pending ? "waiting" : "synced" : "off");
}

function subscribe(listener: () => void) {
  const changedElsewhere = ({ key }: StorageEvent) => { if (key?.startsWith(linkPrefix)) listener(); };
  listeners.add(listener);
  window.addEventListener("storage", changedElsewhere);
  return () => { listeners.delete(listener); window.removeEventListener("storage", changedElsewhere); };
}

export function useCloudState(id: string) {
  return useSyncExternalStore(subscribe, () => cloudState(id), () => "off" as const);
}

async function signedInAccount(id: string) {
  const link = readLink(id);
  const account = await loadAccount();
  if (account === "signedOut") throw "unauthorized";
  if (account === "unavailable") throw account;
  if (link && link.account !== account.id) throw "account";
  return account.id;
}

function known(problem: unknown) {
  return problems.find(name => name === problem) ?? "unavailable";
}

// One request at a time per lesson, so a delete or download never overlaps an upload.
async function exclusive<T>(id: string, action: () => Promise<T>) {
  while (running.has(id)) await running.get(id)!.catch(() => {});
  const run = action().finally(() => { running.delete(id); });
  running.set(id, run);
  return run;
}

export function syncLesson(id: string, replaces?: string) {
  return exclusive(id, () => sync(id, replaces));
}

async function sync(id: string, replaces?: string): Promise<string | undefined> {
  let problem: CloudProblem | undefined;
  report(id, "syncing");
  try {
    const link = readLink(id);
    const account = await signedInAccount(id);
    const lesson = await readSavedLesson(id);
    const { bytes } = await packStudyDocument(lesson, "vi");
    lastUploadBytes = bytes!.byteLength;
    const sha256 = await lessonHash(bytes!);
    const copy = await findCloudCopy(id);
    if (!copy && link) throw "removed";
    let etag = copy?.etag;
    if (!etag || copy?.sha256 !== sha256) {
      if (copy && copy.etag !== (replaces ?? link?.etag) && copy.sha256 !== link?.sent) {
        problem = "conflict";
        return copy.etag;
      }
      const before = readLink(id);
      // The reply can get lost after the server stored the lesson. The hash tells that copy from another device's.
      if (before) writeLink(id, { ...before, etag: etag ?? before.etag, sent: sha256 });
      etag = await uploadLesson(id, bytes!, sha256, lessonText(lesson.title, "vi"), etag);
    }
    const current = readLink(id);
    if (link && !current) return;
    writeLink(id, { account, etag, pending: current?.pending === link?.pending ? undefined : current?.pending });
  } catch (cause) {
    console.error("Could not sync the lesson", id, cause);
    problem = known(cause);
    throw problem;
  } finally {
    report(id, readLink(id) ? problem : undefined);
  }
}

async function flush() {
  if (flushing) return;
  flushing = true;
  let retry = false;
  const batch = [...waiting];
  waiting.clear();
  for (const id of batch) {
    if (activity.get(id) === "syncing") { waiting.add(id); continue; }
    if (!readLink(id)) continue;
    try { await syncLesson(id); }
    catch (problem) {
      if (problem !== "unavailable") continue;
      waiting.add(id);
      retry = true;
    }
  }
  flushing = false;
  if (waiting.size) schedule(retry ? retryTime : settleDelay());
}

function schedule(delay: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), delay);
}

function settleDelay() {
  return settleTime + lastUploadBytes / 1000;
}

export function lessonSaved(id: string) {
  const link = readLink(id);
  const state = activity.get(id);
  if (link) {
    try { writeLink(id, { ...link, pending: newLessonId() }); }
    catch (error) { console.error("Could not mark the lesson for sync", id, error); }
  } else if (state !== "syncing") return;
  if (state === "conflict" || state === "removed") return;
  waiting.add(id);
  report(id, state === "syncing" ? state : undefined);
  schedule(settleDelay());
}

export function resumeCloudSync(ids: readonly string[]) {
  for (const id of ids) {
    if (activity.get(id) === "syncing" || !readLink(id)?.pending) continue;
    waiting.add(id);
    report(id);
  }
  if (waiting.size) schedule(0);
}

export function unlinkLesson(id: string) {
  waiting.delete(id);
  if (!readLink(id)) return;
  localStorage.removeItem(linkPrefix + id);
  report(id, activity.get(id) === "syncing" ? "syncing" : undefined);
}

export async function listCloudLessons(localIds: readonly string[]): Promise<{ lessons: CloudLesson[]; trash: CloudLesson[] }> {
  const account = await loadAccount();
  if (typeof account === "string") return { lessons: [], trash: [] };
  const [lessons, trash] = await Promise.all([readCloudLessons(), readCloudLessons(true)]);
  const etags = new Map(lessons.map(lesson => [lesson.id, lesson.etag]));
  for (const id of localIds) {
    const link = readLink(id);
    if (link?.account === account.id && (link.etag !== etags.get(id) || activity.get(id) === "removed")) waiting.add(id);
  }
  if (waiting.size) schedule(0);
  return { lessons, trash };
}

async function changeTrash(id: string, change: () => Promise<void>) {
  try { await exclusive(id, change); }
  catch (cause) {
    console.error("Could not change the cloud trash", id, cause);
    throw known(cause);
  }
}

export const restoreLesson = (id: string) => changeTrash(id, () => restoreCloudLesson(id));
export const purgeLesson = (id: string, etag: string) => changeTrash(id, () => purgeCloudLesson(id, etag));

export function downloadLesson(id: string, replaces = false): Promise<Lesson> {
  return exclusive(id, async () => {
    report(id, "syncing");
    try {
      const account = await signedInAccount(id);
      const copy = await findCloudCopy(id);
      if (!copy) throw "unavailable";
      const bytes = await fetchCloudLesson(id, copy.etag);
      if (await lessonHash(bytes) !== copy.sha256) throw "unavailable";
      const file = await unpackStudyDocument(id + studyFileExtension, bytes);
      const lesson = readLesson(file.lesson, true);
      if (lesson.id !== id) throw "unavailable";
      const saved = await saveImportedLesson(lesson, file.images, replaces ? await readSavedLesson(id) : undefined);
      waiting.delete(id);
      writeLink(id, { account, etag: copy.etag });
      report(id);
      return saved;
    } catch (cause) {
      console.error("Could not download the lesson", id, cause);
      report(id, readLink(id) && "conflict");
      throw known(cause);
    }
  });
}

export function removeCloudLesson(id: string, listed?: string): Promise<void> {
  return exclusive(id, async () => {
    try {
      const link = readLink(id);
      await signedInAccount(id);
      const copy = await findCloudCopy(id);
      if (copy) {
        // Another device may have changed the lesson since the user last saw it.
        if (![link?.etag, listed].includes(copy.etag) && copy.sha256 !== link?.sent) throw "conflict";
        await deleteCloudLesson(id, copy.etag);
      }
      unlinkLesson(id);
    } catch (cause) {
      console.error("Could not delete the cloud lesson", id, cause);
      throw known(cause);
    }
  });
}
