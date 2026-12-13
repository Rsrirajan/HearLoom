import React from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = {
  title: "Privacy Policy — Hearloom",
  description:
    "How Hearloom handles ephemeral document processing, automatic temporary file deletion, and local vs. external AI infrastructure.",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="container max-w-4xl py-14 space-y-8">
      <div className="space-y-3 border-b border-border pb-6">
        <Badge variant="outline">Privacy & Ephemeral Data Handling</Badge>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
          Privacy Policy
        </h1>
        <p className="text-sm text-muted-foreground">
          Last Updated & Effective Date: November 29, 2026
        </p>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Hearloom is engineered around ephemeral, privacy-preserving document processing. This
          Privacy Policy explains what information is processed when you use Hearloom, how
          temporary files are handled, and when external inference or speech
          services may receive text chunks. See also our{" "}
          <Link href="/terms" className="text-primary underline underline-offset-4">
            Terms of Service
          </Link>
          .
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            1. Zero Registration & Ephemeral Workspace Lifecycle
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            <strong>No Account Required:</strong> Hearloom does not require you to create an
            account, provide your name or email address, or set up a profile to use the MVP.
          </p>
          <p>
            <strong>No Permanent Document Storage:</strong> Uploaded documents, extracted text,
            podcast scripts, and generated MP3 audio files are written solely to an isolated
            temporary workspace directory (<code>TEMP_STORAGE_DIR</code>) tied to a random
            session identifier stored in your browser&apos;s <code>sessionStorage</code>.
          </p>
          <p>
            <strong>Temporary Storage & Deletion:</strong> The application checks for expired
            project directories during requests after the configured retention window (default:
            60 minutes via <code>TEMP_FILE_TTL_MINUTES</code>). On serverless hosting, storage
            is instance-local and cleanup timing is not guaranteed. Click{" "}
            <strong>Delete Temp Data</strong> in the Studio to request immediate removal of your
            active workspace on the serving instance. Do not treat this storage as an archive.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            2. How Text Is Processed Across Modes & Voice Engines
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            Hearloom acts strictly as a passive processing conduit for your session and never
            sells, mines, or trains models on your documents:
          </p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong>Document Extraction & OCR:</strong> Runs deterministically on the
              application server using PDF.js, Mammoth, SheetJS, and Tesseract OCR (plus
              optional self-hosted Apache Tika if configured).
            </li>
            <li>
              <strong>Verbatim Mode (Zero LLM):</strong> Never sends your document text to any
              large language model.
            </li>
            <li>
              <strong>Speech Synthesis Voices:</strong>
              <ul className="list-circle pl-5 mt-1 space-y-1">
                <li>
                  <em>Kokoro-82M Voices:</em> Synthesized 100% on Hearloom&apos;s dedicated FastAPI
                  speech server using open-weight Apache-2.0 weights—zero third-party TTS API
                  calls.
                </li>
                <li>
                  <em>Human Conversational Neural Voices (Optional):</em> When you select an{" "}
                  <code>Ultra-Natural</code> conversational neural voice (<code>edge:*</code>),
                  text segments are transmitted over HTTPS to Microsoft&apos;s neural speech
                  endpoint solely to stream back transient synthesized audio. Select any
                  Kokoro-82M voice whenever you want strictly offline/self-hosted synthesis.
                </li>
              </ul>
            </li>
            <li>
              <strong>Podcast Mode LLM Provider:</strong> When you click{" "}
              <em>Generate Podcast Script</em>, extracted text is sent to the configured{" "}
              <code>LLM_BASE_URL</code>. When connected to local Ollama on your own machine,
              text never leaves your device. When connected to a hosted API provider (such as
              OpenAI, Groq, OpenRouter, or Together), that external provider processes the text
              under its respective API data-privacy terms.
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            3. Redacted Server Logging & Credential Protection
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            Hearloom uses a privacy-redacting server logger designed never to write full
            document contents or API keys (<code>LLM_API_KEY</code>) to application logs. Only
            operational metadata (such as HTTP status codes, character counts, voice IDs, and
            processing durations) is logged for reliability and rate-limit enforcement.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">4. Browser Storage & Zero Ad Tracking</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            Hearloom does not use third-party advertising trackers or cross-site marketing
            cookies. We use browser <code>localStorage</code> solely to remember your light/dark
            theme preference and <code>sessionStorage</code> to hold your temporary project ID
            while your browser tab remains open.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
