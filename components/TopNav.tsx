"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export interface TopNavProps {
  subtitle?: string;
  showBackToHome?: boolean;
}

export function TopNav({ subtitle, showBackToHome = false }: TopNavProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-paper/82 backdrop-blur-md">
      <div className="mx-auto flex h-[62px] max-w-[1320px] items-center justify-between gap-3 px-5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="group flex min-w-0 items-center gap-2.5 rounded-xl pr-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-b from-[#2e2e2e] to-[#141414] shadow-[0_2px_0_#000,0_4px_10px_rgba(0,0,0,0.2)] transition-transform duration-150 group-active:translate-y-0.5">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4 text-white"
                fill="none"
                aria-hidden="true"
              >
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
            </div>
            <span className="font-display text-[17px] font-extrabold tracking-[-0.02em] text-ink">
              Framecut
            </span>
          </Link>

          {showBackToHome && subtitle && (
            <>
              <span
                className="hidden h-3.5 w-px bg-hairline-strong sm:inline-block"
                aria-hidden="true"
              />
              <span className="hidden truncate text-[13px] font-medium text-ink-secondary sm:inline">
                {subtitle}
              </span>
            </>
          )}
        </div>

        {showBackToHome && (
          <Link
            href="/"
            className="kb-btn-key inline-flex h-8 items-center gap-1.5 px-3 text-[12px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
            <span>Back to Home</span>
          </Link>
        )}
      </div>
    </header>
  );
}
