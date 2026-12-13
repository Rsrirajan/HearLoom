import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  FileText,
  Headphones,
  Layers,
  Lock,
  Mic2,
  ScanLine,
  Sliders,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeroInteractiveDemo } from "@/components/landing/HeroInteractiveDemo";
import { PilotSignupSection } from "@/components/landing/PilotSignupSection";

const FORMATS = [
  "PDF",
  "Scanned PDF (OCR)",
  "DOCX",
  "DOC",
  "EPUB",
  "PPTX",
  "XLSX",
  "CSV",
  "Markdown",
  "HTML",
  "RTF",
  "ODT",
  "PNG & JPG",
  "Pasted Text",
];

const FAQS = [
  {
    q: "Is Hearloom completely free to run locally?",
    a: "Yes — 100% free ($0) on your machine. Document extraction, Tesseract OCR, Kokoro-82M speech synthesis, and FFmpeg MP3 assembly all run locally with open-source weights. For Podcast Mode, pointing .env.local to your local Ollama instance also costs $0; hosted APIs like OpenAI are completely optional.",
  },
  {
    q: "Does Verbatim Mode censor, rewrite, or summarize my documents?",
    a: "Never. Verbatim Mode contains zero LLM calls and no subject-matter editorial filtering. It extracts your exact text, lets you edit it inline, chunks it deterministically, and reads every word in order.",
  },
  {
    q: "Can I edit the AI podcast script before generating audio?",
    a: "Always. Podcast Mode generates a chaptered script first, displays every speaker turn in an interactive editor where you can edit wording, switch speakers, or regenerate individual chapters, and only synthesizes MP3 audio when you click Generate.",
  },
  {
    q: "How are scanned PDFs and photos of documents handled?",
    a: "Each PDF page is inspected individually. Selectable text uses coordinate-ordered extraction, while scanned or image-only pages are automatically rasterized and processed with Tesseract OCR. Any incomplete page is clearly flagged.",
  },
  {
    q: "Are my personal files stored permanently?",
    a: "No account is required for Studio use. On a self-hosted server, temporary workspaces are eligible for cleanup after the configured retention window and can be deleted with the Studio control. Hosted serverless storage is temporary and cannot guarantee a fixed deletion time across instances. Avoid uploading confidential files until hosted storage is fully configured.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex flex-col bg-background">
      {/* Hero Section — Clean Editorial Landing + Instant Sample Briefing Player */}
      <section className="hero-atmosphere border-b border-border/70 pt-14 pb-20 sm:pt-20 sm:pb-24">
        <div className="container space-y-12">
          <div className="mx-auto max-w-3xl text-center space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-border bg-background/90 px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-xs">
              <span className="h-2 w-2 rounded-full bg-primary" />
              <span>Audio Briefings for Consultants &amp; Advisory Teams</span>
            </div>

            <h1 className="font-editorial text-4xl sm:text-6xl lg:text-[64px] font-normal tracking-[-0.025em] text-foreground leading-[1.08]">
              Turn your research backlog into a{" "}
              <span className="italic text-primary">source-backed audio briefing.</span>
            </h1>

            <p className="mx-auto max-w-2xl text-base sm:text-lg text-muted-foreground leading-relaxed">
              Upload reports, research papers, and documents. Get a concise professional
              audio briefing, verify important claims against the original sources, and
              listen while commuting, exercising, or working.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
              <Button
                asChild
                size="lg"
                className="w-full sm:w-auto rounded-full bg-primary hover:bg-primary/90 text-primary-foreground px-7 h-12 text-sm sm:text-base font-semibold shadow-[0_10px_30px_-8px_hsl(var(--primary)/0.55)]"
              >
                <Link href="/app" data-testid="hero-upload-cta">
                  Try the Briefing Studio
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>

              <Button
                asChild
                variant="outline"
                size="lg"
                className="w-full sm:w-auto rounded-full bg-background hover:bg-secondary px-6 h-12 text-sm sm:text-base font-medium"
              >
                <a href="#demo" data-testid="hero-pilot-cta">
                  Listen to a Sample
                </a>
              </Button>
            </div>
          </div>

          {/* Instant Interactive Product Window (Sample Research Briefing, Podcast & Verbatim Audio) */}
          <HeroInteractiveDemo />
        </div>
      </section>

      {/* Clean Minimal Format Strip */}
      <section id="formats" className="border-b border-border/70 py-10 bg-background">
        <div className="container">
          <div className="flex flex-col items-center gap-4 text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Deterministic Parsing & Automatic OCR Across Every Everyday Format
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 max-w-4xl">
              {FORMATS.map((fmt) => (
                <span
                  key={fmt}
                  className="rounded-full border border-border bg-secondary/50 px-3.5 py-1 text-xs font-medium text-foreground/85"
                >
                  {fmt}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Three Distinct Audio Pipelines */}
      <section id="modes" className="py-20 sm:py-24 border-b border-border/70 bg-background">
        <div className="container space-y-12">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
              Three Purpose-Built Modes
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
              Source-cited briefings, editable 2-host podcasts, or exact verbatim reading.
            </h2>
            <p className="text-base text-muted-foreground leading-relaxed">
              Choose the right format for each client engagement: verify every claim in a
              single-narrator Research Briefing, explore documents as a 2-host dialogue, or read
              word for word with zero LLM rewriting.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            {/* Mode 1: Research Briefing */}
            <div className="rounded-3xl border-2 border-primary/40 bg-primary/[0.03] p-7 shadow-[0_14px_40px_-14px_rgba(91,70,246,0.18)] flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 border border-primary/25 px-3 py-1 text-xs font-semibold text-primary">
                    <FileText className="h-3.5 w-3.5" />
                    Default • Research Briefing
                  </span>
                  <span className="text-xs font-mono text-primary">1 NARRATOR</span>
                </div>

                <h3 className="text-2xl font-bold tracking-tight text-foreground">
                  Source-Backed Audio Briefing
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Structured 10–15 min advisory briefs with Executive Summary, Key Findings,
                  Implications, Counterarguments, Missing Evidence, and Source References.
                </p>

                <ul className="space-y-2.5 pt-2 text-sm text-foreground/90">
                  {[
                    "Single professional narrator avoids forced AI banter",
                    "Preserves exact numbers, dates, and conflicting findings",
                    "Flags invented citations & explicitly notes missing evidence",
                    "Editable script + Markdown transcript + downloadable MP3",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                        <Check className="h-3 w-3" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Button asChild className="w-full rounded-full h-11 font-semibold">
                <Link href="/app">
                  Draft a Research Briefing <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            {/* Mode 2 Card */}
            <div className="rounded-3xl border border-border bg-card p-7 shadow-[0_8px_30px_-14px_rgba(15,23,42,0.08)] flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary border border-border px-3 py-1 text-xs font-semibold text-foreground">
                    <Mic2 className="h-3.5 w-3.5 text-primary" />
                    Podcast Mode
                  </span>
                  <span className="text-xs font-mono text-muted-foreground">2 HOSTS</span>
                </div>

                <h3 className="text-2xl font-bold tracking-tight text-foreground">
                  2-Host Podcast Studio
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Turn one or multiple docs into a conversational walkthrough between two
                  distinct voices—with full chapter and dialogue editing.
                </p>

                <ul className="space-y-2.5 pt-2 text-sm text-foreground/90">
                  {[
                    "Quick (~5m), Standard (~12m), or Deep Dive (~25m) presets",
                    "Walks through source points from the author's perspective",
                    "Edit lines, swap speakers, or regenerate individual chapters",
                    "Distinct speaker voices merged cleanly via FFmpeg",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Check className="h-3 w-3" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Button asChild variant="outline" className="w-full rounded-full h-11 font-semibold">
                <Link href="/app">
                  Create a Podcast Episode <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            {/* Mode 3 Card */}
            <div className="rounded-3xl border border-border bg-card p-7 shadow-[0_8px_30px_-14px_rgba(15,23,42,0.08)] flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-600/20 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
                    <BookOpen className="h-3.5 w-3.5" />
                    Verbatim Source
                  </span>
                  <span className="text-xs font-mono text-muted-foreground">ZERO LLM</span>
                </div>

                <h3 className="text-2xl font-bold tracking-tight text-foreground">
                  Verbatim Document Reader
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Your source text stays untouched. No editorial filtering, no
                  sanitizing, no silent truncation—just continuous audio across every page.
                </p>

                <ul className="space-y-2.5 pt-2 text-sm text-foreground/90">
                  {[
                    "No LLM anywhere in the verbatim text pipeline",
                    "Zero subject-matter censorship, rewriting, or omission",
                    "Automatic sentence chunking for book-length documents",
                    "Page-level OCR status & inline text editor before synthesis",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                        <Check className="h-3 w-3" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Button asChild variant="outline" className="w-full rounded-full h-11 font-semibold">
                <Link href="/app">
                  Open Verbatim Reader <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Compact Startup Capabilities Bento */}
      <section id="how-it-works" className="py-20 sm:py-24 border-b border-border/70 bg-secondary/30">
        <div className="container space-y-12">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
              Built Like Real Infrastructure
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
              Everything between raw files and your headphones.
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: ScanLine,
                title: "Auto-OCR for Scans",
                desc: "Detects scanned PDF pages automatically, rasterizes them, and extracts text via Tesseract without hiding failed pages.",
              },
              {
                icon: Sliders,
                title: "Pre-Audio Script Editor",
                desc: "Read the entire multi-host dialogue, tweak phrasing, add lines, or regenerate a single chapter before synthesizing.",
              },
              {
                icon: Layers,
                title: "Multi-Doc Synthesis",
                desc: "Queue PDFs, DOCX files, spreadsheets, and pasted notes together in exact order to compare findings across sources.",
              },
              {
                icon: Lock,
                title: "Local Self-Hosting Option",
                desc: "Self-host Kokoro-82M and Ollama for local processing. Hosted processing depends on configured services and temporary server storage.",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-border bg-card p-6 space-y-3 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.05)]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <item.icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Consultant Pilot Offer & Simple Signup */}
      <PilotSignupSection />

      {/* Clean Accordion FAQ + Crisp CTA */}
      <section id="faq" className="py-20 sm:py-24 bg-background">
        <div className="container max-w-3xl space-y-10">
          <div className="text-center space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
              Questions
            </p>
            <h2 className="text-3xl font-bold tracking-tight text-foreground">
              Straight answers, no hype.
            </h2>
          </div>

          <div className="divide-y divide-border rounded-2xl border border-border bg-card overflow-hidden">
            {FAQS.map((item, idx) => (
              <details
                key={item.q}
                open={idx === 0}
                className="group p-5 sm:p-6 [&_summary::-webkit-details-marker]:hidden"
              >
                <summary className="flex cursor-pointer items-center justify-between gap-4 text-sm sm:text-base font-semibold text-foreground">
                  <span>{item.q}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-sm text-muted-foreground leading-relaxed pr-6">
                  {item.a}
                </p>
              </details>
            ))}
          </div>

          <div className="rounded-3xl border border-border bg-secondary/45 p-8 sm:p-10 text-center space-y-5">
            <h3 className="font-editorial text-3xl sm:text-4xl text-foreground">
              Ready to clear your reading backlog?
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground max-w-lg mx-auto">
              Upload a PDF, paste notes, or test Kokoro-82M voices in the Studio right now.
            </p>
            <div className="flex justify-center">
              <Button
                asChild
                size="lg"
                className="rounded-full bg-foreground text-background hover:bg-foreground/90 px-7 h-12 font-semibold"
              >
                <Link href="/app">
                  <Headphones className="h-4 w-4" />
                  Launch Audio Studio
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
