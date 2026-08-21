-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "InitiativeStatus" AS ENUM ('draft', 'submitted', 'planning', 'strategy_review', 'generating_content', 'content_review', 'active', 'completed', 'paused', 'cancelled', 'failed');

-- CreateEnum
CREATE TYPE "StrategyStatus" AS ENUM ('generating', 'ready', 'awaiting_approval', 'approved', 'changes_requested', 'rejected', 'failed');

-- CreateEnum
CREATE TYPE "ContentType" AS ENUM ('slideshow_video', 'single_image', 'carousel', 'text_post');

-- CreateEnum
CREATE TYPE "RequiredMedium" AS ENUM ('still_image', 'carousel', 'slideshow_video', 'text_only');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('brief_created', 'awaiting_strategy_approval', 'queued', 'generating_images', 'composing_slides', 'rendering', 'ready_for_zoho', 'submitting_to_zoho', 'awaiting_review', 'in_review', 'changes_requested', 'regenerating', 'resubmitted', 'approved', 'approved_with_edits', 'rejected', 'scheduled', 'published', 'archived', 'failed');

-- CreateEnum
CREATE TYPE "MotionEffect" AS ENUM ('slow_zoom_in', 'slow_zoom_out', 'pan_left_to_right', 'pan_right_to_left', 'pan_top_to_bottom', 'pan_bottom_to_top', 'none');

-- CreateEnum
CREATE TYPE "TransitionEffect" AS ENUM ('crossfade', 'fade', 'dip_to_black', 'none');

-- CreateEnum
CREATE TYPE "SlideGenerationStatus" AS ENUM ('pending', 'queued', 'generating', 'generated', 'composing', 'ready', 'failed');

-- CreateEnum
CREATE TYPE "MediaAssetType" AS ENUM ('raw_generated_image', 'composed_slide', 'slideshow_video', 'thumbnail', 'audio', 'uploaded_reference');

-- CreateEnum
CREATE TYPE "MediaAssetStatus" AS ENUM ('pending', 'ready', 'failed', 'deleted');

-- CreateEnum
CREATE TYPE "VersionSource" AS ENUM ('initial_generation', 'ai_revision', 'human_edit', 'zoho_edit', 'regeneration');

-- CreateEnum
CREATE TYPE "ZohoReviewMode" AS ENUM ('native_zoho_approval', 'zoho_draft_with_internal_approval', 'internal_approval_then_zoho_schedule');

-- CreateEnum
CREATE TYPE "ZohoConnectionStatus" AS ENUM ('connected', 'needs_reauthorization', 'disconnected', 'error');

-- CreateEnum
CREATE TYPE "ReviewPackageStatus" AS ENUM ('preparing', 'uploading_media', 'creating_draft', 'submitted', 'awaiting_review', 'in_review', 'changes_requested', 'approved', 'approved_with_edits', 'rejected', 'scheduled', 'published', 'failed');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('approved', 'approved_with_edits', 'changes_requested', 'rejected', 'approval_revoked');

-- CreateEnum
CREATE TYPE "RevisionType" AS ENUM ('regenerate_slide', 'rewrite_caption', 'change_overlay_text', 'change_cta', 'reorder_slides', 'replace_asset', 'change_platform', 'change_schedule', 'general_revision');

