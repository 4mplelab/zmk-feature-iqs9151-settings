import { useCallback, useEffect, useState } from "react";
import "./App.css";
import { useDeviceConnection } from "./useDeviceConnection";
import { createDemoApp } from "./demoDevice";
import {
  EMBEDDED,
  params,
  useEmbeddedFrame,
  useParentApp,
} from "./parentBridge";
import { ConnectionStatus } from "./ConnectionStatus";
import {
  ZMKConnection,
  isWebSerialSupported,
  isWebBluetoothSupported,
} from "@cormoran/zmk-studio-react-hook";
import { EdgesSection } from "./EdgesSection";
import { GestureSettingsSection, Segmented } from "./GestureSettingsSection";
import { I18nContext, MESSAGES, useMessages } from "./i18n";
import { SaveBarProvider } from "./saveBar";
import { TouchSection } from "./TouchSection";
import { ResetDefaults, DefaultsUnavailable } from "./DefaultsControl";
import {
  NEXT_THEME,
  usePreferences,
  type HostOs,
  type CentralPosition,
  type Language,
  type Theme,
} from "./preferences";
import { Tip } from "./ui";

export const SUBSYSTEM_IDENTIFIER = "simplelab__iqs9151_settings";

// Template placeholder: `scripts/init_module.py` rewrites this literal to
// `{owner}/{repo}`. Never write the full
// `...-with-custom-studio-rpc` repo name in a URL built from this constant --
// the replacement targets this exact string first, which would otherwise
// leave the owner unreplaced.
export const GITHUB_REPO = "4mplelab/zmk-feature-iqs9151-settings";

// Unlike GITHUB_REPO above, this always credits the original template
// project, regardless of which repo this module was forked into. The
// trailing comment is scripts/init_module.py's IGNORE_MARKER: it keeps this
// line from being rewritten (like GITHUB_REPO is) or flagged as a leftover
// placeholder once initialized.
export const TEMPLATE_CREDIT_REPO = "cormoran/zmk-module-template"; // zmk-module-template:keep

const DARK_QUERY = "(prefers-color-scheme: dark)";

