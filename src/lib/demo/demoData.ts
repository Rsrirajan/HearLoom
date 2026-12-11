// Auto-generated real Kokoro-82M sample audio metadata for the interactive landing page demo.

export interface DemoTranscriptTurn {
  id: string;
  speakerId: string;
  speakerName: string;
  voiceId: string;
  text: string;
  startTimeSec: number;
  endTimeSec: number;
}

export const DEMO_SOURCE_DOCUMENT = {
  "filename": "Grid_Storage_Report_2025.pdf",
  "pageLabel": "Page 4 of 28",
  "heading": "Section 2.1 — Utility-Scale Battery Cost Curve",
  "paragraphs": [
    "Between 2015 and 2025, utility-scale lithium iron phosphate battery pack prices declined by 89 percent, reaching 115 dollars per kilowatt-hour across North American deployments.",
    "However, regional grid operators report that interconnection permitting queues still average 46 months, creating a widening gap between hardware readiness and live grid capacity.",
    "Measured round-trip AC efficiency across cold-climate substations averaged 87.4 percent with zero unplanned thermal shutdowns during winter peak demand."
  ]
} as const;

export const DEMO_BRIEFING_SOURCES = [
  {
    filename: "FERC-2025-Interconnection-Queue.pdf",
    pages: "pp. 4–6",
    finding: "Median wait 4.2 yrs · 2,600 GW active · 19% historical completion rate.",
  },
  {
    filename: "PJM-Capacity-Auction-Brief.pdf",
    pages: "pp. 11–12",
    finding: "Clearing price climbed to $269.92/MW-day for 2025/2026 delivery.",
  },
  {
    filename: "DOE-Commercial-Liftoff-Grid.pdf",
    pages: "pp. 18–20",
    finding: "Dynamic line ratings unlocked 15–35% corridor throughput within 12 months.",
  },
  {
    filename: "EPRI-DataCenter-Flexibility.docx",
    pages: "pp. 3–5",
    finding: "Caveat: <12% of utility filings specify enforceable curtailment SLAs.",
  },
  {
    filename: "EIA-Regional-Load-Appendix.xlsx",
    pages: "p. 2",
    finding: "Transformer lead times 110–160 wks · Municipal permitting missing from dataset.",
  },
] as const;

