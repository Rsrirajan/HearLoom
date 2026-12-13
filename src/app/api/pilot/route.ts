import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  createPilotSignup,
  getPilotPaymentUrl,
  isPilotSignupAvailable,
  listPilotSignups,
  PILOT_OFFER,
  PilotSignupSchema,
} from "@/lib/pilot/pilotStore";

export const dynamic = "force-dynamic";

export async function GET() {
  const existing = await listPilotSignups();
  return NextResponse.json({
    offer: PILOT_OFFER,
    stripeCheckoutConfigured: Boolean(getPilotPaymentUrl()),
    signupAvailable: isPilotSignupAvailable(),
    paymentUrl: isPilotSignupAvailable() ? getPilotPaymentUrl() : null,
    signupCount: existing.length,
  });
}

export async function POST(req: NextRequest) {
  try {
    if (!isPilotSignupAvailable()) {
      return NextResponse.json({ error: "Pilot signup is temporarily unavailable. Please check back soon." }, { status: 503 });
    }
    const body = await req.json().catch(() => null);
    const parsed = PilotSignupSchema.parse(body);
    const { record, paymentUrl } = await createPilotSignup(parsed);

    return NextResponse.json(
      {
        signup: {
          id: record.id,
          name: record.name,
          roleOrFirm: record.roleOrFirm,
          status: record.status,
          createdAt: record.createdAt,
        },
        offer: PILOT_OFFER,
        paymentUrl,
        nextStepMessage: paymentUrl
          ? "Pilot request recorded. Complete the $49 Stripe pilot link to activate manual onboarding."
          : "Pilot request recorded for manual activation. Your Stripe checkout URL is not configured on this server (PILOT_STRIPE_PAYMENT_URL).",
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          error: err.issues[0]?.message || "Invalid pilot signup details.",
          issues: err.issues,
        },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save pilot signup." },
      { status: 500 }
    );
  }
}
