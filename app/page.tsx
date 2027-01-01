import { FramecutWorkspace } from "@/components/FramecutWorkspace";
import { TopNav } from "@/components/TopNav";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <TopNav />
      <FramecutWorkspace />
    </div>
  );
}
