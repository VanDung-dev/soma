import { useEffect } from "react";
import type { RefObject } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";

export type LessonExitGuard = {
  needsAttention: () => boolean;
  confirmExit: () => Promise<boolean>;
};

export function useLessonHostExit(guard: RefObject<LessonExitGuard | null>, editing: boolean, desktop: boolean) {
  useEffect(() => {
    if (desktop || !editing) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!guard.current?.needsAttention()) return;
      event.preventDefault();
      event.returnValue = " ";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [desktop, editing, guard]);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let closing = false;
    async function close(quit: boolean) {
      if (!active || closing) return;
      closing = true;
      try {
        if (guard.current && !await guard.current.confirmExit()) return;
        if (active) await invoke("finish_app_exit", { quit });
      } catch (error) {
        console.error("Could not close Soma", error);
      } finally {
        closing = false;
      }
    }
    const onRequest = new Channel<boolean>(quit => { void close(quit); });
    void invoke("listen_for_app_exit", { onRequest }).catch(error => console.error("Could not register Soma exit handler", error));
    return () => { active = false; };
  }, [desktop, guard]);
}

export type StudyEditorExitHandle = {
  hasUnstagedChanges: () => boolean;
  isUploading: () => boolean;
  save: () => Promise<boolean>;
};
