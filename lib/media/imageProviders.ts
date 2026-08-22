import sharp from "sharp";
import {
  ImageGenerationProvider,
  ImageProviderError,
  type GeneratedImage,
} from "@/lib/media/imageProvider";

/** Deterministic colored placeholder for local/dev/tests. */
export class MockImageProvider implements ImageGenerationProvider {
  readonly name = "mock";

  isConfigured(): boolean {
    return true;
  }

  async generateImage(input: {
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    idempotencyKey: string;
  }): Promise<GeneratedImage> {
    const hash = [...input.idempotencyKey].reduce(
      (acc, ch) => acc + ch.charCodeAt(0),
      0,
    );
    const r = 0 + (hash % 40);
    const g = 100 + (hash % 80);
    const b = 110 + (hash % 50);

    const svg = `
      <svg width="${input.width}" height="${input.height}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="rgb(${r},${g},${b})" />
            <stop offset="100%" stop-color="rgb(${r + 30},${g + 20},${b + 10})" />
          </linearGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#g)" />
        <circle cx="50%" cy="45%" r="18%" fill="rgba(255,255,255,0.25)" />
      </svg>
    `;

    const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
    return {
      buffer,
      mimeType: "image/png",
      width: input.width,
      height: input.height,
      provider: this.name,
      model: "mock-svg",
      providerAssetId: input.idempotencyKey,
    };
  }
}

export class OpenAIImageProvider implements ImageGenerationProvider {
  readonly name = "openai";

  isConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY);
  }

  async generateImage(input: {
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    idempotencyKey: string;
  }): Promise<GeneratedImage> {
    if (!this.isConfigured()) {
      throw new ImageProviderError(
        "OPENAI_API_KEY is not configured",
        "config",
        false,
      );
    }

    const OpenAI = (await import("openai")).default;
    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      timeout: Number(process.env.IMAGE_GENERATION_TIMEOUT_MS ?? "120000"),
      maxRetries: Math.max(
        0,
        Number(process.env.IMAGE_GENERATION_MAX_RETRIES ?? "1") || 1,
      ),
    });
    try {
      const model = process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1-mini";
      const size = pickOpenAISize(input.width, input.height);
      const prompt = input.negativePrompt
        ? `${input.prompt}\n\nAvoid: ${input.negativePrompt}`
        : input.prompt;
      const quality = (
        process.env.OPENAI_IMAGE_QUALITY ?? "medium"
      ).toLowerCase();

      console.info(
        `[images] openai ${model} ${size} quality=${quality} key=${input.idempotencyKey.slice(0, 24)}…`,
      );
      const started = Date.now();

      // gpt-image models do not accept response_format; dall-e models do.
      const request: Record<string, unknown> = {
        model,
        prompt,
        size,
        n: 1,
      };
      if (model.startsWith("dall-e")) {
        request.response_format = "b64_json";
      } else if (["low", "medium", "high"].includes(quality)) {
        // Speeds up gpt-image-1-mini / gpt-image-1 vs default high.
        request.quality = quality;
      }

      const result = await client.images.generate(
        request as unknown as Parameters<typeof client.images.generate>[0],
      );
      console.info(`[images] openai ok in ${Date.now() - started}ms`);

      const first = result.data?.[0];
      let raw: Buffer | null = null;
      if (first?.b64_json) {
        raw = Buffer.from(first.b64_json, "base64");
      } else if (first?.url) {
        const downloaded = await fetch(first.url);
        if (!downloaded.ok) {
          throw new ImageProviderError(
            `Failed to download OpenAI image (${downloaded.status})`,
            "transient",
            true,
          );
        }
        raw = Buffer.from(await downloaded.arrayBuffer());
      }

      if (!raw) {
        throw new ImageProviderError(
          "OpenAI returned no image data",
          "unknown",
          true,
        );
      }

      const resized = await sharp(raw)
        .resize(input.width, input.height, { fit: "cover" })
        .png()
        .toBuffer();

      return {
        buffer: resized,
        mimeType: "image/png",
        width: input.width,
        height: input.height,
        provider: this.name,
        model,
        providerAssetId: input.idempotencyKey,
      };
    } catch (error) {
      if (error instanceof ImageProviderError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const lower = message.toLowerCase();
      if (
        lower.includes("no credits") ||
        lower.includes("insufficient") ||
        lower.includes("billing") ||
        lower.includes("quota")
      ) {
        throw new ImageProviderError(message, "config", false);
      }
      if (lower.includes("rate") || lower.includes("429")) {
        throw new ImageProviderError(message, "rate_limit", true);
      }
      if (lower.includes("safety") || lower.includes("policy")) {
        throw new ImageProviderError(message, "policy", false);
      }
      throw new ImageProviderError(message, "transient", true);
    }
  }
}

function pickOpenAISize(
  width: number,
  height: number,
): "1024x1024" | "1024x1536" | "1536x1024" {
  const ratio = width / height;
  if (ratio > 1.2) return "1536x1024";
  if (ratio < 0.85) return "1024x1536";
  return "1024x1024";
}

export function getImageGenerationProvider(): ImageGenerationProvider {
  const forced = (process.env.IMAGE_GENERATION_PROVIDER ?? "").toLowerCase();
  if (forced === "mock" || process.env.USE_MOCK_IMAGE_PROVIDER === "true") {
    return new MockImageProvider();
  }

  // Default / openai: require a real image API — do not silently swap in placeholders.
  if (forced === "openai" || forced === "" || process.env.OPENAI_API_KEY) {
    const openai = new OpenAIImageProvider();
    if (openai.isConfigured()) return openai;
    if (forced === "openai") {
      throw new ImageProviderError(
        "IMAGE_GENERATION_PROVIDER=openai but OPENAI_API_KEY is not set. Add OPENAI_API_KEY to .env.local.",
        "config",
        false,
      );
    }
  }

  throw new ImageProviderError(
    "No image generation provider configured. Set OPENAI_API_KEY (Hermes/DeepSeek write prompts; OpenAI Images renders stills for the slideshow MP4).",
    "config",
    false,
  );
}

/** Non-throwing resolver for health / status UIs. */
export function resolveImageGenerationProvider(): {
  provider: ImageGenerationProvider | null;
  name: string;
  configured: boolean;
  error?: string;
} {
  try {
    const provider = getImageGenerationProvider();
    return {
      provider,
      name: provider.name,
      configured: provider.isConfigured(),
    };
  } catch (error) {
    return {
      provider: null,
      name: "none",
      configured: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
