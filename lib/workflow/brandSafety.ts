export interface BrandSafetyResult {
  blocking: string[];
  warnings: string[];
}

const BLOCKING_PATTERNS: Array<{ re: RegExp; message: string }> = [
  {
    re: /\b(guaranteed|guarantee)\b.*\b(fundrais|donation|result)/i,
    message: "Unsupported guarantee about fundraising outcomes",
  },
  {
    re: /\b(cure|diagnose|treat|medical advice)\b/i,
    message: "Unsupported medical claim",
  },
  {
    re: /\b(legal advice|will contest|lawsuit)\b/i,
    message: "Unsupported legal claim",
  },
];

export function validateBrandSafety(input: {
  caption: string;
  overlayTexts: string[];
  callToAction?: string | null;
}): BrandSafetyResult {
  const blocking: string[] = [];
  const warnings: string[] = [];
  const corpus = [
    input.caption,
    ...input.overlayTexts,
    input.callToAction ?? "",
  ].join("\n");

  for (const rule of BLOCKING_PATTERNS) {
    if (rule.re.test(corpus)) blocking.push(rule.message);
  }

  if (!input.callToAction?.trim()) {
    warnings.push("Missing call to action");
  }

  if (!input.caption.trim()) {
    blocking.push("Caption is required before Zoho submission");
  }

  return { blocking, warnings };
}
