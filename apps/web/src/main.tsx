import { createRoot } from "react-dom/client";
import { App } from "./app";
import { getInitialLanguage } from "./shared/i18n";
import { applyTheme } from "./shared/preferences/theme";
import { loadSettings } from "./shared/preferences/storage";
import { initializeShortcuts } from "./shared/keyboard/shortcuts";
import "./style.css";
import "./pages.css";
import "./fixed-ui-scale.css";
import "./fonts.css";

void loadSettings().then(() => {
  initializeShortcuts();
  document.documentElement.lang = getInitialLanguage();
  document.title = "Soma";
  applyTheme();
  createRoot(document.getElementById("root")!).render(<App />);
});
