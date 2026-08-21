import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "crypto";

vi.mock("@/lib/workflow/initiativeService", () => ({
  createInitiative: vi.fn(async (input: { name: string }) => ({
    id: "init_test_1",
    name: input.name,
    status: "planning",
  })),
}));

vi.mock("@/lib/auth/roles", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/roles")>(
    "@/lib/auth/roles",
  );
  return {
    ...actual,
    findOrCreateUserFromSlack: vi.fn(async () => ({
      id: "user_1",
      slackUserId: "U_CREATOR",
    })),
  };
});

vi.mock("@/lib/audit/auditLog", () => ({
  writeAuditEvent: vi.fn(async () => undefined),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    initiative: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    zohoReviewPackage: {
      findUnique: vi.fn(),
    },
  },
}));

import { createInitiative } from "@/lib/workflow/initiativeService";
import {
  buildInitiativeModalView,
  deliverablesFromPreferredMedium,
  handleInitiativeModalSubmission,
  parsePreferredMedium,
  signSlackBody,
  slackModalValuesToCreateInput,
  verifySlackSignature,
  SLACK_MODAL_CALLBACK_ID,
} from "@/lib/slack/initiativeIntake";

function modalValues(overrides: Record<string, unknown> = {}) {
  return {
    name: { value: { value: "Family memories" } },
    description: {
      value: {
        value:
          "Help adult children preserve stories with aging parents before they are lost.",
      },
    },
    audience: { value: { value: "Adult children 30-55" } },
    platform: {
      value: { selected_option: { value: "instagram" } },
    },
    post_count: { value: { value: "3" } },
    preferred_medium: {
      value: { selected_option: { value: "slideshow_video" } },
    },
    tone: { value: { value: "warm, hopeful" } },
    additional_instructions: { value: { value: "No stock-photo look" } },
    ...overrides,
  };
}

describe("Slack signature verification", () => {
  beforeEach(() => {
    process.env.SLACK_SIGNING_SECRET = "test_signing_secret";
    process.env.USE_MOCK_SLACK = "false";
  });

  it("accepts a valid signature", () => {
    const rawBody = "command=%2Fnew-initiative&user_id=U_CREATOR";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signSlackBody(
      rawBody,
      timestamp,
      process.env.SLACK_SIGNING_SECRET!,
    );
    expect(() =>
      verifySlackSignature({ signature, timestamp, rawBody }),
    ).not.toThrow();
  });

  it("rejects an invalid signature", () => {
    const rawBody = "command=%2Fnew-initiative&user_id=U_CREATOR";
    const timestamp = String(Math.floor(Date.now() / 1000));
    expect(() =>
      verifySlackSignature({
        signature: "v0=deadbeef",
        timestamp,
        rawBody,
      }),
    ).toThrow(/Invalid Slack signature/);
  });

  it("rejects missing headers", () => {
    expect(() =>
      verifySlackSignature({
        signature: null,
        timestamp: null,
        rawBody: "x",
      }),
    ).toThrow(/Missing Slack signature/);
  });

  it("requires signing secret when VERCEL=1 even if USE_MOCK_SLACK=true", () => {
    delete process.env.SLACK_SIGNING_SECRET;
    process.env.USE_MOCK_SLACK = "true";
    process.env.VERCEL = "1";
    expect(() =>
      verifySlackSignature({
        signature: "v0=abc",
        timestamp: String(Math.floor(Date.now() / 1000)),
        rawBody: "x=1",
      }),
    ).toThrow(/SLACK_SIGNING_SECRET/);
    delete process.env.VERCEL;
  });
});

describe("/new-initiative command contract", () => {
  it("accepts /new-initiative in the command allowlist", async () => {
    const { SLACK_INITIATIVE_COMMANDS } = await import(
      "@/lib/slack/initiativeIntake"
    );
    expect(SLACK_INITIATIVE_COMMANDS).toContain("/new-initiative");
  });
});

describe("preferred medium → deliverables", () => {
  it("maps still image without forcing video", () => {
    expect(deliverablesFromPreferredMedium("still_image", 4)).toEqual({
      slideshowVideos: 0,
      imagePosts: 4,
      carouselPosts: 0,
      textPosts: 0,
    });
  });

  it("maps carousel without forcing video", () => {
    expect(deliverablesFromPreferredMedium("carousel", 2)).toEqual({
      slideshowVideos: 0,
      imagePosts: 0,
      carouselPosts: 2,
      textPosts: 0,
    });
  });

  it("maps slideshow video for stitching path", () => {
    expect(deliverablesFromPreferredMedium("slideshow_video", 2)).toEqual({
      slideshowVideos: 2,
      imagePosts: 0,
      carouselPosts: 0,
      textPosts: 0,
    });
  });

  it("maps mixed without converting everything to video", () => {
    const d = deliverablesFromPreferredMedium("mixed", 6);
    expect(d.slideshowVideos).toBeGreaterThan(0);
    expect(d.imagePosts + d.carouselPosts).toBeGreaterThan(0);
    expect(
      d.slideshowVideos + d.imagePosts + d.carouselPosts + d.textPosts,
    ).toBe(6);
  });

  it("parses preferred medium safely", () => {
    expect(parsePreferredMedium("still_image")).toBe("still_image");
    expect(parsePreferredMedium("nope")).toBe("hermes_decide");
  });
});

