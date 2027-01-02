"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type InputHTMLAttributes,
  type RefObject,
} from "react";
import { AlertCircle, FolderOpen, ImagePlus } from "lucide-react";
import { IMAGE_SEQUENCE_CONSTRAINTS } from "@/types/video";

export interface SelectedImageFile {
  file: File;
  relativePath: string;
}

export interface ImageSequenceUploaderProps {
  onFilesSelected: (files: SelectedImageFile[]) => void;
  disabled?: boolean;
  compact?: boolean;
  isLoading?: boolean;
  errorMessages?: string[];
  cardRef?: RefObject<HTMLDivElement | null>;
}

const ACCEPTED_IMAGES = [
  ...IMAGE_SEQUENCE_CONSTRAINTS.SUPPORTED_EXTENSIONS.map((ext) => `.${ext}`),
  ...IMAGE_SEQUENCE_CONSTRAINTS.SUPPORTED_MIME_TYPES,
].join(",");

async function collectEntryFiles(
  entry: FileSystemEntry,
  prefix = "",
): Promise<SelectedImageFile[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    return new Promise((resolve) => {
      fileEntry.file(
        (file) => {
          const relativePath = prefix ? `${prefix}/${file.name}` : file.name;
          resolve([{ file, relativePath }]);
        },
        () => resolve([]),
      );
    });
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const collected: SelectedImageFile[] = [];
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;

    while (true) {
      const batch = await new Promise<FileSystemEntry[]>((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([]),
        );
      });
      if (batch.length === 0) break;
      for (const child of batch) {
        const nested = await collectEntryFiles(child, nextPrefix);
        collected.push(...nested);
      }
    }
    return collected;
  }

  return [];
}

function toSelectedFiles(fileList: FileList | null): SelectedImageFile[] {
  if (!fileList) return [];
  const results: SelectedImageFile[] = [];
  for (let i = 0; i < fileList.length; i += 1) {
    const file = fileList[i]!;
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    results.push({
      file,
      relativePath: rel && rel.length > 0 ? rel : file.name,
    });
  }
  return results;
}

const FOLDER_INPUT_ATTRS = {
  webkitdirectory: "",
  directory: "",
} as InputHTMLAttributes<HTMLInputElement>;

export function ImageSequenceUploader({
  onFilesSelected,
  disabled = false,
  compact = false,
  isLoading = false,
  errorMessages = [],
  cardRef,
}: ImageSequenceUploaderProps) {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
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

  const handleFolderChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = toSelectedFiles(event.target.files);
    event.target.value = "";
    if (selected.length > 0) onFilesSelected(selected);
  };

  const handleFilesChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = toSelectedFiles(event.target.files);
    event.target.value = "";
    if (selected.length > 0) onFilesSelected(selected);
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled && !isLoading) setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled && !isLoading && !isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (disabled || isLoading) return;

    const items = event.dataTransfer.items;
    if (items && items.length > 0 && typeof items[0]?.webkitGetAsEntry === "function") {
      const entries: FileSystemEntry[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const entry = items[i]?.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }

      if (entries.length > 0) {
        const collected: SelectedImageFile[] = [];
        for (const entry of entries) {
          const files = await collectEntryFiles(entry);
          collected.push(...files);
        }
        if (collected.length > 0) {
          onFilesSelected(collected);
          return;
        }
      }
    }

    const fallback = toSelectedFiles(event.dataTransfer.files);
    if (fallback.length > 0) {
      onFilesSelected(fallback);
    }
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={handleFolderChange}
        disabled={disabled || isLoading}
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        {...FOLDER_INPUT_ATTRS}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept={ACCEPTED_IMAGES}
        onChange={handleFilesChange}
        disabled={disabled || isLoading}
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
      />

      {compact ? (
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={[
            "flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-dashed px-4 py-3 text-[12.5px] transition-colors",
            isDragging
              ? "border-brand bg-brand-surface"
              : "border-hairline-strong bg-paper-card hover:border-brand-border",
          ].join(" ")}
        >
          <span className="font-medium text-ink-secondary">
            {isLoading
              ? "Reading your images..."
              : isDragging
                ? "Drop images here"
                : "Add more images or a folder"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={disabled || isLoading}
              onClick={() => folderInputRef.current?.click()}
              className="kb-btn-key inline-flex h-8 items-center gap-1.5 px-3.5 text-[12px] font-semibold disabled:opacity-45"
            >
              <FolderOpen className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
              Add Folder
            </button>
            <button
              type="button"
              disabled={disabled || isLoading}
              onClick={() => filesInputRef.current?.click()}
              className="kb-btn-accent inline-flex h-8 items-center gap-1.5 px-3.5 text-[12px] font-bold disabled:opacity-45"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Images
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={cardRef}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={[
            "anim-upload-return kb-card group flex min-h-[360px] w-full flex-col items-center justify-center rounded-[22px] border-2 border-dashed px-6 py-12 text-center sm:min-h-[400px]",
            isDragging
              ? "scale-[1.01] border-brand bg-brand-surface"
              : "border-[#d6d6d6] hover:border-brand-border hover:bg-paper-card",
          ].join(" ")}
        >
          <div
            className={[
              "mb-5 flex h-12 w-12 items-center justify-center rounded-[14px] border transition-colors duration-200",
              isDragging
                ? "border-brand-border bg-brand-surface text-brand"
                : "kb-well border-hairline text-ink-secondary group-hover:border-brand-border group-hover:text-brand",
            ].join(" ")}
          >
            <FolderOpen className="h-5 w-5" aria-hidden="true" />
          </div>

          <h1 className="font-display text-[30px] leading-[1.1] font-extrabold tracking-[-0.025em] text-ink sm:text-[36px]">
            {isLoading ? (
              "Reading your images..."
            ) : isDragging ? (
              "Drop images here"
            ) : (
              <>
                Bring images to <span className="text-brand">life.</span>
              </>
            )}
          </h1>
          <p className="mt-2 max-w-sm text-[14px] font-medium text-ink-secondary">
            Drop a folder here or browse files on your device
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={disabled || isLoading}
              onClick={() => folderInputRef.current?.click()}
              className="kb-btn-accent inline-flex h-10 items-center gap-2 px-5 text-[13.5px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
              Select Folder
            </button>
            <button
              type="button"
              disabled={disabled || isLoading}
              onClick={() => filesInputRef.current?.click()}
              className="kb-btn-key inline-flex h-10 items-center gap-2 px-5 text-[13.5px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ImagePlus className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
              Add Images
            </button>
          </div>

          <p className="mt-6 font-mono text-[11.5px] text-ink-muted">JPEG · PNG · WebP</p>
        </div>
      )}

      {errorMessages.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-error-border bg-error-bg px-4 py-3 text-[12.5px] font-medium text-error-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="max-h-32 space-y-0.5 overflow-y-auto">
            {errorMessages.map((msg, index) => (
              <p key={`${index}-${msg}`}>{msg}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
