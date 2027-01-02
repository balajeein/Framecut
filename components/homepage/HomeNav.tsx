"use client";

import Link from "next/link";

export function HomeNav() {
  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-paper/82 backdrop-blur-md">
      <div className="mx-auto flex h-[62px] max-w-[1120px] items-center justify-between px-5 sm:px-8">
        <Link
          href="/"
          className="group inline-flex items-center gap-2.5 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-b from-[#2e2e2e] to-[#141414] shadow-[0_2px_0_#000,0_4px_10px_rgba(0,0,0,0.2)] transition-transform duration-150 group-active:translate-y-0.5">
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none" aria-hidden="true">
              <rect
                x="3.5"
                y="5"
                width="17"
                height="14"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="2.2"
              />
              <rect x="8.5" y="9" width="7" height="6" rx="1" fill="#FF8C17" />
            </svg>
          </span>
          <span className="font-display text-[17px] font-extrabold tracking-[-0.02em] text-ink">
            Framecut
          </span>
        </Link>
      </div>
    </header>
  );
}
