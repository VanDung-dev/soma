import { useEffect, useState } from "react";
import type { Catalog } from "../../../shared/catalog/types";
import { loadModelMetadata } from "../../../shared/viewer/models/model-assets";

export function useStudyModelMetadata(catalog: Catalog, enabled: boolean, failureMessage: string) {
  const [metadata, setMetadata] = useState<{ catalog: Catalog; status: "ready" | "failed" }>();
  const status = metadata?.catalog === catalog ? metadata.status : undefined;

  useEffect(() => {
    if (!enabled || status) return;
    const abort = new AbortController();
    void loadModelMetadata(catalog, abort.signal).then(() => {
      if (!abort.signal.aborted) setMetadata({ catalog, status: "ready" });
    }).catch(error => {
      if (abort.signal.aborted) return;
      abort.abort();
      console.error(failureMessage, error);
      setMetadata({ catalog, status: "failed" });
    });
    return () => abort.abort();
  }, [catalog, enabled, failureMessage, status]);

  function resetFailure() {
    setMetadata(current => current?.status === "failed" ? undefined : current);
  }

  return { status, resetFailure };
}
