import "dotenv/config";
import { prisma } from "../lib/db";
import { createInitiative } from "../lib/workflow/initiativeService";
import { runWorkerLoop } from "../lib/jobs/worker";

async function main() {
  process.env.USE_MOCK_HERMES ??= "true";
  process.env.USE_MOCK_IMAGE_PROVIDER ??= "true";
  process.env.USE_MOCK_ZOHO ??= "true";
  process.env.USE_MOCK_SLACK ??= "true";
  process.env.USE_FIXTURE_RENDERER ??= "true";
  process.env.REQUIRE_HUMAN_APPROVAL ??= "true";
  process.env.IMAGE_GENERATION_ENABLED ??= "true";
  process.env.SLIDESHOW_RENDERING_ENABLED ??= "true";
  process.env.ZOHO_SUBMISSION_ENABLED ??= "true";

  const user = await prisma.user.upsert({
    where: { slackUserId: "U_STEVE_SEED" },
    create: {
      displayName: "Steve (seed)",
      slackUserId: "U_STEVE_SEED",
      roles: JSON.stringify([
        "initiative_creator",
        "approver",
        "administrator",
      ]),
    },
    update: {},
  });

  const initiative = await createInitiative({
    name: "Mother's Day Memory Campaign",
    objective:
      "Encourage families to create digital celebrations for mothers and grandmothers.",
    targetAudience: ["Adults ages 30–55 with aging parents"],
    primaryMessage:
      "Preserving someone's stories is one of the most meaningful gifts one can give.",
    platforms: ["instagram", "facebook", "linkedin"],
    tones: ["Warm", "emotional", "hopeful"],
    callToAction: "Start preserving at Celebr8.life",
    requestedDeliverables: {
      slideshowVideos: 1,
      imagePosts: 1,
      carouselPosts: 0,
      textPosts: 1,
    },
    strategyApprovalRequired: false,
    createdFrom: "api",
    createdByUserId: user.id,
    idempotencyKey: "seed:mothers-day-memory-campaign",
  });

  console.log("Seeded initiative", initiative.id);
  await runWorkerLoop({ maxJobs: 25, idleMs: 50 });
  console.log("Seed worker drain complete");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
