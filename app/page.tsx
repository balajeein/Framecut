import "./homepage.css";
import { HeroSection } from "@/components/homepage/HeroSection";
import { HomeNav } from "@/components/homepage/HomeNav";
import { ModeSelection } from "@/components/homepage/ModeSelection";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <HomeNav />
      <main className="flex flex-1 flex-col">
        <HeroSection />
        <ModeSelection />
      </main>
      <footer className="border-t border-hairline">
        <div className="mx-auto flex max-w-[1120px] flex-col items-center justify-between gap-2 px-5 py-6 text-[12px] text-ink-muted sm:flex-row sm:px-8">
          <span className="font-semibold text-ink">Framecut</span>
          <span>Local browser processing. Your files stay on your device.</span>
        </div>
      </footer>
    </div>
  );
}
