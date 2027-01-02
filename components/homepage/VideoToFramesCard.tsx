"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { VideoToFramesMotion } from "@/components/homepage/VideoToFramesMotion";

export function VideoToFramesCard() {
  return (
    <Link
      href="/video-to-frames"
      className="kb-workflow-card group flex flex-col justify-between rounded-[22px] p-4 sm:p-5"
    >
      <div className="kb-motion-stage relative aspect-[16/10] w-full overflow-hidden rounded-[14px]">
        <VideoToFramesMotion />
      </div>

      <div className="mt-5 flex items-center justify-between gap-4 px-1 pb-1">
        <div className="space-y-1 text-left">
          <h2 className="font-display text-[21px] font-extrabold tracking-[-0.02em] text-ink">
            Video → Frames
          </h2>
          <p className="text-[13.5px] font-medium leading-snug text-ink-secondary">
            Extract every frame from a video as images.
          </p>
        </div>

        <span className="kb-workflow-arrow inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] text-ink">
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
