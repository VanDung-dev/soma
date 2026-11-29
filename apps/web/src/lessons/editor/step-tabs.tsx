import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useLanguage } from "../../i18n";

export function LessonStepTabs({ content, questions, initialTab }: {
  content: ReactNode; questions: ReactNode; initialTab: () => "content" | "questions";
}) {
  const { t } = useLanguage();
  const id = useId();
  const [tab, setTab] = useState(initialTab);
  const tabs = [
    { name: "content", label: t("lessons.mode.content"), panel: content },
    { name: "questions", label: t("lessons.mode.questions"), panel: questions },
  ] as const;

  return <>
    <div className="lesson-step-tabs" role="tablist" aria-label={t("lessons.editSection")}>
      {tabs.map(({ name, label }) => <button type="button" className="lesson-button" key={name} id={`${id}-${name}-tab`}
        role="tab" aria-selected={tab === name} aria-controls={`${id}-${name}-panel`} tabIndex={tab === name ? 0 : -1}
        onClick={() => setTab(name)} onKeyDown={event => {
          const { key, currentTarget } = event;
          if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
          event.preventDefault();
          event.stopPropagation();
          const next = key === "Home" ? "content" : key === "End" ? "questions" : name === "content" ? "questions" : "content";
          setTab(next);
          currentTarget.ownerDocument.getElementById(`${id}-${next}-tab`)?.focus();
        }}>{label}</button>)}
    </div>
    {tabs.map(({ name, panel }) => <div className="lesson-step-tab-panel" key={name} id={`${id}-${name}-panel`}
      role="tabpanel" aria-labelledby={`${id}-${name}-tab`} hidden={tab !== name}>{panel}</div>)}
  </>;
}
