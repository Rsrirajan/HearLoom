/**
 * Privacy-preserving structured logger.
 * Never logs raw document contents or API credentials.
 */

const SECRET_PATTERNS = [
  /sk-[a-zA-Z0-9_-]{12,}/g,
  /gsk_[a-zA-Z0-9_-]{12,}/g,
  /Bearer\s+[a-zA-Z0-9._-]+/gi,
  /api[_-]?key["'\s:=]+[a-zA-Z0-9._-]+/gi,
];

export function redactSensitive(input: string): string {
  let out = input;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, "[REDACTED_CREDENTIAL]");
  }
  return out;
}

function safeSerializeMeta(meta?: Record<string, unknown>): string {
  if (!meta) return "";
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    const lower = k.toLowerCase();
    if (
      lower.includes("apikey") ||
      lower.includes("api_key") ||
      lower.includes("secret") ||
      lower.includes("authorization") ||
      lower.includes("password") ||
      lower === "rawtext" ||
      lower === "content" ||
      lower === "documenttext"
    ) {
      sanitized[k] = "[REDACTED]";
    } else if (typeof v === "string") {
      sanitized[k] = redactSensitive(v.length > 240 ? `${v.slice(0, 240)}…` : v);
    } else {
      sanitized[k] = v;
    }
  }
  return JSON.stringify(sanitized);
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    console.info(`[Hearloom INFO] ${redactSensitive(message)} ${safeSerializeMeta(meta)}`.trim());
  },
  warn(message: string, meta?: Record<string, unknown>) {
    console.warn(`[Hearloom WARN] ${redactSensitive(message)} ${safeSerializeMeta(meta)}`.trim());
  },
  error(message: string, meta?: Record<string, unknown>) {
    console.error(`[Hearloom ERROR] ${redactSensitive(message)} ${safeSerializeMeta(meta)}`.trim());
  },
};
