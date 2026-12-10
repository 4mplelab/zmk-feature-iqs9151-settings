// jest-dom adds custom jest matchers for asserting on DOM nodes.
import "@testing-library/jest-dom";

// jsdom's global scope does not provide TextEncoder/TextDecoder (they come
// from Node's `util` module outside of jsdom). protobufjs/@bufbuild's wire
// encoding needs them to encode/decode proto messages -- polyfill from
// Node's `util` so `Request.encode()`/`Response.decode()` work under the
// jsdom test environment.
import { TextEncoder, TextDecoder } from "node:util";

if (typeof globalThis.TextEncoder === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.TextEncoder = TextEncoder as any;
}
if (typeof globalThis.TextDecoder === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.TextDecoder = TextDecoder as any;
}

// Browser-native streams are also used by the offline, in-memory demo RPC endpoint.
import {
  ReadableStream,
  WritableStream,
  TransformStream,
} from "node:stream/web";
Object.assign(globalThis, { ReadableStream, WritableStream, TransformStream });

// Radix UI (src/ui.tsx) uses browser APIs jsdom lacks: pointer capture,
// scrolling an item into view and ResizeObserver.
Object.assign(Element.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => {},
  releasePointerCapture: () => {},
  scrollIntoView: () => {},
});
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
