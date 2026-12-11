import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { z } from "zod";
import { getAppConfig } from "@/lib/config";

export const PILOT_OFFER = {
  priceUsd: 49,
  billingLabel: "First-month pilot",
  briefingsPerMonth: 4,
  maxSourcesPerBriefing: 5,
  maxDurationMinutes: 15,
  targetSegment: "Independent consultants & boutique advisory firms",
} as const;

export const PilotSignupSchema = z.object({
  name: z.string().trim().min(2, "Name is required (at least 2 characters).").max(120),
  email: z.string().trim().email("Enter a valid work email address.").max(180),
  roleOrFirm: z.string().trim().min(2, "Firm or advisory role is required.").max(160),
  researchFocus: z.string().trim().min(4, "Briefly describe your research topic or backlog.").max(400),
  sampleTopicPreference: z.string().trim().max(240).optional(),
  acknowledgedThirdPartyProcessing: z.literal(true, {
    errorMap: () => ({
      message: "Please confirm you understand pilot processing and temporary retention terms.",
    }),
  }),
});

export type PilotSignupInput = z.infer<typeof PilotSignupSchema>;

export interface PilotSignupRecord extends PilotSignupInput {
  id: string;
  createdAt: string;
  status: "pending_activation" | "checkout_started";
}

function getPilotStorePath(): string {
  return path.join(getAppConfig().tempStorageDir, "pilot-signups.json");
}

export function getPilotPaymentUrl(): string | null {
  const url = process.env.PILOT_STRIPE_PAYMENT_URL?.trim();
  if (!url) return null;
  if (!url.startsWith("https://") && !url.startsWith("http://")) {
    return null;
  }
  return url;
}

export async function listPilotSignups(): Promise<PilotSignupRecord[]> {
  try {
    const raw = await fs.readFile(getPilotStorePath(), "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function createPilotSignup(input: PilotSignupInput): Promise<{
  record: PilotSignupRecord;
  paymentUrl: string | null;
}> {
  const validated = PilotSignupSchema.parse(input);
  const storePath = getPilotStorePath();
  await fs.mkdir(path.dirname(storePath), { recursive: true });

  const existing = await listPilotSignups();
  const paymentUrl = getPilotPaymentUrl();
  const record: PilotSignupRecord = {
    ...validated,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    status: paymentUrl ? "checkout_started" : "pending_activation",
  };

  existing.push(record);
  await fs.writeFile(storePath, JSON.stringify(existing, null, 2), "utf-8");

  return { record, paymentUrl };
}
