import type { Metadata } from "next";
import { FramecutWorkspace } from "@/components/FramecutWorkspace";
import { TopNav } from "@/components/TopNav";

export const metadata: Metadata = {
  title: "Video → Frames — Framecut",
  description:
    "Extract every frame or evenly sampled frames from a local video and download them as a ZIP archive.",
};

export default function VideoToFramesPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <TopNav subtitle="Video → Frames" showBackToHome />
      <FramecutWorkspace />
    </div>
  );
}
