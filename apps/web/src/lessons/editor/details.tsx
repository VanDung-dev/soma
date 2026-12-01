import type { Language } from "../../i18n";
import type { Lesson } from "../shared/contract";
import { LessonDetailsContent } from "../shared/details";
import { LessonImageEditor } from "./cover-editor";
import type { LessonImageField, LessonImageUpload } from "./cover-editor";

export function LessonDetails({ lesson, language, onChange, imageUpload, imageActionsDisabled, onChooseImage }: {
  lesson: Lesson;
  language: Language;
  onChange: (patch: Partial<Lesson>) => void;
  imageUpload?: LessonImageUpload;
  imageActionsDisabled: boolean;
  onChooseImage: (field: LessonImageField, file: File) => void;
}) {
  return <LessonDetailsContent mode="edit" lesson={lesson} language={language} onChange={onChange}
    media={<>
      <LessonImageEditor field="cover" lesson={lesson} upload={imageUpload} disabled={imageActionsDisabled} onFile={onChooseImage} onChange={onChange} />
      <LessonImageEditor field="schoolLogo" lesson={lesson} upload={imageUpload} disabled={imageActionsDisabled} onFile={onChooseImage} onChange={onChange} />
    </>} />;
}
