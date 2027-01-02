"use client";

export function HeroSection() {
  return (
    <section className="mx-auto flex max-w-3xl flex-col items-center px-5 pt-16 pb-12 text-center sm:px-8 sm:pt-24 sm:pb-16">
      <div className="anim-key-pop mb-6 inline-flex items-center gap-2 rounded-full border border-hairline bg-paper-card px-3.5 py-1.5 text-[12px] font-semibold text-ink-secondary shadow-kb-sm">
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-led-green opacity-70" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-led-green" />
        </span>
        <span>100% local · No uploads</span>
      </div>

      <h1 className="font-display anim-fade-up-1 text-[44px] leading-[1.06] font-extrabold tracking-[-0.03em] text-ink sm:text-[62px] lg:text-[70px]">
        Every frame has a <span className="text-brand">story.</span>
      </h1>

      <p className="anim-fade-up-2 mt-4 max-w-md text-[16px] leading-[1.6] font-medium text-ink-secondary sm:text-[17px]">
        Extract frames. Create videos. All in your browser.
      </p>
    </section>
  );
}
