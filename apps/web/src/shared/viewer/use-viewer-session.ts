import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Catalog } from "../catalog/types";
import { useGraphicsSettings } from "./use-graphics-settings";
import type { OrientationAxesHandle } from "./orientation-axes";
import { ViewerRuntime } from "./runtime";
import { StudySession } from "./session";

type ViewerOptions = ConstructorParameters<typeof ViewerRuntime>[1];
type SessionViewerOptions = Omit<ViewerOptions, "onState" | "onOrientation" | "onFps"> & {
  onState?: ViewerOptions["onState"];
};

export function useViewerSession(catalog: Catalog, sessionKey?: string, readSelection = false) {
  const [graphics] = useGraphicsSettings();
  const currentGraphics = useRef(graphics);
  const [fps, setFps] = useState(0);
  const orientation = useRef<OrientationAxesHandle>(null);
  const runtime = useRef<ViewerRuntime | null>(null);
  const session = useMemo(() => new StudySession(catalog, readSelection), [catalog, sessionKey, readSelection]);
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);

  const connect = useCallback((host: HTMLElement, options: SessionViewerOptions) => {
    const viewer = new ViewerRuntime(host, {
      ...options,
      onState: options.onState ?? session.updateViewer,
      onOrientation: axes => orientation.current?.update(axes),
      onFps: setFps,
    });
    runtime.current = viewer;
    session.connect(viewer);
    viewer.setGraphics(currentGraphics.current);
    return viewer;
  }, [session]);

  const disconnect = useCallback((viewer: ViewerRuntime) => {
    session.disconnect(viewer);
    viewer.dispose();
    if (runtime.current === viewer) runtime.current = null;
  }, [session]);

  useEffect(() => {
    currentGraphics.current = graphics;
    runtime.current?.setGraphics(graphics);
  }, [graphics, session]);

  return { graphics, fps, orientation, runtime, session, state, connect, disconnect };
}
