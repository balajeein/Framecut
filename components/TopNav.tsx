"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { BookOpen, ShieldCheck, Settings, X } from "lucide-react";
import { isCrossOriginIsolatedContext } from "@/lib/ffmpeg";
import { VIDEO_CONSTRAINTS } from "@/types/video";

type ActiveModal = "docs" | "settings" | null;

const noopSubscribe = () => () => {};

export function TopNav() {
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const coiEnabled = useSyncExternalStore(
    noopSubscribe,
    () => isCrossOriginIsolatedContext(),
    () => null,
  );

  useEffect(() => {
    if (!activeModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveModal(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeModal]);

  return (
    <>
      <header className="sticky top-0 z-30 h-14 border-b border-border-subtle bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {/* Compact geometric Framecut logo */}
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-elevated">
              <svg
                viewBox="0 0 20 20"
                className="h-4 w-4 text-accent"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="2.5"
                  y="4"
                  width="15"
                  height="12"
                  rx="1.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <line x1="6.5" y1="4" x2="6.5" y2="16" stroke="currentColor" strokeWidth="1.25" />
                <line x1="13.5" y1="4" x2="13.5" y2="16" stroke="currentColor" strokeWidth="1.25" />
                <rect x="8.5" y="7.5" width="3" height="5" rx="0.5" fill="currentColor" />
              </svg>
            </div>

            <div className="flex min-w-0 items-baseline gap-2.5">
              <span className="text-sm font-semibold tracking-tight text-text-primary">
                Framecut
              </span>
              <span
                className="hidden h-3 w-px bg-border-strong sm:inline-block"
                aria-hidden="true"
              />
              <span className="hidden truncate text-xs text-text-muted sm:inline">
                Video Frame Extractor
              </span>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveModal("docs")}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Docs</span>
            </button>

            <button
              type="button"
              aria-label="Workspace settings"
              onClick={() => setActiveModal("settings")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>
          </nav>
        </div>
      </header>

      {/* Docs modal */}
      {activeModal === "docs" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="docs-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border-strong bg-surface p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 id="docs-modal-title" className="text-sm font-semibold text-text-primary">
                Framecut Documentation
              </h2>
              <button
                type="button"
                aria-label="Close documentation"
                onClick={() => setActiveModal(null)}
                className="rounded-md p-1 text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs leading-relaxed text-text-secondary">
              <section className="space-y-1">
                <h3 className="font-medium text-text-primary">100% Client-Side Processing</h3>
                <p>
                  Framecut never uploads video files to a server. Preview uses your browser&apos;s
                  local object URL API, and upcoming frame extraction (FFmpeg.wasm) and ZIP
                  packaging (zip.js) will execute in a dedicated Web Worker on your device.
                </p>
              </section>

              <section className="space-y-1">
                <h3 className="font-medium text-text-primary">Limits &amp; Supported Formats</h3>
                <ul className="list-disc space-y-1 pl-4">
                  <li>
                    Containers:{" "}
                    <span className="font-mono text-text-primary uppercase">
                      {VIDEO_CONSTRAINTS.SUPPORTED_EXTENSIONS.join(", ")}
                    </span>{" "}
                    (subject to browser codec support).
                  </li>
                  <li>
                    Max trim duration:{" "}
                    <span className="font-mono text-text-primary">
                      {VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS / 60} minutes (
                      {VIDEO_CONSTRAINTS.MAX_TRIM_DURATION_SECONDS}s)
                    </span>
                    . Longer source videos are accepted and can be trimmed.
                  </li>
                  <li>
                    Max frame rate:{" "}
                    <span className="font-mono text-text-primary">
                      {VIDEO_CONSTRAINTS.MAX_FRAME_RATE} FPS
                    </span>{" "}
                    (up to{" "}
                    <span className="font-mono text-text-primary">
                      {VIDEO_CONSTRAINTS.MAX_EXTRACTED_FRAMES.toLocaleString("en-US")}
                    </span>{" "}
                    frames).
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-medium text-text-primary">Frame Naming Convention</h3>
                <p>
                  Filenames use actual decoded timestamps relative to the start of the selected trim
                  segment. Frame numbering starts at 1 and resets every second.
                </p>
                <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px]">
                  <div className="rounded border border-border-subtle bg-canvas px-2 py-1.5">
                    <div className="text-text-primary">S1F1</div>
                    <div className="text-text-muted">Sec 1, Frame 1</div>
                  </div>
                  <div className="rounded border border-border-subtle bg-canvas px-2 py-1.5">
                    <div className="text-text-primary">S1F23</div>
                    <div className="text-text-muted">Sec 1, Frame 23</div>
                  </div>
                  <div className="rounded border border-border-subtle bg-canvas px-2 py-1.5">
                    <div className="text-text-primary">M3S4F2</div>
                    <div className="text-text-muted">3m 4s, Frame 2</div>
                  </div>
                </div>
              </section>

              <section className="space-y-1">
                <h3 className="font-medium text-text-primary">Local Engine Architecture</h3>
                <p>
                  Framecut loads locally hosted FFmpeg.wasm binaries from{" "}
                  <code className="text-text-primary">/ffmpeg/</code> for probing, accurate
                  frame-level trimming, and decoding. Extracted batches are streamed to a sibling
                  Web Worker (<code className="text-text-primary">zip.js</code>) with{" "}
                  <code className="text-text-primary">level: 0</code> (STORE) packaging and optional
                  direct-to-disk streaming on supported browsers.
                </p>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* Settings modal */}
      {activeModal === "settings" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-border-strong bg-surface p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 id="settings-modal-title" className="text-sm font-semibold text-text-primary">
                Environment &amp; Settings
              </h2>
              <button
                type="button"
                aria-label="Close settings"
                onClick={() => setActiveModal(null)}
                className="rounded-md p-1 text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
                <div className="flex items-center gap-2 text-text-secondary">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span>Cross-Origin Isolation (COOP/COEP)</span>
                </div>
                <span
                  className={[
                    "rounded px-1.5 py-0.5 font-mono text-[11px]",
                    coiEnabled
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-amber-500/15 text-amber-300",
                  ].join(" ")}
                >
                  {coiEnabled === null ? "Checking" : coiEnabled ? "Active" : "Inactive"}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
                <span className="text-text-secondary">Extraction Engine (FFmpeg.wasm)</span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] text-emerald-300">
                  Local Ready
                </span>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
                <span className="text-text-secondary">Upload Behavior</span>
                <span className="font-mono text-[11px] text-text-primary">Local Only</span>
              </div>

              <p className="pt-1 text-[11px] leading-relaxed text-text-muted">
                Cross-origin isolation enables{" "}
                <code className="text-text-secondary">SharedArrayBuffer</code> for optional
                multi-threaded WebAssembly execution. All processing remains on your device.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
