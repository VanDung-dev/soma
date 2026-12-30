import type { Viewport } from "../../shared/viewer/contracts";
import { normalizeViewport } from "../../shared/viewer/layout";
import { cssZoom } from "../../shared/ui/css-zoom";
import { desktopPanelQuery } from "../../shared/ui/use-workspace-panels";

const minimumModelWidth = 340;

export function measureViewport(elements: {
  host: HTMLElement; frame: HTMLElement; menu: HTMLElement; catalog: HTMLElement; information: HTMLElement; hud: HTMLElement;
}, informationWidth?: number): Viewport {
  const { host, frame, menu, catalog, information, hud } = elements;
  const area = host.getBoundingClientRect();
  if (area.width <= 1 || area.height <= 1) return [0, 0, 1, 1];
  const zoom = cssZoom(), gap = 12 * zoom;
  const informationBounds = information.getBoundingClientRect();
  if (informationWidth && informationBounds.width) {
    informationBounds.x = informationBounds.right - informationWidth;
    informationBounds.width = informationWidth;
  }
  const panels = [catalog.getBoundingClientRect(), informationBounds] as const;
  const besidePanels = window.matchMedia(desktopPanelQuery).matches
    || area.width - panels[0].width - panels[1].width >= minimumModelWidth * zoom;
  const [catalogArea, informationArea] = besidePanels ? panels : [];
  const left = Math.min(area.width - 1, Math.max(gap, catalogArea?.width ? catalogArea.right - area.left + gap : gap));
  const rightEdge = informationArea?.width ? informationArea.left - area.left - gap : area.width - gap;
  const right = Math.max(left + 1, Math.min(area.width - gap, rightEdge));
  const menuArea = menu.getBoundingClientRect();
  const panelArea = catalogArea?.width ? catalogArea : informationArea?.width ? informationArea : undefined;
  const frameTop = Math.min(area.height - 1, Math.max(0, (panelArea?.top ?? menuArea.bottom + gap) - area.top));
  const frameBottom = Math.max(frameTop + 1, area.height - (menuArea.top - area.top));
  Object.assign(frame.style, { left: `${left / zoom}px`, top: `${frameTop / zoom}px`, width: `${(right - left) / zoom}px`, height: `${(frameBottom - frameTop) / zoom}px` });
  // Reserve the controls inside the frame when fitting anatomy to the camera.
  const top = Math.min(area.height - 1, Math.max(110 * zoom, frameTop));
  const bottom = Math.min(area.height, Math.max(top + 1, hud.getBoundingClientRect().top - area.top - gap));
  return normalizeViewport(area, { left, top, right, bottom });
}
