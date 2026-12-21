import * as bindings from "../wasm/wasm";
import * as content from "../content/content";

let wasm: Promise<typeof import("../wasm/wasm.js")> | undefined;
let data: Promise<typeof import("../content/content.js")> | undefined;

export function getWasm() {
  return wasm ??= bindings.default().then(() => bindings);
}

export function getContent() { return data ??= content.default().then(() => content); }
