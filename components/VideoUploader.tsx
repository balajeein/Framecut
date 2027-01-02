"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { AlertCircle, Upload } from "lucide-react";
import { VIDEO_CONSTRAINTS } from "@/types/video";

export interface VideoUploaderProps {
  onFileSelected: (file: File) => void;
  disabled?: boolean;
  errorMessages?: string[];
  cardRef?: RefObject<HTMLDivElement | null>;
}

const ACCEPTED_INPUT = [
  ...VIDEO_CONSTRAINTS.SUPPORTED_EXTENSIONS.map((ext) => `.${ext}`),
  ...VIDEO_CONSTRAINTS.SUPPORTED_MIME_TYPES,
].join(",");

export function VideoUploader({
  onFileSelected,
  disabled = false,
  errorMessages = [],
  cardRef,
}: VideoUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Guard against stuck drag-over highlight when dragging outside the window.
  useEffect(() => {
    const clearDrag = () => setIsDragging(false);
    window.addEventListener("drop", clearDrag);
    window.addEventListener("dragend", clearDrag);
    return () => {
      window.removeEventListener("drop", clearDrag);
      window.removeEventListener("dragend", clearDrag);
    };
  }, []);

  const openFilePicker = () => {
    if (disabled) return;
    inputRef.current?.click();
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file && !disabled) {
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
    <div className="anim-upload-return flex w-full flex-col gap-3">
      <div
        ref={cardRef}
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
          "kb-card group flex min-h-[360px] w-full cursor-pointer flex-col items-center justify-center rounded-[22px] border-2 border-dashed px-6 py-12 text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand sm:min-h-[400px]",
          isDragging
            ? "scale-[1.01] border-brand bg-brand-surface"
            : "border-[#d6d6d6] hover:border-brand-border hover:bg-paper-card",
          disabled ? "pointer-events-none opacity-60" : "",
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
            "mb-5 flex h-12 w-12 items-center justify-center rounded-[14px] border transition-colors duration-200",
            isDragging
              ? "border-brand-border bg-brand-surface text-brand"
              : "kb-well border-hairline text-ink-secondary group-hover:border-brand-border group-hover:text-brand",
          ].join(" ")}
        >
          <Upload className="h-5 w-5" aria-hidden="true" />
        </div>

        <h1 className="font-display text-[30px] leading-[1.1] font-extrabold tracking-[-0.025em] text-ink sm:text-[36px]">
          {isDragging ? (
            "Drop your video here"
          ) : (
            <>
              Let&apos;s get <span className="text-brand">started.</span>
            </>
          )}
        </h1>
        <p className="mt-2 max-w-sm text-[14px] font-medium text-ink-secondary">
          Drop your video here or browse files
        </p>

        <button
          type="button"
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation();
            openFilePicker();
          }}
          className="kb-btn-accent mt-7 inline-flex h-10 items-center justify-center px-6 text-[13.5px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
        >
          Upload Video
        </button>

        <p className="mt-6 font-mono text-[11.5px] text-ink-muted">MP4 · MOV · MKV · WebM</p>
      </div>

      {errorMessages.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-error-border bg-error-bg px-4 py-3 text-[13px] font-medium text-error-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            {errorMessages.map((msg, index) => (
              <p key={`${index}-${msg}`}>{msg}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
