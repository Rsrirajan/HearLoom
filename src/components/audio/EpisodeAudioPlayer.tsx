"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDuration } from "@/lib/utils";
import type { AssembledChapterTimestamp } from "@/lib/audio/assembler";

interface EpisodeAudioPlayerProps {
  src: string;
  downloadUrl: string;
  title: string;
  subtitle?: string;
  mode: "verbatim" | "podcast" | "briefing";
  initialDurationSec?: number;
  chapters: AssembledChapterTimestamp[];
  seekToTimeRequest?: { timeSec: number; nonce: number } | null;
  onTimeUpdate?: (currentTimeSec: number) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export function EpisodeAudioPlayer({
  src,
  downloadUrl,
  title,
  subtitle,
  mode,
  initialDurationSec = 0,
  chapters,
  seekToTimeRequest,
  onTimeUpdate,
}: EpisodeAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialDurationSec);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isMuted, setIsMuted] = useState(false);

  const activeChapterIndex = useMemo(() => {
    if (chapters.length === 0) return -1;
    for (let i = chapters.length - 1; i >= 0; i -= 1) {
      if (currentTime >= chapters[i].startTimeSec - 0.15) {
        return i;
      }
    }
    return 0;
  }, [chapters, currentTime]);

  const activeChapter = activeChapterIndex >= 0 ? chapters[activeChapterIndex] : null;

  const seekTo = useCallback(
    (targetSec: number, autoPlay = false) => {
      const el = audioRef.current;
      if (!el) return;
      const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(targetSec, maxDur) : targetSec);
      el.currentTime = clamped;
      setCurrentTime(clamped);
      onTimeUpdate?.(clamped);
      if (autoPlay && el.paused) {
        void el.play().catch(() => undefined);
      }
    },
    [duration, onTimeUpdate]
  );

  // Respond to external chapter/transcript click-to-seek requests
  useEffect(() => {
    if (!seekToTimeRequest) return;
    seekTo(seekToTimeRequest.timeSec, true);
  }, [seekToTimeRequest, seekTo]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  }, []);

  const skipRelative = useCallback(
    (deltaSec: number) => {
      const el = audioRef.current;
      if (!el) return;
      seekTo(el.currentTime + deltaSec);
    },
    [seekTo]
  );

  const jumpChapter = useCallback(
    (direction: -1 | 1) => {
      if (chapters.length === 0) return;
      const curIdx = Math.max(0, activeChapterIndex);
      if (direction === -1) {
        // If >3s into current chapter, restart current chapter; otherwise go to previous
        if (currentTime - chapters[curIdx].startTimeSec > 3 && curIdx >= 0) {
          seekTo(chapters[curIdx].startTimeSec, isPlaying);
        } else {
          const prev = Math.max(0, curIdx - 1);
          seekTo(chapters[prev].startTimeSec, isPlaying);
        }
      } else {
        const next = Math.min(chapters.length - 1, curIdx + 1);
        seekTo(chapters[next].startTimeSec, isPlaying);
      }
    },
    [activeChapterIndex, chapters, currentTime, isPlaying, seekTo]
  );

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const nextRate = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    if (audioRef.current) {
      audioRef.current.muted = next;
    }
  };

  // Operating-system Media Session API integration for mobile & desktop media keys
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist:
          mode === "verbatim"
            ? "Hearloom Verbatim Reader"
            : mode === "briefing"
              ? "Hearloom Research Briefing"
              : "Hearloom AI Podcast",
        album: activeChapter?.title || subtitle || "Hearloom Audio Queue",
        artwork: [
          {
            src: "/hearloom-logo.png",
            sizes: "512x512",
            type: "image/png",
          },
        ],
      });

      navigator.mediaSession.setActionHandler("play", () => {
        void audioRef.current?.play().catch(() => undefined);
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        audioRef.current?.pause();
      });
      navigator.mediaSession.setActionHandler("seekbackward", (details) => {
        skipRelative(-(details.seekOffset ?? 15));
      });
      navigator.mediaSession.setActionHandler("seekforward", (details) => {
        skipRelative(details.seekOffset ?? 15);
      });
      navigator.mediaSession.setActionHandler("seekto", (details) => {
        if (typeof details.seekTime === "number") {
          seekTo(details.seekTime);
        }
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => jumpChapter(-1));
      navigator.mediaSession.setActionHandler("nexttrack", () => jumpChapter(1));
    } catch {
      // Ignore partial browser MediaSession support
    }
  }, [title, subtitle, mode, activeChapter, jumpChapter, seekTo, skipRelative]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
      if (duration > 0 && "setPositionState" in navigator.mediaSession) {
        navigator.mediaSession.setPositionState({
          duration: Math.max(duration, currentTime),
          playbackRate,
          position: Math.min(currentTime, Math.max(duration, currentTime)),
        });
      }
    } catch {
      // Ignore position state edge cases
    }
  }, [isPlaying, currentTime, duration, playbackRate]);

  const effectiveDuration = duration > 0 ? duration : initialDurationSec;

  return (
    <div
      data-testid="episode-audio-player"
      className="rounded-2xl border border-primary/25 bg-card/95 p-4 sm:p-5 shadow-lg backdrop-blur-md"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          e.currentTarget.playbackRate = playbackRate;
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          onTimeUpdate?.(t);
        }}
      />

      <div className="flex flex-col gap-3.5">
        {/* Title & Chapter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Badge variant={mode === "verbatim" ? "success" : "default"}>
                {mode === "verbatim"
                  ? "Verbatim Source Audio"
                  : mode === "briefing"
                    ? "Research Briefing"
                    : "Podcast Episode"}
              </Badge>
              {activeChapter && (
                <span className="truncate text-xs text-muted-foreground">
                  Chapter {activeChapterIndex + 1}/{chapters.length}:{" "}
                  <strong className="font-medium text-foreground">{activeChapter.title}</strong>
                </span>
              )}
            </div>
            <h4 className="mt-1 truncate text-sm sm:text-base font-semibold text-foreground">
              {title}
            </h4>
          </div>

          <Button asChild variant="outline" size="sm" className="shrink-0">
            <a href={downloadUrl} download data-testid="download-mp3-btn">
              <Download className="h-3.5 w-3.5" />
              Download MP3
            </a>
          </Button>
        </div>

        {/* Scrubbing Bar */}
        <div className="space-y-1.5">
          <input
            type="range"
            aria-label="Seek audio position"
            min={0}
            max={effectiveDuration > 0 ? effectiveDuration : 100}
            step={0.1}
            value={Math.min(currentTime, effectiveDuration > 0 ? effectiveDuration : 100)}
            onChange={(e) => seekTo(Number.parseFloat(e.target.value))}
            className="h-2 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary"
          />
          <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
            <span data-testid="player-current-time">{formatDuration(currentTime)}</span>
            <span data-testid="player-total-duration">{formatDuration(effectiveDuration)}</span>
          </div>
        </div>

        {/* Playback Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={cycleSpeed}
              aria-label="Change playback speed"
              data-testid="playback-speed-btn"
              className="tabular-nums font-semibold min-w-[56px]"
            >
              {playbackRate}x
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleMute}
              aria-label={isMuted ? "Unmute" : "Mute"}
            >
              {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </Button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={chapters.length <= 1}
              onClick={() => jumpChapter(-1)}
              title="Previous chapter"
              aria-label="Previous chapter"
            >
              <SkipBack className="h-4 w-4" />
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => skipRelative(-15)}
              title="Back 15 seconds"
              aria-label="Back 15 seconds"
              data-testid="skip-back-15-btn"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="text-xs">15s</span>
            </Button>

            <Button
              type="button"
              size="lg"
              onClick={togglePlay}
              aria-label={isPlaying ? "Pause episode" : "Play episode"}
              data-testid="play-pause-btn"
              className="h-11 w-11 rounded-full p-0 shadow-md"
            >
              {isPlaying ? (
                <Pause className="h-5 w-5" />
              ) : (
                <Play className="h-5 w-5 ml-0.5" />
              )}
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => skipRelative(15)}
              title="Forward 15 seconds"
              aria-label="Forward 15 seconds"
              data-testid="skip-forward-15-btn"
            >
              <span className="text-xs">15s</span>
              <RotateCw className="h-3.5 w-3.5" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={chapters.length <= 1}
              onClick={() => jumpChapter(1)}
              title="Next chapter"
              aria-label="Next chapter"
            >
              <SkipForward className="h-4 w-4" />
            </Button>
          </div>

          <div className="hidden sm:block text-xs text-muted-foreground">
            OS Media Controls Ready
          </div>
        </div>
      </div>
    </div>
  );
}
