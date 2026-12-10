import { useEffect } from "react";
import { useStudioLockState } from "@cormoran/zmk-studio-react-hook";
import type { LinkState } from "./useDeviceConnection";

export function ConnectionStatus({
  phase,
  target,
  transport,
  demo,
  connected,
  language,
}: {
  phase: LinkState;
  target: string;
  transport: string | null;
  demo: boolean;
  connected: boolean;
  language: string;
}) {
  const { lockState } = useStudioLockState();
  const state = demo
    ? "demo"
    : connected
      ? lockState === "locked"
        ? "locked"
        : lockState === "unlocked"
          ? "connected"
          : "unknown"
      : phase;
  const ja = language === "ja";
  const labels = ja
    ? {
        demo: "デモ（未接続）",
        connected: "接続中",
        locked: "ロック中：キーボードでStudioのロックを解除してください",
        unknown: "接続中・ロック状態を確認中",
        disconnected: "未接続",
        connecting: "接続中…",
        reconnecting: "再接続中：電源とStudioのロック解除を確認してください",
      }
    : {
        demo: "Demo (offline)",
        connected: "Connected",
        locked: "Locked: unlock Studio on the keyboard",
        unknown: "Connected, checking lock",
        disconnected: "Disconnected",
        connecting: "Connecting…",
        reconnecting:
          "Reconnecting: check power and unlock Studio on the keyboard",
      };
  useEffect(() => {
    const publish = () => {
      if (window.parent !== window)
        window.parent.postMessage(
          { type: "lism:connection-state", state, target, transport },
          window.location.origin
        );
    };
    publish();
    const timer = setInterval(publish, 2000);
    return () => clearInterval(timer);
  }, [state, target, transport]);
  return (
    <div className={`connection-status ${state}`} role="status">
      {demo
        ? labels.demo
        : `${target || (ja ? "設定通信" : "Settings")}：${labels[state]}`}
    </div>
  );
}
