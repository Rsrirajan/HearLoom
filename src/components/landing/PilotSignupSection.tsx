"use client";

import React, { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, ExternalLink, Loader2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface PilotOfferInfo {
  priceUsd: number;
  billingLabel: string;
  briefingsPerMonth: number;
  maxSourcesPerBriefing: number;
  maxDurationMinutes: number;
  targetSegment: string;
}

export function PilotSignupSection() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleOrFirm, setRoleOrFirm] = useState("");
  const [researchFocus, setResearchFocus] = useState("");
  const [sampleTopicPreference, setSampleTopicPreference] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [offer, setOffer] = useState<PilotOfferInfo>({
    priceUsd: 49,
    billingLabel: "First-month pilot",
    briefingsPerMonth: 4,
    maxSourcesPerBriefing: 5,
    maxDurationMinutes: 15,
    targetSegment: "Independent consultants & boutique advisory firms",
  });

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    id: string;
    paymentUrl: string | null;
    nextStepMessage: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/pilot", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.offer) setOffer(data.offer);
        if (data?.paymentUrl) setPaymentUrl(data.paymentUrl);
      })
      .catch(() => undefined);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          roleOrFirm,
          researchFocus,
          sampleTopicPreference: sampleTopicPreference || undefined,
          acknowledgedThirdPartyProcessing: acknowledged,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Unable to submit pilot signup.");
      }

      setSubmittedResult({
        id: payload.signup.id,
        paymentUrl: payload.paymentUrl ?? paymentUrl,
        nextStepMessage: payload.nextStepMessage,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to submit pilot request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="pilot"
      data-testid="pilot-signup-section"
      className="py-20 sm:py-24 border-y border-border/70 bg-secondary/25"
    >
      <div className="container max-w-5xl">
        <div className="grid gap-8 lg:grid-cols-12 items-start">
          {/* Offer Summary */}
          <div className="lg:col-span-5 space-y-5">
            <Badge variant="default" className="rounded-full px-3 py-1">
              Consultant &amp; Advisory Pilot
            </Badge>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
              4 custom research briefings for ${offer.priceUsd}/mo
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Built for {offer.targetSegment.toLowerCase()}. Send your backlog of PDFs, industry
              filings, or client memos and get structured, source-cited 10–15 minute briefings with
              transcripts and downloadable MP3s.
            </p>

            <div className="rounded-2xl border border-border bg-card p-5 space-y-3 shadow-xs">
              <div className="flex items-baseline justify-between border-b border-border/70 pb-3">
                <span className="text-sm font-semibold text-foreground">{offer.billingLabel}</span>
                <span className="text-3xl font-bold text-foreground">
                  ${offer.priceUsd}
                  <span className="text-xs font-normal text-muted-foreground"> / first mo</span>
                </span>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-muted-foreground">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>{offer.briefingsPerMonth} custom research briefings per month</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Up to {offer.maxSourcesPerBriefing} source documents per briefing</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Up to {offer.maxDurationMinutes} min single-narrator MP3 + cited script</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Manual onboarding activation — no subscription lock-in</span>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950 flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                <strong>Pilot Data Notice:</strong> Use public or client-approved documents for pilot
                runs. Uploaded text may be sent to configured third-party AI/speech services and is
                auto-deleted under temporary retention settings.
              </span>
            </div>
          </div>

          {/* Simple Pilot Request / Checkout Card */}
          <div className="lg:col-span-7 rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-sm">
            {submittedResult ? (
              <div data-testid="pilot-signup-confirmation" className="space-y-4">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h3 className="text-xl font-bold text-foreground">Pilot Request Recorded</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {submittedResult.nextStepMessage}
                </p>
                <p className="text-xs font-mono text-muted-foreground">
                  Reference ID: {submittedResult.id}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  {submittedResult.paymentUrl && (
                    <Button asChild size="lg" className="rounded-full">
                      <a
                        href={submittedResult.paymentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Complete ${offer.priceUsd} Stripe Pilot Link
                        <ExternalLink className="h-4 w-4 ml-1.5" />
                      </a>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSubmittedResult(null);
                      setName("");
                      setEmail("");
                      setRoleOrFirm("");
                      setResearchFocus("");
                    }}
                  >
                    Submit Another Request
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4" data-testid="pilot-signup-form">
                <div className="space-y-1">
                  <h3 className="text-lg font-bold text-foreground">
                    Request Pilot Access (${offer.priceUsd} First Month)
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Tell us your advisory focus. After submitting, proceed to the Stripe pilot link
                    or manual activation.
                  </p>
                </div>

                {errorMsg && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {errorMsg}
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Full Name</label>
                    <Input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Jordan Patel"
                      data-testid="pilot-name-input"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Work Email</label>
                    <Input
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="jordan@pateladvisory.com"
                      data-testid="pilot-email-input"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Role or Firm</label>
                    <Input
                      required
                      value={roleOrFirm}
                      onChange={(e) => setRoleOrFirm(e.target.value)}
                      placeholder="Independent Operations Consultant"
                      data-testid="pilot-firm-input"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">
                      Optional 3-Min Sample Topic
                    </label>
                    <Input
                      value={sampleTopicPreference}
                      onChange={(e) => setSampleTopicPreference(e.target.value)}
                      placeholder="e.g. Grid CapEx or Enterprise AI Adoption"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    What research backlog do you read regularly?
                  </label>
                  <Textarea
                    required
                    rows={3}
                    value={researchFocus}
                    onChange={(e) => setResearchFocus(e.target.value)}
                    placeholder="e.g., Weekly utility filings, vendor benchmarks, and 40-page analyst PDFs before client workshops."
                    data-testid="pilot-focus-input"
                  />
                </div>

                <label className="flex items-start gap-2.5 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)}
                    data-testid="pilot-ack-checkbox"
                    className="mt-0.5 rounded border-input accent-primary"
                  />
                  <span>
                    I understand this pilot uses public or authorized documents, discloses external AI
                    processing where enabled, and activates manually upon confirmation.
                  </span>
                </label>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="submit"
                    size="lg"
                    disabled={submitting}
                    data-testid="pilot-submit-btn"
                    className="rounded-full px-6 font-semibold"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        Recording Pilot Request...
                      </>
                    ) : (
                      <>
                        Reserve ${offer.priceUsd} Pilot Slot
                        <ArrowRight className="h-4 w-4 ml-1.5" />
                      </>
                    )}
                  </Button>

                  {paymentUrl && (
                    <a
                      href={paymentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
                    >
                      Direct Stripe Checkout <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
