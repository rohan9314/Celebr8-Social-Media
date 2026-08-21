function envFlag(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
}

export const featureFlags = {
  aiContentWorkflowEnabled: () =>
    envFlag("AI_CONTENT_WORKFLOW_ENABLED", true),
  slackInitiativeIntakeEnabled: () =>
    envFlag("SLACK_INITIATIVE_INTAKE_ENABLED", true),
  imageGenerationEnabled: () => envFlag("IMAGE_GENERATION_ENABLED", true),
  slideshowRenderingEnabled: () =>
    envFlag("SLIDESHOW_RENDERING_ENABLED", true),
  zohoSubmissionEnabled: () => envFlag("ZOHO_SUBMISSION_ENABLED", true),
  zohoStatusSyncEnabled: () => envFlag("ZOHO_STATUS_SYNC_ENABLED", true),
  publishingEnabled: () => envFlag("PUBLISHING_ENABLED", false),
  /** Must default true — AI content never auto-publishes without approval. */
  requireHumanApproval: () => envFlag("REQUIRE_HUMAN_APPROVAL", true),
  allowSlackApprovalActions: () =>
    envFlag("ALLOW_SLACK_APPROVAL_ACTIONS", false),
  useMockHermes: () => envFlag("USE_MOCK_HERMES", false),
  useMockImageProvider: () => envFlag("USE_MOCK_IMAGE_PROVIDER", false),
  useMockZoho: () => envFlag("USE_MOCK_ZOHO", false),
  useMockSlack: () => envFlag("USE_MOCK_SLACK", false),
  useFixtureRenderer: () => envFlag("USE_FIXTURE_RENDERER", false),
  /** Generative T2V — never used for standard slideshow stitching. */
  aiVideoGenerationEnabled: () =>
    envFlag("AI_VIDEO_GENERATION_ENABLED", false),
};

export function getSlackApproverUserIds(): string[] {
  return (process.env.CELEBR8_SLACK_APPROVER_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getSlackInitiativeCreatorUserIds(): string[] {
  return (process.env.CELEBR8_SLACK_INITIATIVE_CREATOR_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getSlackStatusChannelId(): string | undefined {
  return process.env.CELEBR8_SLACK_STATUS_CHANNEL_ID || undefined;
}
