"use client";

import { FramesToVideoCard } from "@/components/homepage/FramesToVideoCard";
import { VideoToFramesCard } from "@/components/homepage/VideoToFramesCard";

export function ModeSelection() {
  return (
    <section
      aria-label="Choose a workflow"
      className="anim-fade-up-3 mx-auto grid w-full max-w-[1120px] grid-cols-1 gap-6 px-5 pb-20 sm:px-8 md:grid-cols-2 lg:gap-7 lg:pb-24"
    >
      <VideoToFramesCard />
      <FramesToVideoCard />
    </section>
  );
}