function useAppliedTheme(theme: Theme) {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.(DARK_QUERY);
    const apply = () => {
      const dark = theme === "dark" || (theme === "auto" && !!media?.matches);
      root.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    if (theme !== "auto" || !media) return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
}

function App() {
  const { preferences: saved, update } = usePreferences();
  // Embedded in a host app (?embed=parent): the host's language and theme win over this browser's choice.
  const preferences = EMBEDDED
    ? {
        ...saved,
        language: (params.get("lang") === "en"
          ? "en"
          : params.get("lang") === "ja"
            ? "ja"
            : saved.language) as Language,
        theme: (["light", "dark"].includes(params.get("theme") ?? "")
          ? params.get("theme")
          : saved.theme) as Theme,
        // The host knows which half is the central (?central=left|right); its control is hidden.
        centralPosition: (params.get("central") === "left"
          ? "left"
          : params.get("central") === "right"
            ? "right"
            : saved.centralPosition) as CentralPosition,
        // The host's OS setting (?os=mac|windows|linux), the same for all its pages; this page's control is hidden.
        os: (["mac", "windows", "linux"].includes(params.get("os") ?? "")
          ? params.get("os")
          : saved.os) as HostOs,
      }
    : saved;
  useEmbeddedFrame(EMBEDDED);
  const device = useDeviceConnection();
  const parent = useParentApp(EMBEDDED);
  // ?demo=1 starts in the demo (the host shows its demo keyboard): sample values that can be changed and
  // saved, kept only in this page.
  const [demo, setDemo] = useState(params.get("demo") === "1");
  const exitDemo = useCallback(() => setDemo(false), []);
  const [demoApp] = useState(() => createDemoApp(exitDemo));
  const enterDemo = () => {
    device.disconnect();
    setDemo(true);
  };
  const [page, setPage] = useState<Page>("gestures");
  const [resetting, setResetting] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const reloadEditors = useCallback(() => setEditorVersion((v) => v + 1), []);
  // Pages stay mounted once opened, so their unsaved edits survive
  // switching: the keyboard already runs the edits, and reloading would show
  // them as saved. One save bar saves the edits of every page.
  const [opened, setOpened] = useState<Set<Page>>(new Set(["gestures"]));
  const openPage = (next: Page) => {
    setPage(next);
    setOpened((prev) => new Set(prev).add(next));
  };
  const baseMessages = MESSAGES[preferences.language];
  // In a host app the halves can be named by the host (?central-label=右手&peripheral-label=左手).
  const halfNames = EMBEDDED
    ? {
        ...(params.get("central-label") && {
          central: params.get("central-label")!,
        }),
        ...(params.get("peripheral-label") && {
          peripheral: () => params.get("peripheral-label")!,
        }),
      }
    : {};
  const t = demo
    ? {
        ...baseMessages,
        ...halfNames,
        connected: preferences.language === "ja" ? "サンプル" : "Sample",
        saved: preferences.language === "ja" ? "サンプル値" : "Sample values",
        // Embedded, the notice above already says it; keep the page's own lead.
        ...(!EMBEDDED && {
          gesturesLead:
            preferences.language === "ja"
              ? "未接続でも設定を試せます。値はサンプルで、保存してもキーボードには書き込みません。"
              : "Try the settings offline. Sample values; saving writes nothing to a keyboard.",
        }),
      }
    : { ...baseMessages, ...halfNames };

  useAppliedTheme(preferences.theme);
  useEffect(() => {
    document.documentElement.lang = preferences.language;
    document.title = t.title;
  }, [preferences.language, t.title]);

  const header = (
    deviceName?: string,
    onDisconnect?: () => void,
    unsaved?: Map<string, number>
  ) => (
    <AppHeader
      page={deviceName ? page : undefined}
      unsaved={unsaved}
      onPageChange={openPage}
      language={preferences.language}
      theme={preferences.theme}
      onLanguageChange={(language) => update({ language })}
      onThemeChange={(theme) => update({ theme })}
      deviceName={deviceName}
      onDisconnect={onDisconnect}
      embedded={EMBEDDED}
    />
  );

  return (
    <I18nContext.Provider value={t}>
      <div className="app">
        <ZMKConnection
          key={demo ? "demo" : "device"}
          zmkApp={demo ? demoApp : EMBEDDED ? parent : device.app}
          renderDisconnected={({ isLoading, error }) =>
            EMBEDDED ? (
              <main className="app-main">
                <p className="message">
                  {preferences.language === "ja"
                    ? "キーボードの接続を待っています…"
                    : "Waiting for the keyboard…"}
                </p>
              </main>
            ) : (
              <>
                <DefaultsUnavailable />
                {header()}
                <ConnectionStatus
                  phase={device.phase}
                  target={device.target}
                  transport={device.transport}
                  demo={false}
                  connected={false}
                  language={preferences.language}
                />
                <main className="app-main">
                  <section className="panel connect-panel">
                    <h1 className="page-title">{t.connectTitle}</h1>
                    {isLoading && <p className="message">{t.connecting}</p>}
                    {(error || device.error) && (
                      <p className="message error">{error || device.error}</p>
                    )}
                    <button type="button" className="btn" onClick={enterDemo}>
                      {preferences.language === "ja"
                        ? "デモを見る（接続不要）"
                        : "View offline demo"}
                    </button>
                    {!isLoading && (
                      <>
                        <div className="connect-buttons">
                          {isWebSerialSupported() && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={device.connectUsb}
                            >
                              {t.connectUsb}
                            </button>
                          )}
                          {isWebBluetoothSupported() && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={device.connectBluetooth}
                            >
                              {t.connectBluetooth}
                            </button>
                          )}
                        </div>
                        {!isWebSerialSupported() &&
                          !isWebBluetoothSupported() && (
                            <p className="message warning">{t.noTransport}</p>
                          )}
                        {isWebBluetoothSupported() && (
                          <p className="hint">{t.bluetoothHint}</p>
                        )}
                      </>
                    )}
                  </section>
                </main>
              </>
            )
          }
          renderConnected={({ disconnect, deviceName }) => (
            <SaveBarProvider>
              {({ counts, element, busy }) => (
                <>
                  {header(
                    deviceName,
                    EMBEDDED ? undefined : disconnect,
                    counts
                  )}
                  {!EMBEDDED && (
                    <ConnectionStatus
                      phase={device.phase}
                      target={device.target}
                      transport={device.transport}
                      demo={demo}
                      connected={!demo}
                      language={preferences.language}
                    />
                  )}
                  {demo && (
                    <p className="demo-notice">
                      {EMBEDDED
                        ? preferences.language === "ja"
                          ? "見本の値です（実機の値ではありません）。変更・保存を試せますが、キーボードには書き込みません。"
                          : "Sample values, not read from a device. Change and save them to try; nothing is written to a keyboard."
                        : preferences.language === "ja"
                          ? "サンプル値のデモです。実機の値・FWのデフォルトではありません。変更・保存を試せますが、キーボードには書き込まず、ページを閉じると元に戻ります。実測値は表示しません。上部の切断ボタンでデモを終了できます。"
                          : "Sample values, not values or defaults read from a device. Change and save them to try; nothing is written to a keyboard, and closing the page starts over. Live measurements are unavailable. Use Disconnect to exit."}
                    </p>
                  )}
                  {demo && <DefaultsUnavailable />}
                  <main className="app-main">
                    {!demo && (
                      <ResetDefaults
                        moduleSubsystemIdentifier={SUBSYSTEM_IDENTIFIER}
                        onBusy={setResetting}
                        onReload={reloadEditors}
                        externallyBusy={busy}
                      />
                    )}
                    {!resetting && (
                      <fieldset
                        className="settings-editors"
                        key={editorVersion}
                      >
                        {opened.has("gestures") && (
                          <div className="page" hidden={page !== "gestures"}>
                            <GestureSettingsSection
                              moduleSubsystemIdentifier={SUBSYSTEM_IDENTIFIER}
                              centralPosition={preferences.centralPosition}
                              onCentralPositionChange={(centralPosition) =>
                                update({ centralPosition })
                              }
                              os={preferences.os}
                              onOsChange={(os) => update({ os })}
                            />
                          </div>
                        )}
                        {opened.has("edges") && (
                          <div className="page" hidden={page !== "edges"}>
                            <EdgesSection
                              moduleSubsystemIdentifier={SUBSYSTEM_IDENTIFIER}
                              centralPosition={preferences.centralPosition}
                              onCentralPositionChange={(centralPosition) =>
                                update({ centralPosition })
                              }
                              os={preferences.os}
                              onOsChange={(os) => update({ os })}
                            />
                          </div>
                        )}
                        {opened.has("touch") && (
                          <div className="page" hidden={page !== "touch"}>
                            <TouchSection
                              moduleSubsystemIdentifier={SUBSYSTEM_IDENTIFIER}
                              centralPosition={preferences.centralPosition}
                              onCentralPositionChange={(centralPosition) =>
                                update({ centralPosition })
                              }
                              active={page === "touch"}
                            />
                          </div>
                        )}
                        {element}
                      </fieldset>
                    )}
                  </main>
                </>
              )}
            </SaveBarProvider>
          )}
        />

        {!EMBEDDED && (
          <footer className="app-footer">
            <a
              href={`https://github.com/${GITHUB_REPO}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {GITHUB_REPO}
            </a>
            <a href="licenses.txt" target="_blank" rel="noopener noreferrer">
              {preferences.language === "ja" ? "ライセンス" : "Licenses"}
            </a>
            <span className="template-credit">
              Built from{" "}
              <a
                href={`https://github.com/${TEMPLATE_CREDIT_REPO}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {TEMPLATE_CREDIT_REPO}
              </a>{" "}
              - AI ready ZMK module template by{" "}
              <a
                href="https://github.com/cormoran"
                target="_blank"
                rel="noopener noreferrer"
              >
                @cormoran
              </a>
            </span>
          </footer>
        )}
      </div>
    </I18nContext.Provider>
  );
}

