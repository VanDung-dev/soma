import { useEffectEvent, useState } from "react";
import type { LessonImageStage } from "../storage/archive";
import { useLessonImages } from "./image-context";
import { defaultImageCrop, lessonMediaFields } from "./image-crop";
import type { LessonImageField, LessonMediaPatch } from "./image-crop";

export type LessonImageUpload = { field: LessonImageField; stage?: LessonImageStage; error?: string };

export function useLessonCoverUpload(saving: boolean, updateDraft: (patch: LessonMediaPatch) => void) {
  const images = useLessonImages();
  const [imageUpload, setImageUpload] = useState<LessonImageUpload>();
  const imageUploading = !!imageUpload?.stage;

  const stageLessonImage = useEffectEvent((field: LessonImageField, path: string) => {
    const { cropField } = lessonMediaFields[field];
    updateDraft({ [field]: path, [cropField]: { ...defaultImageCrop } });
  });

  async function uploadLessonImage(field: LessonImageField, file: File) {
    if (saving || imageUploading) return;
    setImageUpload({ field, stage: "preparing" });
    try {
      const url = await images.add(file, stage => setImageUpload({ field, stage }));
      const path = images.paths.get(url);
      if (!path) throw new Error("Lesson image was not stored");
      stageLessonImage(field, path);
      setImageUpload(undefined);
    } catch (cause) {
      console.error("Lesson image upload failed", cause);
      setImageUpload({ field, error: String(cause) });
    }
  }

  return { imageUpload, imageUploading, uploadLessonImage };
}
