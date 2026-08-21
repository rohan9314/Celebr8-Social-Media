-- CreateTable
CREATE TABLE "StoredRenderPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT,
    "provider" TEXT NOT NULL,
    "planJson" TEXT NOT NULL,
    "planHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StoredRenderPlan_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MediaRender" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT,
    "renderPlanId" TEXT NOT NULL,
    "renderer" TEXT NOT NULL DEFAULT 'ffmpeg',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "outputAssetId" TEXT,
    "thumbnailAssetId" TEXT,
    "durationSeconds" REAL,
    "width" INTEGER,
    "height" INTEGER,
    "fps" INTEGER,
    "renderKey" TEXT NOT NULL,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    CONSTRAINT "MediaRender_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaRender_renderPlanId_fkey" FOREIGN KEY ("renderPlanId") REFERENCES "StoredRenderPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ContentBrief" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "initiativeId" TEXT NOT NULL,
    "campaignStrategyId" TEXT NOT NULL,
    "campaignPillarId" TEXT,
    "contentType" TEXT NOT NULL,
    "requiredMedium" TEXT NOT NULL DEFAULT 'slideshow_video',
    "convertCarouselToVideo" BOOLEAN NOT NULL DEFAULT false,
    "platform" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "targetAudience" TEXT NOT NULL,
    "coreMessage" TEXT NOT NULL,
    "callToAction" TEXT,
    "caption" TEXT NOT NULL DEFAULT '',
    "hashtagsJson" TEXT NOT NULL DEFAULT '[]',
    "mentionsJson" TEXT NOT NULL DEFAULT '[]',
    "proposedPublishAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'brief_created',
    "currentVersionId" TEXT,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContentBrief_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ContentBrief_campaignStrategyId_fkey" FOREIGN KEY ("campaignStrategyId") REFERENCES "CampaignStrategy" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ContentBrief" ("callToAction", "campaignPillarId", "campaignStrategyId", "caption", "contentType", "coreMessage", "createdAt", "currentVersionId", "errorMessage", "hashtagsJson", "id", "initiativeId", "mentionsJson", "objective", "platform", "proposedPublishAt", "status", "targetAudience", "title", "updatedAt") SELECT "callToAction", "campaignPillarId", "campaignStrategyId", "caption", "contentType", "coreMessage", "createdAt", "currentVersionId", "errorMessage", "hashtagsJson", "id", "initiativeId", "mentionsJson", "objective", "platform", "proposedPublishAt", "status", "targetAudience", "title", "updatedAt" FROM "ContentBrief";
DROP TABLE "ContentBrief";
ALTER TABLE "new_ContentBrief" RENAME TO "ContentBrief";
CREATE INDEX "ContentBrief_initiativeId_idx" ON "ContentBrief"("initiativeId");
CREATE INDEX "ContentBrief_status_idx" ON "ContentBrief"("status");
CREATE INDEX "ContentBrief_currentVersionId_idx" ON "ContentBrief"("currentVersionId");
CREATE INDEX "ContentBrief_platform_idx" ON "ContentBrief"("platform");
CREATE INDEX "ContentBrief_requiredMedium_idx" ON "ContentBrief"("requiredMedium");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "StoredRenderPlan_contentBriefId_idx" ON "StoredRenderPlan"("contentBriefId");

-- CreateIndex
CREATE INDEX "StoredRenderPlan_planHash_idx" ON "StoredRenderPlan"("planHash");

-- CreateIndex
CREATE UNIQUE INDEX "StoredRenderPlan_contentBriefId_planHash_key" ON "StoredRenderPlan"("contentBriefId", "planHash");

-- CreateIndex
CREATE UNIQUE INDEX "MediaRender_renderKey_key" ON "MediaRender"("renderKey");

-- CreateIndex
CREATE INDEX "MediaRender_contentBriefId_idx" ON "MediaRender"("contentBriefId");

-- CreateIndex
CREATE INDEX "MediaRender_status_idx" ON "MediaRender"("status");
