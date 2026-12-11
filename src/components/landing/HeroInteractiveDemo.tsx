"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  FileText,
  Loader2,
  Mic2,
  Pause,
  Play,
  Sparkles,
  Volume2,
} from "lucide-react";
import {
  DEMO_BRIEFING_SOURCES,
  DEMO_SOURCE_DOCUMENT,
  DEMO_TRACKS,
} from "@/lib/demo/demoData";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/utils";

type DemoTab = "briefing" | "podcast" | "verbatim" | "try";

const LIVE_VOICES = [
  { id: "edge:en-US-AvaMultilingualNeural", label: "Ava (Human Natural)" },
  { id: "edge:en-US-AndrewMultilingualNeural", label: "Andrew (Human Natural)" },
  { id: "af_heart", label: "Heart (Local Kokoro)" },
  { id: "am_fenrir", label: "Fenrir (Local Kokoro)" },
];

export function HeroInteractiveDemo() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const customAudioRef = useRef<HTMLAudioElement | null>(null);

  const [activeTab, setActiveTab] = useState<DemoTab>("briefing");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(DEMO_TRACKS.podcast.durationSec);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Instant custom text live TTS test state
  const [customText, setCustomText] = useState(
    "Paste any sentence from a research paper, contract, or book and hear it read aloud right now."
  );
  const [customVoice, setCustomVoice] = useState("edge:en-US-AvaMultilingualNeural");
  const [isSynthesizingCustom, setIsSynthesizingCustom] = useState(false);
  const [customAudioUrl, setCustomAudioUrl] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);

  const track =
    activeTab === "verbatim"
      ? DEMO_TRACKS.verbatim
      : activeTab === "podcast"
        ? DEMO_TRACKS.podcast
        : DEMO_TRACKS.briefing;

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(track.durationSec);
  }, [activeTab, track.durationSec]);

  const activeTurnIndex = useMemo(() => {
    for (let i = track.turns.length - 1; i >= 0; i -= 1) {
      if (currentTime >= track.turns[i].startTimeSec - 0.15) {
        return i;
      }
    }
    return 0;
  }, [track.turns, currentTime]);

  const highlightedParagraphIndex = useMemo(() => {
    if (activeTab === "verbatim") {
      return Math.min(activeTurnIndex, DEMO_SOURCE_DOCUMENT.paragraphs.length - 1);
    }
    // Map podcast turns to the source paragraph being discussed
    if (activeTurnIndex === 0) return 0;
    if (activeTurnIndex === 1) return 1;
    if (activeTurnIndex === 2) return 2;
    return 1;
  }, [activeTab, activeTurnIndex]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.playbackRate = playbackRate;
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  };

  const seekTo = (sec: number, autoPlay = true) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(sec, duration || track.durationSec));
    setCurrentTime(el.currentTime);
    if (autoPlay && el.paused) {
      el.playbackRate = playbackRate;
      void el.play().catch(() => undefined);
    }
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const handleSpeakCustomText = async () => {
    if (!customText.trim()) return;
    setCustomError(null);
    setIsSynthesizingCustom(true);
    try {
      const res = await fetch("/api/voices/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voice: customVoice,
          text: customText.trim().slice(0, 220),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || "Speech service unavailable.");
      }
      const blob = await res.blob();
      if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
      const url = URL.createObjectURL(blob);
      setCustomAudioUrl(url);
      setTimeout(() => {
        void customAudioRef.current?.play().catch(() => undefined);
      }, 60);
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Could not synthesize audio.");
    } finally {
      setIsSynthesizingCustom(false);
    }
  };

  return (
    <div
      id="demo"
      data-testid="hero-interactive-demo"
      className="mx-auto max-w-5xl rounded-[24px] border border-border/90 bg-card shadow-[0_24px_70px_-20px_rgba(15,23,42,0.14)] overflow-hidden"
    >
      <audio
        ref={audioRef}
        src={track.audioUrl}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
      />

      {/* Crisp Window Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-secondary/45 px-4 sm:px-6 py-3">
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-foreground">
            <FileText className="h-3.5 w-3.5 text-primary" />
            {DEMO_SOURCE_DOCUMENT.filename}
          </span>
        </div>

        {/* Interactive Mode Switcher Pill */}
        <div className="inline-flex flex-wrap items-center rounded-full border border-border bg-background p-1 shadow-xs">
          <button
            type="button"
            data-testid="demo-tab-briefing"
            onClick={() => setActiveTab("briefing")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              activeTab === "briefing"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Research Briefing (5 Sources)
          </button>

          <button
            type="button"
            data-testid="demo-tab-podcast"
            onClick={() => setActiveTab("podcast")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              activeTab === "podcast"
                ? "bg-foreground text-background shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Mic2 className="h-3.5 w-3.5" />
            2-Host Podcast
          </button>

          <button
            type="button"
            data-testid="demo-tab-verbatim"
            onClick={() => setActiveTab("verbatim")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              activeTab === "verbatim"
                ? "bg-foreground text-background shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Verbatim Reader
          </button>

          <button
            type="button"
            data-testid="demo-tab-try"
            onClick={() => setActiveTab("try")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              activeTab === "try"
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Try Your Text
          </button>
        </div>
      </div>

      {activeTab === "try" ? (
        <div className="p-6 sm:p-8 space-y-5 text-left" data-testid="demo-try-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Live Kokoro-82M Instant Voice Test
              </h3>
              <p className="text-xs text-muted-foreground">
                Type or paste up to 220 characters to synthesize live locally — zero API fees.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LIVE_VOICES.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setCustomVoice(v.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    customVoice === v.id
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>

          <textarea
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            maxLength={220}
            rows={3}
            data-testid="demo-try-textarea"
            className="w-full rounded-xl border border-input bg-secondary/25 p-3.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />

          {customError && (
            <p className="text-xs text-destructive">{customError}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Button
                type="button"
                onClick={handleSpeakCustomText}
                disabled={isSynthesizingCustom || !customText.trim()}
                data-testid="demo-try-speak-btn"
                className="rounded-full px-5"
              >
                {isSynthesizingCustom ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Synthesizing…
                  </>
                ) : (
                  <>
                    <Volume2 className="h-4 w-4" />
                    Hear It Live
                  </>
                )}
              </Button>
              {customAudioUrl && (
                <audio
                  ref={customAudioRef}
                  src={customAudioUrl}
                  controls
                  className="h-9 max-w-[240px]"
                />
              )}
            </div>

            <Button asChild variant="outline" className="rounded-full">
              <Link href="/app">
                Upload Full PDF / Multi-Doc Studio
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border/80 text-left">
          {/* Left: Authoritative Source Document / Citation Panel */}
          <div className="lg:col-span-5 p-5 sm:p-6 bg-secondary/20 flex flex-col justify-between space-y-4">
            {activeTab === "briefing" ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Source References (5 Files)
                  </span>
                  <span className="text-[11px] font-medium text-primary">Page-Cited</span>
                </div>

                <div className="space-y-2">
                  {DEMO_BRIEFING_SOURCES.map((src, sIdx) => {
                    const isHighlighted =
                      (activeTurnIndex === 1 && sIdx <= 2) ||
                      (activeTurnIndex === 2 && sIdx === 3) ||
                      (activeTurnIndex === 3 && sIdx === 4);
                    return (
                      <div
                        key={src.filename}
                        className={`rounded-xl border p-3 transition-colors ${
                          isHighlighted
                            ? "border-primary/40 bg-primary/[0.06]"
                            : "border-border bg-background"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground truncate">
                            {src.filename}
                          </span>
                          <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                            {src.pages}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground leading-snug">
                          {src.finding}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Source Document Excerpt
                  </span>
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {DEMO_SOURCE_DOCUMENT.pageLabel}
                  </span>
                </div>

                <div className="rounded-xl border border-border bg-background p-4 shadow-xs space-y-3">
                  <p className="text-xs font-bold tracking-tight text-foreground">
                    {DEMO_SOURCE_DOCUMENT.heading}
                  </p>
                  {DEMO_SOURCE_DOCUMENT.paragraphs.map((para, pIdx) => {
                    const isHighlighted = pIdx === highlightedParagraphIndex;
                    return (
                      <p
                        key={pIdx}
                        className={`rounded-lg px-2.5 py-2 text-xs leading-relaxed transition-colors duration-300 ${
                          isHighlighted
                            ? "bg-primary/10 text-foreground ring-1 ring-primary/25 font-medium"
                            : "text-muted-foreground"
                        }`}
                      >
                        {para}
                      </p>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
              <span>
                {activeTab === "briefing"
                  ? "Every material figure & evidence gap is traceable"
                  : activeTab === "podcast"
                    ? "Highlighted passage = live source grounding"
                    : "100% word-for-word • Zero LLM rewriting"}
              </span>
            </div>
          </div>

          {/* Right: Playable Kokoro-82M Audio & Synchronized Transcript */}
          <div className="lg:col-span-7 p-5 sm:p-6 flex flex-col justify-between space-y-5 bg-card">
            {/* Compact Interactive Player Bar */}
            <div className="rounded-2xl border border-border bg-secondary/35 p-4 space-y-3">
              <div className="flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  data-testid="demo-play-btn"
                  aria-label={isPlaying ? "Pause sample audio" : "Play sample audio"}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/25 hover:bg-primary/90 transition-transform active:scale-95"
                >
                  {isPlaying ? (
                    <Pause className="h-5 w-5" />
                  ) : (
                    <Play className="h-5 w-5 ml-0.5" />
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {track.title}
                    </p>
                    <button
                      type="button"
                      onClick={cycleSpeed}
                      className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-semibold tabular-nums text-foreground hover:bg-secondary"
                    >
                      {playbackRate}x
                    </button>
                  </div>
                  <p className="truncate text-xs text-muted-foreground mt-0.5">
                    {track.subtitle}
                  </p>
                </div>

                {/* Live Equalizer Bars */}
                <div className="hidden sm:flex items-end gap-[3px] h-6 pr-1" aria-hidden="true">
                  {[0.4, 0.9, 0.6, 1, 0.5, 0.8].map((h, i) => (
                    <span
                      key={i}
                      className={`w-[3px] rounded-full bg-primary transition-all ${
                        isPlaying ? "animate-eq-bar" : "opacity-35"
                      }`}
                      style={{
                        height: `${Math.round(h * 22)}px`,
                        animationDelay: `${i * 0.12}s`,
                      }}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <input
                  type="range"
                  aria-label="Seek sample audio"
                  min={0}
                  max={duration || track.durationSec}
                  step={0.1}
                  value={Math.min(currentTime, duration || track.durationSec)}
                  onChange={(e) => seekTo(Number.parseFloat(e.target.value), false)}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border accent-primary"
                />
                <div className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
                  <span data-testid="demo-current-time">{formatDuration(currentTime)}</span>
                  <span>{formatDuration(duration || track.durationSec)}</span>
                </div>
              </div>
            </div>

            {/* Synchronized Clickable Dialogue Turns */}
            <div className="space-y-2.5 max-h-[250px] overflow-y-auto pr-1">
              {track.turns.map((turn, idx) => {
                const isActive = idx === activeTurnIndex;
                const isHostB = turn.speakerId === "host_b";

                return (
                  <button
                    key={turn.id}
                    type="button"
                    data-testid={`demo-turn-${idx}`}
                    onClick={() => seekTo(turn.startTimeSec, true)}
                    className={`w-full rounded-xl border p-3 text-left transition-all ${
                      isActive
                        ? "border-primary/50 bg-primary/[0.06] shadow-xs"
                        : "border-border/70 bg-background hover:bg-secondary/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isHostB ? "bg-slate-800 dark:bg-emerald-400" : "bg-primary"
                          }`}
                        />
                        <span className="text-foreground">{turn.speakerName}</span>
                        <span className="font-normal text-muted-foreground">
                          ({turn.voiceId})
                        </span>
                      </span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {formatDuration(turn.startTimeSec)}
                      </span>
                    </div>
                    <p className="text-xs sm:text-[13px] leading-relaxed text-foreground/90">
                      {turn.text}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-border/60 text-xs">
              <span className="text-muted-foreground">
                Real Kokoro-82M audio generated locally — click any line to jump.
              </span>
              <Link
                href="/app"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0"
              >
                Use your own file <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
