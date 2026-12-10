import { useEffect, useRef, useState } from "react";
import type {
  UseZMKAppReturn,
  NotificationSubscription,
} from "@cormoran/zmk-studio-react-hook";
import {
  type RpcConnection,
  RequestResponse,
} from "@zmkfirmware/zmk-studio-ts-client";

/*
 * Embedded mode: this page runs in an <iframe> of a host app that already holds the Studio
 * connection (4mple Keeb Studio). ZMK Studio allows one connection at a time, so instead of
 * connecting itself, the page sends each request to the host and gets the response back.
 *
 * Messages (postMessage, host <-> this page):
 *   page -> host  {kind: "zmk-bridge:ready"}                            once loaded
 *   host -> page  {kind: "zmk-bridge:hello", deviceName, subsystems}    the device and its custom subsystems
 *   page -> host  {kind: "zmk-bridge:request", id, request}             a Studio request (without requestId)
 *   host -> page  {kind: "zmk-bridge:response", id, response | error}   its response
 *   host -> page  {kind: "zmk-bridge:notification", subsystemIndex, payload}
 *   host -> page  {kind: "zmk-bridge:closed"}                           the host lost the keyboard
 *
 * Saving goes through the host's save bar (this page shows none of its own):
 *   page -> host  {kind: "zmk-bridge:changes", count, busy, blocked}    unsaved changes, whenever they change
 *   host -> page  {kind: "zmk-bridge:save", id}                          save them all
 *   page -> host  {kind: "zmk-bridge:saved", id, error?}                 done (error: why not)
 *   host -> page  {kind: "zmk-bridge:revert"}                            drop them
 *   host -> page  {kind: "zmk-bridge:focus", side}                       show that half (as ?side= does)
 *
 * Start it with ?embed=parent. The host also passes ?lang=ja|en, ?theme=light|dark and ?os=mac|windows|linux.
 */
export const params = new URLSearchParams(window.location.search);
export const EMBEDDED = params.get("embed") === "parent";

type Subsystem = { index: number; identifier: string };
type Hello = { deviceName: string; subsystems: Subsystem[] };

function fromHost(event: MessageEvent): Record<string, unknown> | null {
  if (
    event.source !== window.parent ||
    typeof event.data !== "object" ||
    !event.data
  )
    return null;
  const data = event.data as Record<string, unknown>;
  return typeof data.kind === "string" && data.kind.startsWith("zmk-bridge:")
    ? data
    : null;
}

function createParentApp(hello: Hello, close: () => void): UseZMKAppReturn {
  const subscriptions = new Set<NotificationSubscription>();
  let responses: ReadableStreamDefaultController<RequestResponse>;
  let next = 0;
  const waiting = new Map<number, number>();
  const onMessage = (event: MessageEvent) => {
    const data = fromHost(event);
    if (!data) return;
    if (data.kind === "zmk-bridge:response") {
      const requestId = waiting.get(data.id as number);
      if (requestId === undefined) return;
      waiting.delete(data.id as number);
      const response = data.error
        ? { requestId, meta: { simpleError: 2 } }
        : { ...(data.response as object), requestId };
      responses.enqueue(RequestResponse.create(response));
    } else if (data.kind === "zmk-bridge:notification") {
      const subsystemIndex = data.subsystemIndex as number;
      const payload = data.payload as Uint8Array;
      for (const sub of subscriptions)
        if (sub.type === "custom" && sub.subsystemIndex === subsystemIndex)
          sub.callback({ subsystemIndex, payload });
    }
  };
  window.addEventListener("message", onMessage);
  const connection: RpcConnection = {
    label: hello.deviceName,
    current_request: 0,
    request_response_readable: new ReadableStream({
      start(controller) {
        responses = controller;
      },
    }),
    notification_readable: new ReadableStream(),
    request_writable: new WritableStream({
      write(request) {
        const id = ++next;
        waiting.set(id, request.requestId);
        // The host numbers its own requests; this page's id stays here.
        const body: Record<string, unknown> = { ...request };
        delete body.requestId;
        window.parent.postMessage(
          { kind: "zmk-bridge:request", id, request: body },
          "*"
        );
      },
    }),
  };
  return {
    state: {
      connection,
      deviceInfo: { name: hello.deviceName, serialNumber: new Uint8Array() },
      customSubsystems: {
        subsystems: hello.subsystems.map((s) => ({ ...s, uiUrl: [] })),
      },
      isLoading: false,
      error: null,
    },
    isConnected: true,
    findSubsystem: (identifier) =>
      hello.subsystems.find((s) => s.identifier === identifier) ?? null,
    connect: async () => {
      throw new Error("The host app holds the connection");
    },
    disconnect: () => {
      window.removeEventListener("message", onMessage);
      close();
    },
    onNotification: (subscription) => {
      subscriptions.add(subscription);
      return () => subscriptions.delete(subscription);
    },
  };
}