describe("Slack modal → createInitiative input", () => {
  it("builds a valid CreateInitiativeInput from modal values", () => {
    const input = slackModalValuesToCreateInput(modalValues(), {
      slackUserId: "U_CREATOR",
      createdByUserId: "user_1",
      slackWorkspaceId: "T1",
      slackChannelId: "C1",
      viewId: "V1",
    });
    expect(input.name).toBe("Family memories");
    expect(input.createdFrom).toBe("slack");
    expect(input.platforms).toEqual(["instagram"]);
    expect(input.requestedDeliverables).toEqual({
      slideshowVideos: 3,
      imagePosts: 0,
      carouselPosts: 0,
      textPosts: 0,
    });
    expect(input.specialInstructions?.some((s) => s.includes("slideshow_video")))
      .toBe(true);
  });

  it("rejects missing description", () => {
    expect(() =>
      slackModalValuesToCreateInput(
        modalValues({ description: { value: { value: "" } } }),
        {
          slackUserId: "U_CREATOR",
          createdByUserId: "user_1",
        },
      ),
    ).toThrow(/Description/);
  });

  it("defaults audience when omitted", () => {
    const input = slackModalValuesToCreateInput(
      modalValues({ audience: { value: { value: "" } } }),
      { slackUserId: "U_CREATOR", createdByUserId: "user_1" },
    );
    expect(input.targetAudience).toEqual(["General audience"]);
  });
});

describe("modal view + submission", () => {
  beforeEach(() => {
    process.env.CELEBR8_SLACK_INITIATIVE_CREATOR_USER_IDS = "U_CREATOR";
    process.env.USE_MOCK_SLACK = "true";
    process.env.CELEBR8_SLACK_STATUS_CHANNEL_ID = "C_STATUS";
    vi.mocked(createInitiative).mockClear();
  });

  it("builds New Initiative modal", () => {
    const view = buildInitiativeModalView("trig");
    expect(view.view.title.text).toBe("New Initiative");
    expect(view.view.callback_id).toBe(SLACK_MODAL_CALLBACK_ID);
    expect(view.view.blocks.some((b) => "block_id" in b && b.block_id === "preferred_medium")).toBe(
      true,
    );
  });

  it("rejects unauthorized Slack user on submit", async () => {
    await expect(
      handleInitiativeModalSubmission({
        user: { id: "U_STRANGER" },
        view: { state: { values: modalValues() }, id: "V1" },
      }),
    ).rejects.toThrow(/not authorized/i);
    expect(createInitiative).not.toHaveBeenCalled();
  });

  it("authorized submit calls shared createInitiative (same pipeline as web)", async () => {
    const result = await handleInitiativeModalSubmission({
      user: { id: "U_CREATOR", name: "Steve" },
      team: { id: "T1" },
      channel: { id: "C1" },
      view: { state: { values: modalValues() }, id: "V1" },
    });
    expect(result.initiativeId).toBe("init_test_1");
    expect(createInitiative).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(createInitiative).mock.calls[0][0];
    expect(arg.createdFrom).toBe("slack");
    expect(arg.requestedDeliverables?.slideshowVideos).toBe(3);
    expect(arg.requestedDeliverables?.imagePosts).toBe(0);
  });

  it("still_image preference does not request slideshow videos", async () => {
    await handleInitiativeModalSubmission({
      user: { id: "U_CREATOR" },
      view: {
        state: {
          values: modalValues({
            preferred_medium: {
              value: { selected_option: { value: "still_image" } },
            },
            post_count: { value: { value: "2" } },
          }),
        },
        id: "V2",
      },
    });
    const arg = vi.mocked(createInitiative).mock.calls[0][0];
    expect(arg.requestedDeliverables).toEqual({
      slideshowVideos: 0,
      imagePosts: 2,
      carouselPosts: 0,
      textPosts: 0,
    });
  });
});

describe("signSlackBody helper", () => {
  it("matches HMAC format Slack expects", () => {
    const ts = "1234567890";
    const body = "a=1";
    const secret = "s3cret";
    const expected = `v0=${createHmac("sha256", secret)
      .update(`v0:${ts}:${body}`)
      .digest("hex")}`;
    expect(signSlackBody(body, ts, secret)).toBe(expected);
  });
});
