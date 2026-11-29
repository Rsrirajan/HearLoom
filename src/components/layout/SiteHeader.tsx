"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Menu, Moon, Sun, X } from "lucide-react";
import { HearloomLogo } from "@/components/brand/HearloomLogo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  const pathname = usePathname();
  const [isDark, setIsDark] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("hearloom-theme-v2");
    const shouldBeDark = saved === "dark";
    setIsDark(shouldBeDark);
    document.documentElement.classList.toggle("dark", shouldBeDark);
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("hearloom-theme-v2", next ? "dark" : "light");
  };

  const navItems = [
    { href: "/#demo", label: "Live Demo" },
    { href: "/#modes", label: "Verbatim vs. Podcast" },
    { href: "/#formats", label: "Formats" },
    { href: "/#faq", label: "FAQ" },
  ];

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/70 bg-background/85 backdrop-blur-md">
      <div className="container flex h-16 items-center justify-between gap-4">
        <HearloomLogo />

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-muted-foreground">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "transition-colors hover:text-foreground",
                pathname === item.href && "text-foreground"
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={isDark ? "Switch to white light theme" : "Switch to dark theme"}
            title={isDark ? "Switch to white light theme" : "Switch to dark theme"}
            className="text-muted-foreground hover:text-foreground"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          {pathname !== "/app" ? (
            <Button
              asChild
              size="sm"
              className="hidden sm:inline-flex rounded-full bg-foreground text-background hover:bg-foreground/90 px-4 h-9 font-medium shadow-sm"
            >
              <Link href="/app">
                Open Studio
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex rounded-full px-4 h-9">
              <Link href="/">Back to Overview</Link>
            </Button>
          )}

          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="border-t border-border bg-background px-6 py-4 md:hidden space-y-3 shadow-lg">
          <nav className="flex flex-col space-y-2.5 text-sm font-medium">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-muted-foreground hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/privacy"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 text-muted-foreground hover:text-foreground"
            >
              Privacy Policy
            </Link>
          </nav>
          <Button
            asChild
            className="w-full rounded-full bg-foreground text-background hover:bg-foreground/90"
            onClick={() => setMobileMenuOpen(false)}
          >
            <Link href="/app">
              Open Audio Studio
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      )}
    </header>
  );
}
