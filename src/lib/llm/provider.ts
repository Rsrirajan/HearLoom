import { getAppConfig } from "../config";
import { logger } from "../logger";

export class LLMConfigurationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, code = "MISSING_LLM_CREDENTIALS", statusCode = 503) {
    super(message);
    this.name = "LLMConfigurationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatCompletionOptions {
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}

export interface LLMProvider {
  readonly providerId: string;
  isConfigured(): boolean;
  getStatusSummary(): {
    configured: boolean;
    baseUrlConfigured: boolean;
    apiKeyConfigured: boolean;
    model: string | null;
    missingVars: string[];
  };
  completeChat(messages: ChatMessage[], options?: ChatCompletionOptions): Promise<string>;
}

/**
 * Configurable OpenAI-compatible Chat Completions provider.
 * Supports OpenAI, Ollama (http://127.0.0.1:11434/v1), vLLM, Groq, OpenRouter,
 * Together, LM Studio, or any self-hosted OpenAI-compatible endpoint.
 *
 * Used EXCLUSIVELY for Podcast Mode script generation and regeneration.
 * NEVER used in Verbatim Document Reading Mode.
 */
export class OpenAICompatibleLLMProvider implements LLMProvider {
  readonly providerId = "openai_compatible";

  getStatusSummary() {
    const cfg = getAppConfig();
    const missingVars: string[] = [];
    if (!cfg.llmBaseUrl) missingVars.push("LLM_BASE_URL");
    if (!cfg.llmApiKey) missingVars.push("LLM_API_KEY");
    if (!cfg.llmModel) missingVars.push("LLM_MODEL");

    return {
      configured: missingVars.length === 0,
      baseUrlConfigured: Boolean(cfg.llmBaseUrl),
      apiKeyConfigured: Boolean(cfg.llmApiKey),
      model: cfg.llmModel || null,
      missingVars,
    };
  }

  isConfigured(): boolean {
    return this.getStatusSummary().configured;
  }

  async completeChat(
    messages: ChatMessage[],
    options: ChatCompletionOptions = {}
  ): Promise<string> {
    const cfg = getAppConfig();
    const status = this.getStatusSummary();

    if (!status.configured) {
      throw new LLMConfigurationError(
        `LLM provider is not configured for Podcast Mode. Missing environment variable(s): ${status.missingVars.join(", ")}. Set LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL in .env.local (Verbatim Mode remains available without an LLM).`,
        "MISSING_LLM_CREDENTIALS",
        503
      );
    }

    const endpoint = cfg.llmBaseUrl.endsWith("/chat/completions")
      ? cfg.llmBaseUrl
      : `${cfg.llmBaseUrl}/chat/completions`;

    const buildBody = (includeJsonFormat: boolean): Record<string, unknown> => {
      const body: Record<string, unknown> = {
        model: cfg.llmModel,
        messages,
        temperature: options.temperature ?? 0.4,
        stream: true,
      };
      if (options.maxTokens) {
        body.max_tokens = options.maxTokens;
      }
      if (includeJsonFormat) {
        body.response_format = { type: "json_object" };
      }
      return body;
    };

    logger.info("Sending chat completion request for podcast adaptation", {
      endpoint,
      model: cfg.llmModel,
      messageCount: messages.length,
      jsonMode: Boolean(options.jsonMode),
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 300_000);

    try {
      const executeFetch = async (includeJsonFormat: boolean): Promise<Response> => {
        try {
          return await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${cfg.llmApiKey}`,
            },
            body: JSON.stringify(buildBody(includeJsonFormat)),
            signal: controller.signal,
          });
        } catch (err) {
          throw new LLMConfigurationError(
            `Unable to connect to configured LLM endpoint (${endpoint}): ${err instanceof Error ? err.message : String(err)}`,
            "LLM_UNREACHABLE",
            502
          );
        }
      };

      let res = await executeFetch(Boolean(options.jsonMode));

      // Graceful retry if an older OpenAI-compatible server does not support response_format
      if (!res.ok && options.jsonMode && res.status === 400) {
        res = await executeFetch(false);
      }

      if (!res.ok) {
        const errSnippet = (await res.text().catch(() => "")).slice(0, 300);
        throw new LLMConfigurationError(
          `LLM endpoint returned HTTP ${res.status}: ${errSnippet || res.statusText}`,
          "LLM_REQUEST_FAILED",
          res.status === 401 || res.status === 403 ? 401 : 502
        );
      }

      const contentType = res.headers.get("content-type") ?? "";
      let content = "";

      if (contentType.includes("text/event-stream") && res.body) {
        const decoder = new TextDecoder();
        const reader = res.body.getReader();
        let sseBuffer = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split(/\r?\n/);
          sseBuffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const chunk = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
              };
              const piece =
                chunk?.choices?.[0]?.delta?.content ??
                chunk?.choices?.[0]?.message?.content ??
                "";
              content += piece;
            } catch {
              // skip non-JSON keepalive comments
            }
          }
        }
        content = content.trim();
      } else {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        content = data?.choices?.[0]?.message?.content?.trim() ?? "";
      }

      if (!content) {
        throw new LLMConfigurationError(
          "LLM response contained empty message content.",
          "LLM_EMPTY_RESPONSE",
          502
        );
      }

      return content;
    } finally {
      clearTimeout(timer);
    }
  }
}

export const defaultLLMProvider: LLMProvider = new OpenAICompatibleLLMProvider();
