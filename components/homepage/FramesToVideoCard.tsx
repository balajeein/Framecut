"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FramesToVideoMotion } from "@/components/homepage/FramesToVideoMotion";

export function FramesToVideoCard() {
  return (
    <Link
      href="/frames-to-video"
      className="kb-workflow-card group flex flex-col justify-between rounded-[22px] p-4 sm:p-5"
    >
      <div className="kb-motion-stage relative aspect-[16/10] w-full overflow-hidden rounded-[14px]">
        <FramesToVideoMotion />
      </div>

      <div className="mt-5 flex items-center justify-between gap-4 px-1 pb-1">
        <div className="space-y-1 text-left">
          <h2 className="font-display text-[21px] font-extrabold tracking-[-0.02em] text-ink">
            Frames → Video
          </h2>
          <p className="text-[13.5px] font-medium leading-snug text-ink-secondary">
            Turn an image sequence into a smooth video.
          </p>
        </div>

        <span className="kb-workflow-arrow inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] text-ink">
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
