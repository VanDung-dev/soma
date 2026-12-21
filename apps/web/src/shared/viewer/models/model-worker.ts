import init, { prepare_model, prepare_packages } from "../../../wasm/wasm";

self.onmessage = async ({ data }) => {
  try {
    await init();
    let decoded: Blob | undefined;
    const save = data.cacheDecoded ? (bytes: Uint8Array<ArrayBuffer>) => {
      try { decoded = new Blob([bytes]); }
      catch {}
    } : undefined;
    const prepared = data.packages
      ? prepare_packages(data.packages, JSON.stringify(data.ids), data.overview)
      : prepare_model(data.bytes, data.ids, data.selected, data.overview, save);
    self.postMessage({ prepared, decoded }, { transfer: [prepared[0].buffer, prepared[1].buffer] });
  } catch (cause) {
    self.postMessage({ error: cause instanceof Error ? cause.message : String(cause) });
  }
};
