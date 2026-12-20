import { useCallback, useEffect, useState } from "react";

export const desktopPanelQuery = "(min-width: 1141px)";

export function useWorkspacePanels<Panel extends string>(initialCompactPanel: Panel | null) {
  const [desktop, setDesktop] = useState(() => globalThis.window?.matchMedia?.(desktopPanelQuery).matches ?? true);
  const [collapsedPanels, setCollapsedPanels] = useState<ReadonlySet<Panel>>(() => new Set());
  const [compactPanel, setCompactPanel] = useState<Panel | null>(initialCompactPanel);

  useEffect(() => {
    const media = window.matchMedia(desktopPanelQuery);
    const update = () => setDesktop(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);

  const togglePanel = useCallback((panel: Panel) => {
    if (desktop) {
      setCollapsedPanels(current => {
        const next = new Set(current);
        if (next.has(panel)) next.delete(panel);
        else next.add(panel);
        return next;
      });
    } else setCompactPanel(current => current === panel ? null : panel);
  }, [desktop]);

  const isOpen = (panel: Panel) => desktop ? !collapsedPanels.has(panel) : compactPanel === panel;
  return { collapsedPanels, compactPanel, setCompactPanel, togglePanel, isOpen };
}