type Page = "gestures" | "edges" | "touch";

function AppHeader({
  page,
  unsaved,
  onPageChange,
  language,
  theme,
  onLanguageChange,
  onThemeChange,
  deviceName,
  onDisconnect,
  embedded,
}: {
  page?: Page;
  unsaved?: Map<string, number>;
  onPageChange: (page: Page) => void;
  language: Language;
  theme: Theme;
  onLanguageChange: (language: Language) => void;
  onThemeChange: (theme: Theme) => void;
  deviceName?: string;
  onDisconnect?: () => void;
  /** In a host app: the host shows the title, language, theme and connection; only the page tabs stay. */
  embedded?: boolean;
}) {
  const t = useMessages();
  const themeLabel = {
    light: t.themeLight,
    dark: t.themeDark,
    auto: t.themeAuto,
  }[theme];

  return (
    <header className="app-header">
      {!embedded && (
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-title">{t.title}</span>
          <span className="brand-sub">IQS9151</span>
        </div>
      )}
      {page && (
        <nav className="page-nav" aria-label={t.title}>
          {(["gestures", "edges", "touch"] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-current={page === p ? "page" : undefined}
              onClick={() => onPageChange(p)}
            >
              {t[p]}
              {!!unsaved?.get(p) && (
                <Tip label={t.unsavedCount(unsaved.get(p)!)}>
                  <span className="nav-unsaved">
                    <span aria-hidden="true">●</span>
                    <span className="visually-hidden">
                      {t.unsavedCount(unsaved.get(p)!)}
                    </span>
                  </span>
                </Tip>
              )}
            </button>
          ))}
        </nav>
      )}
      {!embedded && (
        <div className="header-tools">
          <Tip label={themeLabel}>
            <button
              type="button"
              className="icon-btn"
              aria-label={themeLabel}
              onClick={() => onThemeChange(NEXT_THEME[theme])}
            >
              <ThemeIcon theme={theme} />
            </button>
          </Tip>
          <div role="group" aria-label={t.languageGroup}>
            <Segmented
              options={[
                { value: "ja", label: "日本語" },
                { value: "en", label: "English" },
              ]}
              value={language}
              onChange={(v) => onLanguageChange(v as Language)}
            />
          </div>
          {deviceName && (
            <span className="device">
              <span className="device-dot" aria-hidden="true" />
              {deviceName}
            </span>
          )}
          {onDisconnect && (
            <button type="button" className="btn" onClick={onDisconnect}>
              {t.disconnect}
            </button>
          )}
        </div>
      )}
    </header>
  );
}

function ThemeIcon({ theme }: { theme: Theme }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 18 18",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    "aria-hidden": true,
  } as const;
  if (theme === "dark") {
    return (
      <svg {...common}>
        <path d="M14.5 11.2A6 6 0 0 1 6.8 3.5a6 6 0 1 0 7.7 7.7z" />
      </svg>
    );
  }
  if (theme === "auto") {
    return (
      <svg {...common}>
        <rect x="2" y="3" width="14" height="10" rx="1.5" />
        <path d="M6.5 16h5M9 13v3" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="9" cy="9" r="3.5" />
      <path d="M9 1.5v2M9 14.5v2M1.5 9h2M14.5 9h2M3.7 3.7l1.4 1.4M12.9 12.9l1.4 1.4M3.7 14.3l1.4-1.4M12.9 5.1l1.4-1.4" />
    </svg>
  );
}

export default App;
