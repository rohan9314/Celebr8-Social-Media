export interface HermesHealthStatus {
  configured: boolean;
  reachable: boolean;
  url: string;
  model?: string;
  error?: string;
}

export function getHermesConfig() {
  return {
    apiKey: process.env.HERMES_API_KEY,
    baseUrl: (process.env.HERMES_API_URL ?? "http://127.0.0.1:8642/v1").replace(
      /\/$/,
      "",
    ),
    model: process.env.HERMES_MODEL ?? "hermes-agent",
  };
}

export async function checkHermesHealth(): Promise<HermesHealthStatus> {
  const { apiKey, baseUrl, model } = getHermesConfig();
  const rootUrl = baseUrl.replace(/\/v1$/, "");

  if (!apiKey) {
    return {
      configured: false,
      reachable: false,
      url: baseUrl,
      error:
        "HERMES_API_KEY is not set in .env.local. Match it to API_SERVER_KEY in ~/.hermes/.env.",
    };
  }

  try {
    const headers: HeadersInit = {
      Authorization: `Bearer ${apiKey}`,
    };

    const healthResponse = await fetch(`${rootUrl}/health`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });

    if (!healthResponse.ok) {
      return {
        configured: true,
        reachable: false,
        url: baseUrl,
        model,
        error: `Hermes gateway returned ${healthResponse.status}. Run: hermes gateway`,
      };
    }

    let discoveredModel = model;
    try {
      const modelsResponse = await fetch(`${baseUrl}/models`, {
        headers,
        signal: AbortSignal.timeout(5000),
      });
      if (modelsResponse.ok) {
        const modelsData = (await modelsResponse.json()) as {
          data?: Array<{ id: string }>;
        };
        discoveredModel = modelsData.data?.[0]?.id ?? model;
      }
    } catch {
      // Non-fatal — health check passed
    }

    return {
      configured: true,
      reachable: true,
      url: baseUrl,
      model: discoveredModel,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Connection failed";

    return {
      configured: true,
      reachable: false,
      url: baseUrl,
      model,
      error: `Cannot reach Hermes at ${baseUrl}. Install Hermes, run hermes setup, then hermes gateway. (${message})`,
    };
  }
}
