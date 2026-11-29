import React from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = {
  title: "Terms of Service — Hearloom",
  description:
    "Terms of Service, neutral technical intermediary disclosures, content responsibility, and limitation of liability for Hearloom.",
};

export default function TermsOfServicePage() {
  return (
    <div className="container max-w-4xl py-14 space-y-8">
      <div className="space-y-3 border-b border-border pb-6">
        <Badge variant="outline">Legal Agreement & Intermediary Disclosures</Badge>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
          Terms of Service
        </h1>
        <p className="text-sm text-muted-foreground">
          Last Updated & Effective Date: November 29, 2026
        </p>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Please read these Terms of Service (&ldquo;Terms&rdquo;) carefully before using Hearloom
          (&ldquo;Hearloom,&rdquo; &ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;the Service&rdquo;). By uploading, pasting, or
          submitting any document or text, or by generating or downloading audio through the
          Service, you agree to be legally bound by these Terms and our{" "}
          <Link href="/privacy" className="text-primary underline underline-offset-4">
            Privacy Policy
          </Link>
          .
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            1. Neutral Technical Intermediary & Automated Format-Conversion Conduit
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            Hearloom is a passive, automated technical utility that converts user-supplied
            text-bearing files into private audio files solely at the instantaneous direction of
            the submitting user. Hearloom functions strictly as a neutral technological conduit
            and intermediary—analogous to a document reader, optical character recognition (OCR)
            scanner, or file-format transcoder.
          </p>
          <p>
            <strong>No Endorsement, Adoption, or Editorial Control:</strong> Hearloom does not
            select, initiate, author, curate, pre-screen, verify, endorse, or adopt any
            documents, passages, opinions, theories, practices, or claims submitted by users or
            reflected in resulting audio outputs. The existence of an audio file generated
            through Hearloom never implies that Hearloom approves of, agrees with, or stands
            behind the underlying source material.
          </p>
          <p>
            <strong>No Public Hosting or Distribution:</strong> Hearloom is a private
            single-user processing workspace, not a public publishing network or podcast
            directory. Generated audio is returned exclusively to the user session that
            initiated the conversion and is automatically purged from temporary storage.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            2. Sole User Responsibility & Lawful Use Representations
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            You are solely and exclusively responsible for all files, images, pasted text,
            prompts, and script edits (&ldquo;User Material&rdquo;) that you submit to the Service, as
            well as for how you use, store, or share any downloaded MP3 files.
          </p>
          <p>By submitting User Material to Hearloom, you represent and warrant that:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              You own the User Material or possess all necessary rights, licenses, permissions,
              or lawful exceptions (such as personal accessibility or authorized research use)
              to process the User Material into private audio;
            </li>
            <li>
              Your submission and use of the resulting audio do not infringe any copyright,
              trademark, trade secret, privacy right, or publicity right of any third party;
            </li>
            <li>
              You will <strong>not</strong> use the Service to process, generate, or distribute
              anything unlawful under applicable federal, state, local, or international law,
              including without limitation child sexual abuse material (CSAM), credible threats
              of violence or terrorism, unlawful harassment, non-consensual intimate content,
              actionable defamation, fraud, or malicious code; and
            </li>
            <li>
              You will comply with the acceptable-use requirements of any third-party cloud,
              speech, or inference provider that you or the platform connect to process your
              requests.
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            3. No Medical, Health, Legal, Financial, or Professional Advice
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            Users may submit documents spanning academic papers, internet subcultures,
            aesthetic/fitness theories, clinical trials, legal filings, or financial analyses.{" "}
            <strong>
              Nothing read aloud in Verbatim Mode or discussed in Podcast Mode constitutes
              medical, surgical, cosmetic, mental-health, nutritional, legal, financial, or
              other licensed professional advice.
            </strong>
          </p>
          <p>
            Hearloom expressly disclaims any responsibility or liability for any physical,
            psychological, financial, or legal harm, injury, or loss resulting from your
            reliance on—or experimentation with—claims, techniques, or practices described in
            User Material or summarized in AI-generated podcast scripts. Always consult a
            qualified licensed professional before acting on health, medical, legal, or
            financial information.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            4. Verbatim Reading vs. AI Podcast Adaptation Disclaimers
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            <strong>Mode 1 (Verbatim Document Reading):</strong> Performs deterministic
            extraction, OCR (where needed), and text-to-speech synthesis without an LLM.
            Extraction and pronunciation accuracy depend on document formatting, scan quality,
            and synthetic voice phonemization; Hearloom does not warrant error-free OCR or
            pronunciation.
          </p>
          <p>
            <strong>Mode 2 (AI Podcast Adaptation):</strong> Uses automated large language
            models to produce an abridged conversational adaptation. AI models are probabilistic
            and may oversimplify, misinterpret, hallucinate, or omit critical qualifications or
            warnings from your source material—or decline certain topics based on the underlying
            model&apos;s own safety weights. You are required to review the generated script prior to
            audio synthesis and must always verify critical facts against your original source
            document.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            5. Disclaimer of Warranties (&ldquo;AS IS&rdquo;) & Limitation of Liability
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p className="uppercase text-xs leading-relaxed">
            THE SERVICE AND ALL GENERATED SCRIPTS AND AUDIO OUTPUTS ARE PROVIDED STRICTLY
            &ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE,&rdquo; WITHOUT WARRANTIES OF ANY KIND, EXPRESS, IMPLIED, OR
            STATUTORY, INCLUDING WITHOUT LIMITATION IMPLIED WARRANTIES OF MERCHANTABILITY,
            FITNESS FOR A PARTICULAR PURPOSE, ACCURACY, NON-INFRINGEMENT, OR UNINTERRUPTED
            AVAILABILITY.
          </p>
          <p className="uppercase text-xs leading-relaxed">
            TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL HEARLOOM, ITS
            FOUNDERS, DEVELOPERS, OPERATORS, AFFILIATES, OR INFRASTRUCTURE PROVIDERS BE LIABLE
            FOR ANY INDIRECT, INCIDENTAL, CONSEQUENTIAL, SPECIAL, EXEMPLARY, OR PUNITIVE
            DAMAGES, OR FOR ANY LOSS OF DATA, PROFITS, GOODWILL, OR PERSONAL INJURY ARISING OUT
            OF OR RELATING TO USER MATERIAL, GENERATED AUDIO, OR YOUR USE OF THE SERVICE,
            WHETHER BASED ON WARRANTY, CONTRACT, TORT (INCLUDING NEGLIGENCE), STRICT LIABILITY,
            OR ANY OTHER LEGAL THEORY, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGES. OUR
            TOTAL AGGREGATE LIABILITY FOR ALL CLAIMS RELATING TO THE SERVICE SHALL NOT EXCEED
            FIFTY U.S. DOLLARS ($50.00) OR THE AMOUNT PAID BY YOU TO HEARLOOM IN THE TWELVE (12)
            MONTHS PRECEDING THE CLAIM, WHICHEVER IS GREATER.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">6. Indemnification</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            You agree to defend, indemnify, and hold harmless Hearloom and its founders,
            officers, developers, contractors, and affiliates from and against any and all
            claims, demands, actions, investigations, liabilities, damages, judgments, fines,
            settlements, losses, and reasonable attorneys&apos; fees arising out of or connected
            with: (a) any User Material you submit or process through the Service; (b) your
            distribution or use of any generated script or audio file; (c) your violation of
            these Terms; or (d) your violation of any applicable law or third-party right.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            7. Ephemeral Storage, Service Limits & Modifications
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
          <p>
            Temporary project files and generated MP3s are automatically deleted after their
            configured retention window. Hearloom is not an archival backup service; download
            your MP3 files promptly if you wish to retain them. We reserve the right to modify
            usage limits, supported formats, or these Terms at any time by posting updated Terms
            on this page.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
