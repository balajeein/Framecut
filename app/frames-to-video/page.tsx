import type { Metadata } from "next";
import { FramesToVideoWorkspace } from "@/components/FramesToVideoWorkspace";
import { TopNav } from "@/components/TopNav";

export const metadata: Metadata = {
  title: "Frames → Video — Framecut",
  description:
    "Assemble an ordered image sequence into an MP4 or WebM video entirely in your browser.",
};

export default function FramesToVideoPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <TopNav subtitle="Frames → Video" showBackToHome />
      <FramesToVideoWorkspace />
    </div>
  );
}
