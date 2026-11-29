import React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

interface HearloomLogoProps {
  className?: string;
  href?: string;
}

export function HearloomLogo({ className, href = "/" }: HearloomLogoProps) {
  const inner = (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <svg
        width="36"
        height="28"
        viewBox="0 0 44 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="hearloomBrandGrad" x1="2" y1="28" x2="40" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#6D28D9" />
            <stop offset="55%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#9333EA" />
          </linearGradient>
        </defs>
        {/* Left stem + crossbar + audio wave arch inspired by Hearloom Purple Audio Logo */}
        <path
          d="M4 8.5C4 5.73858 6.23858 3.5 9 3.5V15H17.2C19.5 7.2 23.4 2.5 28.2 2.5C33.4 2.5 37.3 7.8 41.8 26.2C42.2 27.6 41.1 29 39.7 29H36.8C35.6 29 34.6 28.2 34.3 27C31.2 14.2 29.4 9.5 27.4 9.5C25.1 9.5 23.2 14.6 21.1 26.8C20.8 28.1 19.7 29 18.4 29H15.5V20.5H9V29H6.2C4.98497 29 4 28.015 4 26.8V8.5Z"
          fill="url(#hearloomBrandGrad)"
        />
        {/* Play triangle nested inside the arch */}
        <path
          d="M25.8 16.4C25.8 15.55 26.75 15.05 27.45 15.52L32.1 18.62C32.73 19.04 32.73 19.96 32.1 20.38L27.45 23.48C26.75 23.95 25.8 23.45 25.8 22.6V16.4Z"
          fill="url(#hearloomBrandGrad)"
        />
      </svg>
      <span className="text-lg font-bold tracking-tight text-foreground">
        Hearloom
      </span>
    </span>
  );

  if (!href) return inner;
  return (
    <Link href={href} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md">
      {inner}
    </Link>
  );
}