-- CreateEnum
CREATE TYPE "RevisionStatus" AS ENUM ('pending', 'processing', 'completed', 'cancelled', 'failed');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('pending', 'running', 'completed', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "AppRole" AS ENUM ('initiative_creator', 'campaign_manager', 'reviewer', 'approver', 'administrator');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "email" TEXT,
    "slackUserId" TEXT,
    "roles" TEXT NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Initiative" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "InitiativeStatus" NOT NULL DEFAULT 'draft',
    "objective" TEXT NOT NULL,
    "targetAudienceJson" TEXT NOT NULL DEFAULT '[]',
    "primaryMessage" TEXT NOT NULL,
    "platformsJson" TEXT NOT NULL DEFAULT '[]',
    "campaignStartDate" TIMESTAMP(3),
    "campaignEndDate" TIMESTAMP(3),
    "tonesJson" TEXT NOT NULL DEFAULT '[]',
    "callToAction" TEXT,
    "requestedDeliverablesJson" TEXT NOT NULL DEFAULT '{}',
    "sourceMaterialsJson" TEXT NOT NULL DEFAULT '[]',
    "specialInstructionsJson" TEXT NOT NULL DEFAULT '[]',
    "strategyApprovalRequired" BOOLEAN NOT NULL DEFAULT true,
    "createdFrom" TEXT NOT NULL DEFAULT 'web',
    "slackWorkspaceId" TEXT,
    "slackChannelId" TEXT,
    "slackUserId" TEXT,
    "slackMessageTs" TEXT,
    "slackThreadTs" TEXT,
    "createdByUserId" TEXT,
    "errorMessage" TEXT,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Initiative_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignStrategy" (
    "id" TEXT NOT NULL,
    "initiativeId" TEXT NOT NULL,
    "centralIdea" TEXT NOT NULL,
    "campaignNarrative" TEXT NOT NULL,
    "contentPillarsJson" TEXT NOT NULL DEFAULT '[]',
    "visualDirectionJson" TEXT NOT NULL DEFAULT '{}',
    "platformStrategyJson" TEXT NOT NULL DEFAULT '[]',
    "sequencingJson" TEXT NOT NULL DEFAULT '[]',
    "risksJson" TEXT NOT NULL DEFAULT '[]',
    "prohibitedClaimsJson" TEXT NOT NULL DEFAULT '[]',
    "requiredDisclaimersJson" TEXT NOT NULL DEFAULT '[]',
    "suggestedInventoryJson" TEXT NOT NULL DEFAULT '[]',
    "brandGuidance" TEXT,
    "hermesModel" TEXT,
    "promptVersion" TEXT,
    "rawResponse" TEXT,
    "validationStatus" TEXT NOT NULL DEFAULT 'valid',
    "status" "StrategyStatus" NOT NULL DEFAULT 'generating',
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignStrategy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentBrief" (
    "id" TEXT NOT NULL,
    "initiativeId" TEXT NOT NULL,
    "campaignStrategyId" TEXT NOT NULL,
    "campaignPillarId" TEXT,
    "contentType" "ContentType" NOT NULL,
    "requiredMedium" "RequiredMedium" NOT NULL DEFAULT 'slideshow_video',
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
    "proposedPublishAt" TIMESTAMP(3),
    "status" "ContentStatus" NOT NULL DEFAULT 'brief_created',
    "currentVersionId" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentBrief_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoredRenderPlan" (
    "id" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT,
    "provider" TEXT NOT NULL,
    "planJson" TEXT NOT NULL,
    "planHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoredRenderPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaRender" (
    "id" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT,
    "renderPlanId" TEXT NOT NULL,
    "renderer" TEXT NOT NULL DEFAULT 'ffmpeg',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "outputAssetId" TEXT,
    "thumbnailAssetId" TEXT,
    "durationSeconds" DOUBLE PRECISION,
    "width" INTEGER,
    "height" INTEGER,
    "fps" INTEGER,
    "renderKey" TEXT NOT NULL,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "MediaRender_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SlideshowSpecification" (
    "id" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "aspectRatio" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "durationSeconds" DOUBLE PRECISION NOT NULL,
    "visualStyleJson" TEXT NOT NULL DEFAULT '{}',
    "characterReferencesJson" TEXT NOT NULL DEFAULT '[]',
    "voiceoverJson" TEXT NOT NULL DEFAULT '{}',
    "musicJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SlideshowSpecification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Slide" (
    "id" TEXT NOT NULL,
    "slideshowSpecificationId" TEXT NOT NULL,
    "slideNumber" INTEGER NOT NULL,
    "purpose" TEXT NOT NULL,
    "imagePrompt" TEXT NOT NULL,
    "negativePrompt" TEXT,
    "overlayText" TEXT,
    "durationSeconds" DOUBLE PRECISION NOT NULL,
    "motionEffect" "MotionEffect" NOT NULL DEFAULT 'slow_zoom_in',
    "transitionEffect" "TransitionEffect" NOT NULL DEFAULT 'crossfade',
    "characterReferenceIdsJson" TEXT NOT NULL DEFAULT '[]',
    "generationStatus" "SlideGenerationStatus" NOT NULL DEFAULT 'pending',
    "currentMediaAssetId" TEXT,
    "promptHash" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Slide_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentVersion" (
    "id" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "caption" TEXT NOT NULL,
    "hashtagsJson" TEXT NOT NULL DEFAULT '[]',
    "platformMetadataJson" TEXT NOT NULL DEFAULT '{}',
    "renderedAssetId" TEXT,
    "thumbnailAssetId" TEXT,
    "source" "VersionSource" NOT NULL DEFAULT 'initial_generation',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "slideId" TEXT,
    "type" "MediaAssetType" NOT NULL,
    "provider" TEXT,
    "providerAssetId" TEXT,
    "prompt" TEXT,
    "negativePrompt" TEXT,
    "model" TEXT,
    "storageKey" TEXT NOT NULL,
    "publicUrl" TEXT,
    "mimeType" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "durationSeconds" DOUBLE PRECISION,
    "fileSizeBytes" INTEGER,
    "checksum" TEXT,
    "status" "MediaAssetStatus" NOT NULL DEFAULT 'pending',
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ZohoConnection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT 'default',
    "zohoRegion" TEXT NOT NULL DEFAULT 'com',
    "accountsDomain" TEXT NOT NULL,
    "apiDomain" TEXT NOT NULL,
    "portalId" TEXT,
    "brandId" TEXT,
    "scopesJson" TEXT NOT NULL DEFAULT '[]',
    "reviewMode" "ZohoReviewMode" NOT NULL DEFAULT 'zoho_draft_with_internal_approval',
    "encryptedRefreshToken" TEXT NOT NULL,
    "encryptedAccessToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "status" "ZohoConnectionStatus" NOT NULL DEFAULT 'disconnected',
    "connectedByUserId" TEXT,
    "lastError" TEXT,
    "capabilitiesJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ZohoConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ZohoReviewPackage" (
    "id" TEXT NOT NULL,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "campaignPillar" TEXT,
    "objective" TEXT NOT NULL,
    "caption" TEXT NOT NULL,
    "hashtagsJson" TEXT NOT NULL DEFAULT '[]',
    "mediaAssetIdsJson" TEXT NOT NULL DEFAULT '[]',
    "proposedPublishAt" TIMESTAMP(3),
    "zohoPortalId" TEXT,
    "zohoBrandId" TEXT,
    "zohoPostId" TEXT,
    "zohoDraftId" TEXT,
    "zohoApprovalId" TEXT,
    "zohoReviewUrl" TEXT,
    "reviewMode" "ZohoReviewMode" NOT NULL,
    "status" "ReviewPackageStatus" NOT NULL DEFAULT 'preparing',
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "externalRequestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ZohoReviewPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalEvent" (
    "id" TEXT NOT NULL,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT NOT NULL,
    "reviewPackageId" TEXT,
    "decision" "ApprovalDecision" NOT NULL,
    "source" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorExternalId" TEXT,
    "actorDisplayName" TEXT,
    "comments" TEXT,
    "isStale" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovalEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevisionRequest" (
    "id" TEXT NOT NULL,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "requestedByExternalIdentity" TEXT,
    "type" "RevisionType" NOT NULL,
    "targetSlideId" TEXT,
    "instruction" TEXT NOT NULL,
    "status" "RevisionStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "RevisionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublishingRecord" (
    "id" TEXT NOT NULL,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "zohoScheduleId" TEXT,
    "externalPostId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublishingRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'pending',
    "initiativeId" TEXT,
    "payloadJson" TEXT NOT NULL DEFAULT '{}',
    "resultJson" TEXT,
    "errorMessage" TEXT,
    "idempotencyKey" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "initiativeId" TEXT,
    "contentBriefId" TEXT,
    "contentVersionId" TEXT,
    "eventType" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorExternalId" TEXT,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SlackOAuthState" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SlackOAuthState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ZohoOAuthState" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "userId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ZohoOAuthState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_slackUserId_key" ON "User"("slackUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Initiative_idempotencyKey_key" ON "Initiative"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Initiative_status_idx" ON "Initiative"("status");

-- CreateIndex
CREATE INDEX "Initiative_createdAt_idx" ON "Initiative"("createdAt");

-- CreateIndex
CREATE INDEX "Initiative_slackUserId_idx" ON "Initiative"("slackUserId");

-- CreateIndex
CREATE INDEX "Initiative_slackMessageTs_idx" ON "Initiative"("slackMessageTs");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignStrategy_initiativeId_key" ON "CampaignStrategy"("initiativeId");

-- CreateIndex
CREATE INDEX "ContentBrief_initiativeId_idx" ON "ContentBrief"("initiativeId");

-- CreateIndex
CREATE INDEX "ContentBrief_status_idx" ON "ContentBrief"("status");

-- CreateIndex
CREATE INDEX "ContentBrief_currentVersionId_idx" ON "ContentBrief"("currentVersionId");

-- CreateIndex
CREATE INDEX "ContentBrief_platform_idx" ON "ContentBrief"("platform");

-- CreateIndex
CREATE INDEX "ContentBrief_requiredMedium_idx" ON "ContentBrief"("requiredMedium");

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

-- CreateIndex
CREATE UNIQUE INDEX "SlideshowSpecification_contentBriefId_key" ON "SlideshowSpecification"("contentBriefId");

-- CreateIndex
CREATE INDEX "Slide_generationStatus_idx" ON "Slide"("generationStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Slide_slideshowSpecificationId_slideNumber_key" ON "Slide"("slideshowSpecificationId", "slideNumber");

-- CreateIndex
CREATE INDEX "ContentVersion_contentBriefId_idx" ON "ContentVersion"("contentBriefId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentVersion_contentBriefId_versionNumber_key" ON "ContentVersion"("contentBriefId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_idempotencyKey_key" ON "MediaAsset"("idempotencyKey");

-- CreateIndex
CREATE INDEX "MediaAsset_initiativeId_idx" ON "MediaAsset"("initiativeId");

-- CreateIndex
CREATE INDEX "MediaAsset_contentBriefId_idx" ON "MediaAsset"("contentBriefId");

-- CreateIndex
CREATE INDEX "MediaAsset_slideId_idx" ON "MediaAsset"("slideId");

-- CreateIndex
CREATE INDEX "MediaAsset_type_idx" ON "MediaAsset"("type");

-- CreateIndex
CREATE INDEX "ZohoConnection_organizationId_idx" ON "ZohoConnection"("organizationId");

-- CreateIndex
CREATE INDEX "ZohoConnection_status_idx" ON "ZohoConnection"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ZohoReviewPackage_externalRequestId_key" ON "ZohoReviewPackage"("externalRequestId");

-- CreateIndex
CREATE INDEX "ZohoReviewPackage_initiativeId_idx" ON "ZohoReviewPackage"("initiativeId");

-- CreateIndex
CREATE INDEX "ZohoReviewPackage_contentBriefId_idx" ON "ZohoReviewPackage"("contentBriefId");

-- CreateIndex
CREATE INDEX "ZohoReviewPackage_status_idx" ON "ZohoReviewPackage"("status");

-- CreateIndex
CREATE INDEX "ZohoReviewPackage_zohoPostId_idx" ON "ZohoReviewPackage"("zohoPostId");

-- CreateIndex
CREATE INDEX "ZohoReviewPackage_zohoDraftId_idx" ON "ZohoReviewPackage"("zohoDraftId");

-- CreateIndex
CREATE INDEX "ZohoReviewPackage_zohoApprovalId_idx" ON "ZohoReviewPackage"("zohoApprovalId");

-- CreateIndex
CREATE INDEX "ApprovalEvent_contentBriefId_idx" ON "ApprovalEvent"("contentBriefId");

-- CreateIndex
CREATE INDEX "ApprovalEvent_contentVersionId_idx" ON "ApprovalEvent"("contentVersionId");

-- CreateIndex
CREATE INDEX "ApprovalEvent_decision_idx" ON "ApprovalEvent"("decision");

-- CreateIndex
CREATE INDEX "RevisionRequest_contentBriefId_idx" ON "RevisionRequest"("contentBriefId");

-- CreateIndex
CREATE INDEX "RevisionRequest_status_idx" ON "RevisionRequest"("status");

-- CreateIndex
CREATE INDEX "PublishingRecord_contentBriefId_idx" ON "PublishingRecord"("contentBriefId");

-- CreateIndex
CREATE INDEX "PublishingRecord_contentVersionId_idx" ON "PublishingRecord"("contentVersionId");

-- CreateIndex
CREATE INDEX "PublishingRecord_status_idx" ON "PublishingRecord"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Job_idempotencyKey_key" ON "Job"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Job_status_nextRunAt_idx" ON "Job"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX "Job_type_idx" ON "Job"("type");

-- CreateIndex
CREATE INDEX "Job_initiativeId_idx" ON "Job"("initiativeId");

-- CreateIndex
CREATE INDEX "AuditEvent_initiativeId_idx" ON "AuditEvent"("initiativeId");

-- CreateIndex
CREATE INDEX "AuditEvent_contentBriefId_idx" ON "AuditEvent"("contentBriefId");

-- CreateIndex
CREATE INDEX "AuditEvent_eventType_idx" ON "AuditEvent"("eventType");

-- CreateIndex
CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");

-- CreateIndex
CREATE INDEX "WebhookEvent_provider_createdAt_idx" ON "WebhookEvent"("provider", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_provider_eventId_key" ON "WebhookEvent"("provider", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "SlackOAuthState_state_key" ON "SlackOAuthState"("state");

-- CreateIndex
CREATE UNIQUE INDEX "ZohoOAuthState_state_key" ON "ZohoOAuthState"("state");

-- AddForeignKey
ALTER TABLE "Initiative" ADD CONSTRAINT "Initiative_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignStrategy" ADD CONSTRAINT "CampaignStrategy_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentBrief" ADD CONSTRAINT "ContentBrief_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentBrief" ADD CONSTRAINT "ContentBrief_campaignStrategyId_fkey" FOREIGN KEY ("campaignStrategyId") REFERENCES "CampaignStrategy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredRenderPlan" ADD CONSTRAINT "StoredRenderPlan_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaRender" ADD CONSTRAINT "MediaRender_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaRender" ADD CONSTRAINT "MediaRender_renderPlanId_fkey" FOREIGN KEY ("renderPlanId") REFERENCES "StoredRenderPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlideshowSpecification" ADD CONSTRAINT "SlideshowSpecification_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Slide" ADD CONSTRAINT "Slide_slideshowSpecificationId_fkey" FOREIGN KEY ("slideshowSpecificationId") REFERENCES "SlideshowSpecification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_slideId_fkey" FOREIGN KEY ("slideId") REFERENCES "Slide"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZohoConnection" ADD CONSTRAINT "ZohoConnection_connectedByUserId_fkey" FOREIGN KEY ("connectedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZohoReviewPackage" ADD CONSTRAINT "ZohoReviewPackage_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZohoReviewPackage" ADD CONSTRAINT "ZohoReviewPackage_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZohoReviewPackage" ADD CONSTRAINT "ZohoReviewPackage_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalEvent" ADD CONSTRAINT "ApprovalEvent_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalEvent" ADD CONSTRAINT "ApprovalEvent_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalEvent" ADD CONSTRAINT "ApprovalEvent_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalEvent" ADD CONSTRAINT "ApprovalEvent_reviewPackageId_fkey" FOREIGN KEY ("reviewPackageId") REFERENCES "ZohoReviewPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalEvent" ADD CONSTRAINT "ApprovalEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionRequest" ADD CONSTRAINT "RevisionRequest_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionRequest" ADD CONSTRAINT "RevisionRequest_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionRequest" ADD CONSTRAINT "RevisionRequest_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionRequest" ADD CONSTRAINT "RevisionRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishingRecord" ADD CONSTRAINT "PublishingRecord_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishingRecord" ADD CONSTRAINT "PublishingRecord_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishingRecord" ADD CONSTRAINT "PublishingRecord_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
