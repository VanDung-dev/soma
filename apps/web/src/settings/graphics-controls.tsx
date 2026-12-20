import { useRef } from "react";
import { useLanguage } from "../shared/preferences/i18n";
import type { GraphicsSettings } from "../shared/viewer/graphics";
import { SettingsOptions, SettingsSwitch } from "../shared/ui/controls";

export function GraphicsControls({ id, graphics, onChange, buttons = false }: {
  id: string; graphics: GraphicsSettings; onChange: (settings: GraphicsSettings) => void; buttons?: boolean;
}) {
  const { t } = useLanguage();
  const legacyDisplay = useRef(graphics.frameRate === "display");
  return <>
        <SettingsOptions id={`${id}-shadow`} label={t("graphics.shadow.label")} value={graphics.shadowQuality} buttons={buttons}
          options={[["off", t("graphics.quality.off")], ["low", t("graphics.quality.low")], ["high", t("graphics.quality.high")]]}
          onChange={shadowQuality => onChange({ ...graphics, shadowQuality })} />
        <SettingsOptions id={`${id}-lighting`} label={t("graphics.lighting.label")} value={graphics.lightingQuality} buttons={buttons}
          options={[["low", t("graphics.quality.low")], ["high", t("graphics.quality.high")]]}
          onChange={lightingQuality => onChange({ ...graphics, lightingQuality })} />
        <SettingsOptions id={`${id}-model`} label={t("graphics.model.label")} title={t("graphics.model.description")} value={graphics.modelQuality} buttons={buttons}
          options={[["low", t("graphics.quality.low")], ["high", t("graphics.quality.high")]]}
          onChange={modelQuality => onChange({ ...graphics, modelQuality })} />
        <SettingsOptions id={`${id}-fps`} label={t("graphics.frameRate.label")} value={graphics.frameRate} buttons={buttons}
          options={[[30, "30 FPS"], [60, "60 FPS"], [120, "120 FPS"], ...(buttons && legacyDisplay.current ? [["display", t("graphics.frameRate.display")] as const] : [])]}
          onChange={frameRate => onChange({ ...graphics, frameRate })} />
        <SettingsSwitch id={`${id}-show-axes`} label={t("graphics.axes.label")} checked={graphics.showAxes}
          onChange={showAxes => onChange({ ...graphics, showAxes })} />
        <SettingsSwitch id={`${id}-show-fps`} label={t("graphics.fps.label")} checked={graphics.showFps}
          onChange={showFps => onChange({ ...graphics, showFps })} />
        <SettingsSwitch id={`${id}-grid`} label={t("graphics.grid.label")} checked={graphics.grid}
          onChange={grid => onChange({ ...graphics, grid })} />
  </>;
}