/** Not connected yet / no host: renders the "disconnected" state. */
const idle: UseZMKAppReturn = {
  state: {
    connection: null,
    deviceInfo: null,
    customSubsystems: null,
    isLoading: true,
    error: null,
  },
  isConnected: false,
  findSubsystem: () => null,
  connect: async () => {
    throw new Error("The host app holds the connection");
  },
  disconnect: () => {},
  onNotification: () => () => {},
} as unknown as UseZMKAppReturn;

/** The host's connection, once it said hello; a new one each time the host (re)connects. */
export function useParentApp(enabled: boolean): UseZMKAppReturn {
  const [app, setApp] = useState<UseZMKAppReturn>(idle);
  useEffect(() => {
    if (!enabled) return;
    let current: UseZMKAppReturn | null = null;
    const onMessage = (event: MessageEvent) => {
      const data = fromHost(event);
      if (!data) return;
      if (data.kind === "zmk-bridge:hello") {
        current?.disconnect();
        current = createParentApp(data as unknown as Hello, () => {});
        setApp(current);
      } else if (data.kind === "zmk-bridge:closed") {
        current?.disconnect();
        current = null;
        setApp(idle);
      }
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ kind: "zmk-bridge:ready" }, "*");
    return () => {
      window.removeEventListener("message", onMessage);
      current?.disconnect();
    };
  }, [enabled]);
  return app;
}

/**
 * Embedded look and focus: marks the page (styles under :root[data-embedded] in App.css drop the standalone
 * chrome and follow the host's sizes), and shows a half first (scrolled to and briefly outlined): the one in
 * ?side=left|right when the page opens, and the one in a later {kind: "zmk-bridge:focus", side} message — the
 * half the user clicked in the host. ?motion=reduce|full carries the host's choice of motion.
 */
export function useEmbeddedFrame(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    document.documentElement.dataset.embedded = "1";
    if (params.get("os")) document.documentElement.dataset.hostOs = "1";
    // The host's motion setting (?motion=reduce|full); without it the OS setting applies.
    const motion = params.get("motion");
    if (motion === "reduce" || motion === "full")
      document.documentElement.dataset.motion = motion;
    // The tabs' height, for what sticks under them (App.css). The tabs appear after connecting, so the
    // page is watched rather than the tabs themselves.
    const measure = new ResizeObserver(() => {
      const header = document.querySelector<HTMLElement>(".app-header");
      if (header)
        document.documentElement.style.setProperty(
          "--app-header-h",
          `${header.offsetHeight}px`
        );
    });
    measure.observe(document.body);
    let stop = focusHalf(params.get("side"));
    const onMessage = (event: MessageEvent) => {
      const data = fromHost(event);
      if (data?.kind !== "zmk-bridge:focus") return;
      stop();
      stop = focusHalf(data.side as string);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      stop();
      measure.disconnect();
    };
  }, [enabled]);
}

