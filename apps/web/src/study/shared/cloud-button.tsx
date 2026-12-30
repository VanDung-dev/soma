import { useLanguage } from "../../shared/i18n";
import { LineIcon } from "../../shared/ui/icons";
import { useCloudState } from "./storage/cloud";

const icons = { off: "cloud", waiting: "cloud-upload", syncing: "cloud-upload", synced: "cloud-check" } as const;

export function LessonCloudButton({ id, onClick }: { id: string; onClick: () => void }) {
  const { t } = useLanguage();
  const state = useCloudState(id);
  const label = t(`study.cloud.${state}`);
  return <button type="button" className="controls-info lesson-cloud" data-state={state} aria-label={label} title={label}
    aria-busy={state === "syncing"} onClick={onClick}>
    <LineIcon name={icons[state as keyof typeof icons] ?? "cloud-alert"} size={18} />
  </button>;
}
