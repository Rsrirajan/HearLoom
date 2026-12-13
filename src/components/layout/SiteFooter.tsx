import React from "react";
import Link from "next/link";
import { HearloomLogo } from "@/components/brand/HearloomLogo";

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-secondary/40">
      <div className="container py-12">
        <div className="grid gap-8 md:grid-cols-4">
          <div className="md:col-span-2 space-y-3">
            <HearloomLogo />
            <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
              Universal document-to-audio engine and personalized AI podcast studio.
              Listen to any document word for word without editorial filtering, or
              generate an editable two-host podcast episode.
            </p>
            <p className="text-xs text-muted-foreground">
              No sign-up required for the Studio. Hosted processing uses temporary server storage; local self-hosting is also available.
            </p>
          </div>

          <div className="space-y-2.5 text-sm">
            <p className="font-semibold text-foreground">Product</p>
            <ul className="space-y-2 text-muted-foreground">
              <li>
                <Link href="/app" className="hover:text-foreground transition-colors">
                  Open Audio Studio
                </Link>
              </li>
              <li>
                <Link href="/#demo" className="hover:text-foreground transition-colors">
                  Interactive Demo
                </Link>
              </li>
              <li>
                <Link href="/#modes" className="hover:text-foreground transition-colors">
                  Verbatim vs. Podcast
                </Link>
              </li>
              <li>
                <Link href="/#faq" className="hover:text-foreground transition-colors">
                  FAQ
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5 text-sm">
            <p className="font-semibold text-foreground">Privacy & Legal</p>
            <ul className="space-y-2 text-muted-foreground">
              <li>
                <Link href="/privacy" className="hover:text-foreground transition-colors">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-foreground transition-colors">
                  Terms of Service
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 border-t border-border/70 pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>© {new Date().getFullYear()} Hearloom. Human Conversational & Kokoro-82M speech engines.</p>
          <p>Faithful Verbatim Reading • Direct Uncensored Audio</p>
        </div>
      </div>
    </footer>
  );
}