/** Waits for the half to be drawn, then shows it. Returns a function that stops waiting. */
function focusHalf(side: string | null): () => void {
  if (side !== "left" && side !== "right") return () => {};
  const role =
    side === (params.get("central") ?? "right") ? "central" : "peripheral";
  const started = Date.now();
  const timer = window.setInterval(() => {
    const half = document.querySelector<HTMLElement>(`[data-half="${role}"]`);
    if (!half && Date.now() - started < 8000) return;
    window.clearInterval(timer);
    if (!half) return;
    // Side by side, both halves are already in view: only outline it. Stacked (narrow), scroll to it.
    const top = half.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6)
      half.scrollIntoView({ block: "start" });
    half.classList.remove("half-focus");
    void half.offsetWidth; // restart the outline when the same half is asked again
    half.classList.add("half-focus");
    window.setTimeout(() => half.classList.remove("half-focus"), 2500);
  }, 200);
  return () => window.clearInterval(timer);
}

/**
 * Embedded: the host's save bar stands for this page's. Tells the host about the unsaved changes as they
 * change, and saves (save resolves to why it could not, or undefined) or reverts when the host asks.
 */
export function useHostSaveBar(
  enabled: boolean,
  changes: { count: number; busy: boolean; blocked: boolean },
  actions: { save: () => Promise<string | undefined>; revert: () => void }
) {
  const { count, busy, blocked } = changes;
  // The actions change every render; keep the latest without re-subscribing.
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    if (!enabled) return;
    window.parent.postMessage(
      { kind: "zmk-bridge:changes", count, busy, blocked },
      "*"
    );
  }, [enabled, count, busy, blocked]);
  useEffect(() => {
    if (!enabled) return;
    const onMessage = (event: MessageEvent) => {
      const data = fromHost(event);
      if (data?.kind === "zmk-bridge:save") {
        void latest.current
          .save()
          .catch((e: unknown) => String(e))
          .then((error) =>
            window.parent.postMessage(
              { kind: "zmk-bridge:saved", id: data.id, error },
              "*"
            )
          );
      } else if (data?.kind === "zmk-bridge:revert") latest.current.revert();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [enabled]);
}

/**
 * Embedded, on 辺の操作: a ref for the pads. When the edge's settings card right under them can still have at
 * least MIN_CARD px of the frame, it gets the rest of the frame's height and scrolls inside, so the page itself
 * does not scroll (only that card does). Otherwise nothing changes and the page scrolls as a whole.
 */
const MIN_CARD = 320;
export function useScrollingEdgeCard() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!el || !document.documentElement.dataset.embedded) return;
    const fit = () => {
      const card = el.parentElement?.querySelector<HTMLElement>(".edge-editor");
      if (!card) return;
      // From the card's top (in the page, not where it is scrolled to) to the frame's bottom, less the
      // padding under the page, so the page has nothing left to scroll.
      const top =
        card.getBoundingClientRect().top + document.documentElement.scrollTop;
      const main = card.closest<HTMLElement>(".app-main");
      const below = main
        ? parseFloat(getComputedStyle(main).paddingBottom)
        : 32;
      const room = Math.floor(window.innerHeight - top - below - 2);
      const on = room >= MIN_CARD;
      // The card's title stays; its body scrolls.
      const body = card.querySelector<HTMLElement>(".edge-editor-body");
      card.style.maxHeight = on ? `${room}px` : "";
      card.style.display = on ? "flex" : "";
      card.style.flexDirection = on ? "column" : "";
      card.style.overflow = on ? "hidden" : "";
      if (body) {
        body.style.minHeight = on ? "0" : "";
        body.style.overflowY = on ? "auto" : "";
      }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    observer.observe(document.body);
    const mutations = new MutationObserver(fit);
    if (el.parentElement)
      mutations.observe(el.parentElement, { childList: true });
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [el]);
  return setEl;
}