export const DEMO_TRACKS = {
  briefing: {
    id: "briefing",
    title: "Q4 Industrial Grid & Edge Compute Advisory Brief",
    subtitle: "Research Briefing • 5 Cited Sources • Single Narrator (Andrew)",
    audioUrl: "/demo/briefing-demo.mp3",
    durationSec: 118.08,
    turns: [
      {
        id: "brief-1",
        speakerId: "narrator",
        speakerName: "Executive Summary",
        voiceId: "edge:en-US-AndrewMultilingualNeural",
        text: "Welcome to your Hearloom Research Briefing across five grid and compute infrastructure sources. Across FERC, PJM, DOE, EPRI, and EIA filings, transmission bottlenecks—not generation cost—now dictate enterprise deployment timelines, though standardized flexibility data remains incomplete.",
        startTimeSec: 0,
        endTimeSec: 22.13,
      },
      {
        id: "brief-2",
        speakerId: "narrator",
        speakerName: "Key Findings (With Numbers & Citations)",
        voiceId: "edge:en-US-AndrewMultilingualNeural",
        text: "First, FERC's 2025 interconnection queue report, pages 4 to 6, shows median grid wait times reaching 4.2 years, with 2,600 gigawatts active and only a 19 percent historical completion rate. Meanwhile, PJM capacity prices climbed to 269 dollars and 92 cents per megawatt-day on pages 11 to 12. On the mitigation side, DOE commercial liftoff data on pages 18 to 20 indicates dynamic line ratings unlocked 15 to 35 percent additional corridor capacity within 12 months.",
        startTimeSec: 22.58,
        endTimeSec: 61.53,
      },
      {
        id: "brief-3",
        speakerId: "narrator",
        speakerName: "Implications & Counterarguments",
        voiceId: "edge:en-US-AndrewMultilingualNeural",
        text: "For advisory recommendations, securing existing transmission headroom beats speculative greenfield builds over the next 24 months. However, EPRI's flexibility study, pages 3 to 5, raises a direct counterargument: fewer than 12 percent of utility tariff filings contain enforceable curtailment SLAs, and co-located gas bridging increases 2030 emissions exposure.",
        startTimeSec: 61.98,
        endTimeSec: 88.48,
      },
      {
        id: "brief-4",
        speakerId: "narrator",
        speakerName: "Missing Evidence & Source References",
        voiceId: "edge:en-US-AndrewMultilingualNeural",
        text: "Two evidence gaps require disclosure before client sign-off: municipal permitting variance is missing from the EIA appendix on page 2, while transformer lead times remain 110 to 160 weeks. Sources cited: FERC Queue Report pages 4 to 6, PJM Auction Brief pages 11 to 12, DOE Liftoff pages 18 to 20, EPRI Flexibility pages 3 to 5, and EIA Appendix page 2.",
        startTimeSec: 88.93,
        endTimeSec: 118.02,
      },
    ] as DemoTranscriptTurn[],
  },
  podcast: {
    id: "podcast",
    title: "The 89% Battery Paradox",
    subtitle: "2-Host AI Podcast • Ava & Andrew (Human Conversational)",
    audioUrl: "/demo/podcast-demo.mp3",
    durationSec: 48.65,
    turns: [
  {
    "id": "pod-1",
    "speakerId": "host_a",
    "speakerName": "Ava",
    "voiceId": "edge:en-US-AvaMultilingualNeural",
    "text": "Wait — did you see page four of this energy report? Utility-scale battery prices dropped 89 percent in a single decade, all the way down to 115 dollars per kilowatt-hour!",
    "startTimeSec": 0,
    "endTimeSec": 12.17
  },
  {
    "id": "pod-2",
    "speakerId": "host_b",
    "speakerName": "Andrew",
    "voiceId": "edge:en-US-AndrewMultilingualNeural",
    "text": "That hardware curve is genuinely wild, Ava. But look at the very next paragraph — it flips the whole story. Even with dirt-cheap batteries, grid permitting queues still average 46 months.",
    "startTimeSec": 12.51,
    "endTimeSec": 25.44
  },
  {
    "id": "pod-3",
    "speakerId": "host_a",
    "speakerName": "Ava",
    "voiceId": "edge:en-US-AvaMultilingualNeural",
    "text": "Almost four full years just waiting to plug in? And did you catch the winter test data too — 87.4 percent round-trip efficiency in freezing climates, with zero thermal shutdowns.",
    "startTimeSec": 25.78,
    "endTimeSec": 37.81
  },
  {
    "id": "pod-4",
    "speakerId": "host_b",
    "speakerName": "Andrew",
    "voiceId": "edge:en-US-AndrewMultilingualNeural",
    "text": "Exactly. So the big takeaway is crystal clear: battery physics and cost are already solved — policy and grid interconnection are now the real bottleneck.",
    "startTimeSec": 38.15,
    "endTimeSec": 48.59
  }
] as DemoTranscriptTurn[],
  },
  verbatim: {
    id: "verbatim",
    title: "Grid_Storage_Report_2025.pdf (Word-for-Word)",
    subtitle: "Verbatim Reader • Zero LLM • Human Conversational",
    audioUrl: "/demo/verbatim-demo.mp3",
    durationSec: 37.73,
    turns: [
  {
    "id": "verb-1",
    "speakerId": "narrator",
    "speakerName": "Verbatim Reader",
    "voiceId": "edge:en-US-AndrewMultilingualNeural",
    "text": "Between 2015 and 2025, utility-scale lithium iron phosphate battery pack prices declined by 89 percent, reaching 115 dollars per kilowatt-hour across North American deployments.",
    "startTimeSec": 0,
    "endTimeSec": 13.7
  },
  {
    "id": "verb-2",
    "speakerId": "narrator",
    "speakerName": "Verbatim Reader",
    "voiceId": "edge:en-US-AndrewMultilingualNeural",
    "text": "However, regional grid operators report that interconnection permitting queues still average 46 months, creating a widening gap between hardware readiness and live grid capacity.",
    "startTimeSec": 13.98,
    "endTimeSec": 25.82
  },
  {
    "id": "verb-3",
    "speakerId": "narrator",
    "speakerName": "Verbatim Reader",
    "voiceId": "edge:en-US-AndrewMultilingualNeural",
    "text": "Measured round-trip AC efficiency across cold-climate substations averaged 87.4 percent with zero unplanned thermal shutdowns during winter peak demand.",
    "startTimeSec": 26.1,
    "endTimeSec": 37.67
  }
] as DemoTranscriptTurn[],
  },
} as const;
