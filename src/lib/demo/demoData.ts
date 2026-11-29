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

export const DEMO_TRACKS = {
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
