import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { CameraDevicesContext } from "../shared/camera-devices";
import { useLanguage } from "../shared/preferences/i18n";
import { useTheme } from "../shared/preferences/theme";
import { SettingsOptions, SettingsRow } from "../shared/ui/controls";
import { ControlsGuide } from "./guide";
import { ShortcutControls } from "./shortcut-controls";
import { GraphicsControls } from "./graphics-controls";
import { UpdateControls, type useDesktopUpdates } from "./updates";
import { type useFontSize } from "../shared/preferences/font-size";
import { retrySettingsWrites, settingsSaveStatus, subscribeSettingsSave } from "../shared/preferences/storage";
import { useGraphicsSettings } from "../shared/viewer/use-graphics-settings";
import "./style.css";

const sections = {
  interface: "settings.interface",
  graphics: "settings.graphics",
  shortcuts: "settings.shortcuts",
  camera: "settings.camera",
  guide: "settings.guide",
  updates: "settings.updates",
  licenses: "settings.licenses",
} as const;

export type SettingsSection = keyof typeof sections;
const sectionNames = Object.keys(sections) as SettingsSection[];

export function settingsSectionAt(hash: string): SettingsSection {
  if (hash === "#updates" && !isTauri()) return "interface";
  return sectionNames.find(section => hash === `#${section}`) ?? "interface";
}

export function settingsHref(section: SettingsSection) {
  return section === "interface" ? "/settings" : `/settings#${section}`;
}

function LicenseRow({ label, path }: { label: string; path: string }) {
  const { t } = useLanguage();
  return <SettingsRow label={label}>
    <a className="settings-option settings-document-link" href={path} target="_blank" rel="noreferrer">{t("settings.licenses.view")}</a>
  </SettingsRow>;
}

function SettingsNumber({ id, value, min, max, unit, integer, description, onChange }: {
  id: string; value: string; min: number; max: number; unit: string; integer?: boolean; description?: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const update = (input: string) => {
    setDraft(input);
    const normalized = input.replace(",", ".");
    const number = Number(normalized);
    if (normalized && Number.isFinite(number) && number >= min && number <= max && (!integer || Number.isInteger(number))) {
      onChange(normalized);
    }
  };
  const resetInvalid = () => {
    const number = Number(draft.replace(",", "."));
    if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) setDraft(value);
  };
  return <div className="settings-number-control">
    <input id={id} className="settings-number" type="text" inputMode={integer ? "numeric" : "decimal"} value={draft} aria-describedby={description}
      onChange={event => update(event.currentTarget.value)} onBlur={resetInvalid} />
    <span aria-hidden="true">{unit}</span>
  </div>;
}

