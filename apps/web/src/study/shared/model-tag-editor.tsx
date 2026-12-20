import type { Language } from "../../shared/preferences/i18n";
import { translateMessage } from "../../shared/preferences/i18n";
import { emptyLessonText } from "./contract";
import type { ModelTag } from "./contract";

export function ModelTagEditor({ tags, structureId, language, buttonClassName, onChange }: {
  tags: readonly ModelTag[];
  structureId: string;
  language: Language;
  buttonClassName: string;
  onChange: (tags: ModelTag[]) => void;
}) {
  const tag = tags.find(note => note.structureId === structureId);

  function toggleTag() {
    onChange(tag
      ? tags.filter(note => note.structureId !== structureId)
      : [...tags, { structureId, text: emptyLessonText }]);
  }

  return <div className="model-tag-editor">
    <button type="button" className={buttonClassName} onClick={toggleTag}>
      {translateMessage(tag ? "study.removeModelTag" : "study.addModelTag", language)}
    </button>
    {tag && <label>{translateMessage("study.modelTagNote", language)}
      <textarea lang={language} value={tag.text[language]} onChange={event => {
        const text = { ...tag.text, [language]: event.target.value };
        onChange(tags.map(note => note === tag ? { ...tag, text } : note));
      }} />
    </label>}
  </div>;
}
