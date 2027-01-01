"use client";

import { useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from "react";
import { AlertCircle, Clock, Film, Gauge, Lock, Upload } from "lucide-react";
import { VIDEO_CONSTRAINTS } from "@/types/video";

export interface VideoUploaderProps {
  onFileSelected: (file: File) => void;
  disabled?: boolean;
  errorMessages?: string[];
}

const ACCEPTED_INPUT = [
  ...VIDEO_CONSTRAINTS.SUPPORTED_EXTENSIONS.map((ext) => `.${ext}`),
  ...VIDEO_CONSTRAINTS.SUPPORTED_MIME_TYPES,
].join(",");

export function VideoUploader({
  onFileSelected,
  disabled = false,
  errorMessages = [],
}: VideoUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const openFilePicker = () => {
    if (disabled) return;
    inputRef.current?.click();
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset input value so selecting the same file again still triggers onChange.
    event.target.value = "";
    if (file) {
      onFileSelected(file);
    }
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled) setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled && !isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (disabled) return;

    const file = event.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openFilePicker();
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label="Upload a local video file"
        aria-disabled={disabled}
        onClick={openFilePicker}
        onKeyDown={handleKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={[
          "group relative flex min-h-[380px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[440px]",
          isDragging
            ? "border-accent bg-accent-muted/30"
            : "border-border-strong bg-surface hover:border-text-muted hover:bg-surface-elevated",
          disabled ? "cursor-not-allowed opacity-60" : "",
        ].join(" ")}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_INPUT}
          onChange={handleInputChange}
          disabled={disabled}
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
        />

        <div
          className={[
            "mb-5 flex h-12 w-12 items-center justify-center rounded-xl border transition-colors",
            isDragging
              ? "border-accent/60 bg-accent/15 text-accent"
              : "border-border-subtle bg-surface-elevated text-text-secondary group-hover:border-border-strong group-hover:text-text-primary",
          ].join(" ")}
        >
          <Upload className="h-5 w-5" aria-hidden="true" />
        </div>

        <h2 className="text-lg font-medium tracking-tight text-text-primary">
          {isDragging ? "Drop video to load" : "Drop a video file here"}
        </h2>
        <p className="mt-1.5 max-w-md text-sm text-text-secondary">
          Select a video from your device to preview, trim a segment, and prepare frame extraction.
        </p>

        <button
          type="button"
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation();
            openFilePicker();
          }}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Film className="h-4 w-4" aria-hidden="true" />
          Choose Video File
        </button>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
          {VIDEO_CONSTRAINTS.SUPPORTED_EXTENSIONS.map((ext) => (
            <span
              key={ext}
              className="rounded border border-border-subtle bg-canvas px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide text-text-secondary uppercase"
            >
              {ext}
            </span>
          ))}
        </div>

        <div className="mt-6 grid w-full max-w-xl grid-cols-1 gap-2 border-t border-border-subtle pt-5 text-xs text-text-muted sm:grid-cols-3">
          <div className="flex items-center justify-center gap-1.5">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Up to 5 min trim window</span>
          </div>
          <div className="flex items-center justify-center gap-1.5">
            <Gauge className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Up to {VIDEO_CONSTRAINTS.MAX_FRAME_RATE} FPS supported</span>
          </div>
          <div className="flex items-center justify-center gap-1.5">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Processed locally only</span>
          </div>
        </div>
      </div>

      {errorMessages.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          <div className="space-y-0.5">
            {errorMessages.map((msg) => (
              <p key={msg}>{msg}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