export function SettingsPage({ section = "interface", fontSize, updates }: {
  section?: SettingsSection; fontSize: ReturnType<typeof useFontSize>; updates: ReturnType<typeof useDesktopUpdates>;
}) {
  const { language, setLanguage, t } = useLanguage();
  const { theme, setTheme } = useTheme();
  const [graphics, setGraphics] = useGraphicsSettings();
  const cameras = useContext(CameraDevicesContext);
  const saveStatus = useSyncExternalStore(subscribeSettingsSave, settingsSaveStatus, () => "idle");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [section]);
  const hasCameraAccess = cameras && !cameras.error && cameras.devices.length > 0 && cameras.devices.every(device => !!device.label);

  return <main className="settings-page" aria-labelledby="settings-title">
      <div className="settings-layout">
        <header className="settings-page-header">
          <h1 id="settings-title">{t("app.settings")}</h1>
        </header>
        <nav className="settings-navigation" aria-labelledby="settings-title">
          {sectionNames.filter(name => name !== "updates" || isTauri()).map(name => <a key={name} href={settingsHref(name)} aria-current={section === name ? "page" : undefined}>
            {t(sections[name])}
          </a>)}
        </nav>
        <section key={section} className={`settings-section settings-content${section === "guide" ? " controls-guide" : section === "shortcuts" ? " controls-shortcuts" : ""}`} aria-labelledby="settings-section-title">
          <h2 ref={heading} id="settings-section-title" tabIndex={-1}>{t(sections[section])}</h2>
          {saveStatus !== "idle" && <SettingsRow label={<span role="status">{t(saveStatus === "failed" ? "settings.save.error" : "settings.save.retrying")}</span>}>
            <button type="button" className="settings-option" disabled={saveStatus === "retrying"} onClick={retrySettingsWrites}>
              {t("settings.save.retry")}
            </button>
          </SettingsRow>}
          {section === "shortcuts" ? <ShortcutControls /> : <div className="settings-scroll">
          {section === "interface" && <>
            <SettingsOptions id="settings-language" labelId="settings-language" label={t("language.selector.label")} value={language} buttons
              options={[["vi", "Tiếng Việt", "vi"], ["en", "English", "en"]]} onChange={setLanguage} />
            <SettingsOptions id="settings-theme" labelId="settings-theme" label={t("settings.theme")} value={theme} buttons buttonClassName="theme-toggle"
              options={(["auto", "light", "dark"] as const).map(option => [option, t(`appearance.mode.${option}`)])} onChange={setTheme} />
            <SettingsRow label={t("settings.fontSize")} htmlFor="settings-font-size" className="graphics-options-row settings-font-size-row">
              <span className="settings-number-range" id="settings-font-size-range">{t("settings.fontSize.range")}</span>
              <SettingsNumber id="settings-font-size" value={fontSize.fontSize} min={6} max={18} unit="pt" integer description="settings-font-size-range"
                onChange={fontSize.setFontSize} />
            </SettingsRow>
            {fontSize.failed && <p className="shortcut-status" role="status">{t("settings.fontSize.error")}</p>}
          </>}
          {section === "graphics" && <GraphicsControls id="settings-graphics" graphics={graphics} onChange={setGraphics} buttons />}
          {section === "camera" && cameras && <SettingsRow label={t("handCamera.device.label")} htmlFor="settings-camera-device">
              <select id="settings-camera-device" className="settings-select" value={cameras.deviceId}
                  hidden={!hasCameraAccess} disabled={!hasCameraAccess}
                  onChange={event => cameras.setDeviceId(event.currentTarget.value)}>
                  <option value="">{t("handCamera.device.default")}</option>
                  {cameras.devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>
                    {device.label || t("handCamera.device.unnamed", { number: index + 1 })}
                  </option>)}
              </select>
              {!hasCameraAccess && <button type="button" className="settings-option" data-camera-access disabled={cameras.requesting} onClick={cameras.requestAccess}>
                  {t(cameras.requesting ? "handCamera.device.requesting" : cameras.error ? "handCamera.device.retry" : "handCamera.device.allow")}
              </button>}
          </SettingsRow>}
          {section === "guide" && <div className="settings-guide-content">
            <h3>{t("controls.guide.title")}</h3>
            <ControlsGuide />
          </div>}
          {section === "updates" && <UpdateControls updates={updates} />}
          {section === "licenses" && <div className="settings-guide-content">
            <p>{t("settings.licenses.description")}</p>
            <h3>{t("settings.licenses.group.soma")}</h3>
            <LicenseRow label={t("settings.licenses.doc.license")} path="/licenses/LICENSE.txt" />
            <LicenseRow label={t("settings.licenses.doc.notice")} path="/licenses/NOTICE.txt" />
            <h3>{t("settings.licenses.group.assets")}</h3>
            <LicenseRow label={t("settings.licenses.doc.anatomy")} path="/models/z-anatomy/ATTRIBUTION.md" />
            <LicenseRow label={t("settings.licenses.doc.home")} path="/home/ATTRIBUTION.md" />
            <LicenseRow label={t("settings.licenses.doc.icons")} path="/icons/ATTRIBUTION.md" />
            <LicenseRow label={t("settings.licenses.doc.handInput")} path="/hand-input/ATTRIBUTION.md" />
            <h3>{t("settings.licenses.group.dependencies")}</h3>
            <LicenseRow label="Brotli" path="/licenses/brotli.txt" />
            <LicenseRow label={t("settings.licenses.doc.lessonContent")} path="/licenses/lesson-content.txt" />
            <LicenseRow label="Squoosh / libwebp" path="/licenses/squoosh.txt" />
            <LicenseRow label="Jodit" path="/licenses/jodit.txt" />
            <LicenseRow label="DOMPurify" path="/licenses/dompurify.txt" />
          </div>}
          </div>}
        </section>
      </div>
  </main>;
}
