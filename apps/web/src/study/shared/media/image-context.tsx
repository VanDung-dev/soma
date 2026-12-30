import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Lesson } from "../contract";
import { useLanguage } from "../../../shared/i18n";
import { checkImageCollection, loadLessonImage, loadLessonImages, readLessonImage } from "../storage/images";
import type { LessonImages } from "../storage/images";
import { lessonImagePaths } from "../rich-text";
import type { LessonImageStage } from "../storage/archive";

type ImageContext = { urls: Map<string, string>; paths: Map<string, string>; images: LessonImages; embedded: boolean; add: (blob: Blob, onProgress?: (stage: LessonImageStage) => void) => Promise<string> };
const context = createContext<ImageContext | null>(null);

export function useLessonImages() {
  const value = useContext(context);
  if (!value) throw new Error("Lesson image context is missing");
  return value;
}

export function useLessonImageUrl(id: string, path?: string) {
  const images = useContext(context);
  const urls = images?.urls;
  const embeddedImages = !!images?.embedded;
  const cached = path ? urls?.get(path) : undefined;
  const [stored, setStored] = useState<{ id: string; path: string; url: string }>();
  useEffect(() => {
    setStored(undefined);
    if (!path || cached || embeddedImages) return;
    let active = true;
    let url = "";
    void loadLessonImage(id, path).then(blob => {
      if (active && blob) {
        url = URL.createObjectURL(blob);
        setStored({ id, path, url });
      }
    }, error => { console.error("Lesson image could not be loaded", error); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [id, path, cached, embeddedImages]);
  return cached ?? (stored && stored.id === id && stored.path === path ? stored.url : undefined);
}

export function LessonImageProvider({ lesson, children, fileImages }: {
  lesson: Lesson;
  children: ReactNode;

  fileImages?: LessonImages;
}) {
  const { t } = useLanguage();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const urls = useRef(new Map<string, string>());
  const pathsByUrl = useRef(new Map<string, string>());
  const blobs = useRef<LessonImages>(new Map());
  const add = useRef<ImageContext["add"]>(async () => { throw new Error("Image storage is not ready"); });
  const usedPaths = useEffectEvent(() => lessonImagePaths(lesson));
  useEffect(() => {
    let active = true;
    const current = new Map<string, string>();
    const currentPaths = new Map<string, string>();
    urls.current = current;
    pathsByUrl.current = currentPaths;
    const currentBlobs: LessonImages = new Map();
    blobs.current = currentBlobs;
    function registerImage(path: string, blob: Blob) {
      currentBlobs.set(path, blob);
      const existing = current.get(path);
      if (existing) return existing;
      const url = URL.createObjectURL(blob);
      current.set(path, url);
      currentPaths.set(url, path);
      return url;
    }

    setReady(false); setFailed(false);
    void (async () => {
      const paths = lessonImagePaths(lesson);
      const images = fileImages ?? (paths.size ? await loadLessonImages(lesson.id, paths) : new Map<string, Blob>());
      if (!active) return;
      for (const [path, blob] of images) registerImage(path, blob);
      add.current = async (blob, onProgress) => {
        onProgress?.("preparing");
        const image = await readLessonImage(blob, onProgress);
        if (!active) throw new Error("Lesson editor closed");
        onProgress?.("saving");
        // Images removed from the lesson stay in memory for undo but do not count towards its limits.
        const used = usedPaths();
        checkImageCollection(new Map([...currentBlobs].filter(([path]) => used.has(path))).set(image.path, image.blob));
        return registerImage(image.path, image.blob);
      };
      setReady(true);
    })().catch(error => { if (active) { console.error("Lesson images failed", error); setFailed(true); } });
    return () => { active = false; currentPaths.forEach((_, url) => URL.revokeObjectURL(url)); };
  }, [lesson.id, attempt, fileImages]);
  if (!ready && !failed) return <p role="status">{t("lessons.loading")}</p>;
  return <>
    {failed && <div role="alert"><p>{t("lessons.imageLoadError")}</p><button className="lesson-button" onClick={() => setAttempt(value => value + 1)}>{t("lessons.retry")}</button></div>}
    <context.Provider value={{ urls: urls.current, paths: pathsByUrl.current, images: blobs.current, embedded: !!fileImages, add: (blob, onProgress) => add.current(blob, onProgress) }}>{children}</context.Provider>
  </>;
}
