import init, { unpack_model_archive } from "../../../content/content";

self.onmessage = async ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    await init();
    const files: Record<string, Blob> = {};
    unpack_model_archive(new Uint8Array(data), (name: string, bytes: Uint8Array<ArrayBuffer>) => {
      files[name] = new Blob([bytes]);
    });
    self.postMessage({ files });
  } catch (cause) {
    self.postMessage({ error: cause instanceof Error ? cause.message : String(cause) });
  }
};
