import { useLanguage } from "../preferences/i18n";
import { ViewerRangeControl } from "./range-control";

const explodeDetents = [30, 60, 100] as const;

export function ExplodeControls({ value, disabled, locked, onChange }: {
  value: number;
  disabled: boolean;
  locked: boolean;
  onChange: (value: number) => void;
}) {
  const { t } = useLanguage();
  return <ViewerRangeControl label={t("explode.level")} legend={t("explode.legend")} value={value}
    disabled={disabled} description={locked ? t("explode.locked") : undefined} detents={explodeDetents} onChange={onChange} />;
}
