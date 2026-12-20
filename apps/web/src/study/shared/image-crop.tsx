import type { StudyWorkspaceVariant } from "./workspace";
import { useState } from "react";
import type { Lesson, LessonImageCrop } from "./contract";

export const lessonMediaFields = {
  cover: { cropField: "coverCrop", frameAspect: 21 / 9 },
  schoolLogo: { cropField: "schoolLogoCrop", frameAspect: 1 },
} as const;

export type LessonImageField = keyof typeof lessonMediaFields;
export type LessonMediaPatch = Partial<Pick<Lesson, LessonImageField | typeof lessonMediaFields[LessonImageField]["cropField"]>>;

export const defaultImageCrop: LessonImageCrop = { zoom: 1, x: 0, y: 0 };

function imageDimensions(imageAspect: number | undefined, frameAspect: number) {
  const aspect = imageAspect ?? frameAspect;
  return {
    width: Math.max(100, aspect / frameAspect * 100),
    height: Math.max(100, frameAspect / aspect * 100),
  };
}

export function clampImageCrop(crop: LessonImageCrop, imageAspect: number | undefined, frameAspect: number): LessonImageCrop {
  const { width, height } = imageDimensions(imageAspect, frameAspect);
  const x = (width * crop.zoom - 100) / 2;
  const y = (height * crop.zoom - 100) / 2;
  return { zoom: crop.zoom, x: Math.min(x, Math.max(-x, crop.x)), y: Math.min(y, Math.max(-y, crop.y)) };
}

export function LessonCroppedImage({ variant = "lesson", src, alt, crop, frameAspect, onAspectChange }: {
  variant?: StudyWorkspaceVariant;
  src: string;
  alt: string;
  crop?: LessonImageCrop;
  frameAspect: number;
  onAspectChange?: (aspect: number) => void;
}) {
  const [image, setImage] = useState<{ src: string; aspect: number }>();
  const { width, height } = imageDimensions(image?.src === src ? image.aspect : undefined, frameAspect);
  const x = crop?.x ?? 0;
  const y = crop?.y ?? 0;
  const zoom = crop?.zoom ?? 1;
  return <div className={`${variant}-cover-viewport`} style={{ transform: `translate(${x}%, ${y}%) scale(${zoom})` }}>
    <img className={`${variant}-cover-img`} src={src} alt={alt} decoding="async" style={{ width: `${width}%`, height: `${height}%` }}
      onLoad={event => {
        const { naturalWidth, naturalHeight } = event.currentTarget;
        if (!naturalWidth || !naturalHeight) return;
        const aspect = naturalWidth / naturalHeight;
        setImage({ src, aspect });
        onAspectChange?.(aspect);
      }} />
  </div>;
}
