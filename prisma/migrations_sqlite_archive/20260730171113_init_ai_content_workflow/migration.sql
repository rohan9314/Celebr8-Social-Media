-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "displayName" TEXT NOT NULL,
    "email" TEXT,
    "slackUserId" TEXT,
    "roles" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Initiative" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "objective" TEXT NOT NULL,
    "targetAudienceJson" TEXT NOT NULL DEFAULT '[]',
    "primaryMessage" TEXT NOT NULL,
    "platformsJson" TEXT NOT NULL DEFAULT '[]',
    "campaignStartDate" DATETIME,
    "campaignEndDate" DATETIME,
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Initiative_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CampaignStrategy" (
    "id" TEXT NOT NULL PRIMARY KEY,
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
    "status" TEXT NOT NULL DEFAULT 'generating',
    "approvedAt" DATETIME,
    "approvedByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CampaignStrategy_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContentBrief" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "initiativeId" TEXT NOT NULL,
    "campaignStrategyId" TEXT NOT NULL,
    "campaignPillarId" TEXT,
    "contentType" TEXT NOT NULL,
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

-- CreateTable
CREATE TABLE "SlideshowSpecification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contentBriefId" TEXT NOT NULL,
    "aspectRatio" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "durationSeconds" REAL NOT NULL,
    "visualStyleJson" TEXT NOT NULL DEFAULT '{}',
    "characterReferencesJson" TEXT NOT NULL DEFAULT '[]',
    "voiceoverJson" TEXT NOT NULL DEFAULT '{}',
    "musicJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SlideshowSpecification_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Slide" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slideshowSpecificationId" TEXT NOT NULL,
    "slideNumber" INTEGER NOT NULL,
    "purpose" TEXT NOT NULL,
    "imagePrompt" TEXT NOT NULL,
    "negativePrompt" TEXT,
    "overlayText" TEXT,
    "durationSeconds" REAL NOT NULL,
    "motionEffect" TEXT NOT NULL DEFAULT 'slow_zoom_in',
    "transitionEffect" TEXT NOT NULL DEFAULT 'crossfade',
    "characterReferenceIdsJson" TEXT NOT NULL DEFAULT '[]',
    "generationStatus" TEXT NOT NULL DEFAULT 'pending',
    "currentMediaAssetId" TEXT,
    "promptHash" TEXT,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Slide_slideshowSpecificationId_fkey" FOREIGN KEY ("slideshowSpecificationId") REFERENCES "SlideshowSpecification" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContentVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contentBriefId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "caption" TEXT NOT NULL,
    "hashtagsJson" TEXT NOT NULL DEFAULT '[]',
    "platformMetadataJson" TEXT NOT NULL DEFAULT '{}',
    "renderedAssetId" TEXT,
    "thumbnailAssetId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'initial_generation',
    "createdByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContentVersion_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "slideId" TEXT,
    "type" TEXT NOT NULL,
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
    "durationSeconds" REAL,
    "fileSizeBytes" INTEGER,
    "checksum" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "idempotencyKey" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MediaAsset_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaAsset_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaAsset_slideId_fkey" FOREIGN KEY ("slideId") REFERENCES "Slide" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ZohoConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL DEFAULT 'default',
    "zohoRegion" TEXT NOT NULL DEFAULT 'com',
    "accountsDomain" TEXT NOT NULL,
    "apiDomain" TEXT NOT NULL,
    "portalId" TEXT,
    "brandId" TEXT,
    "scopesJson" TEXT NOT NULL DEFAULT '[]',
    "reviewMode" TEXT NOT NULL DEFAULT 'zoho_draft_with_internal_approval',
    "encryptedRefreshToken" TEXT NOT NULL,
    "encryptedAccessToken" TEXT,
    "accessTokenExpiresAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'disconnected',
    "connectedByUserId" TEXT,
    "lastError" TEXT,
    "capabilitiesJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ZohoConnection_connectedByUserId_fkey" FOREIGN KEY ("connectedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ZohoReviewPackage" (
    "id" TEXT NOT NULL PRIMARY KEY,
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
    "proposedPublishAt" DATETIME,
    "zohoPortalId" TEXT,
    "zohoBrandId" TEXT,
    "zohoPostId" TEXT,
    "zohoDraftId" TEXT,
    "zohoApprovalId" TEXT,
    "zohoReviewUrl" TEXT,
    "reviewMode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'preparing',
    "submittedAt" DATETIME,
    "reviewedAt" DATETIME,
    "reviewedBy" TEXT,
    "lastSyncedAt" DATETIME,
    "errorMessage" TEXT,
    "externalRequestId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ZohoReviewPackage_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ZohoReviewPackage_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ZohoReviewPackage_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ApprovalEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT NOT NULL,
    "reviewPackageId" TEXT,
    "decision" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorExternalId" TEXT,
    "actorDisplayName" TEXT,
    "comments" TEXT,
    "isStale" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ApprovalEvent_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ApprovalEvent_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ApprovalEvent_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ApprovalEvent_reviewPackageId_fkey" FOREIGN KEY ("reviewPackageId") REFERENCES "ZohoReviewPackage" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ApprovalEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RevisionRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "requestedByExternalIdentity" TEXT,
    "type" TEXT NOT NULL,
    "targetSlideId" TEXT,
    "instruction" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    CONSTRAINT "RevisionRequest_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RevisionRequest_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RevisionRequest_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RevisionRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PublishingRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "initiativeId" TEXT NOT NULL,
    "contentBriefId" TEXT NOT NULL,
    "contentVersionId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "scheduledAt" DATETIME,
    "publishedAt" DATETIME,
    "zohoScheduleId" TEXT,
    "externalPostId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PublishingRecord_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PublishingRecord_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PublishingRecord_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "initiativeId" TEXT,
    "payloadJson" TEXT NOT NULL DEFAULT '{}',
    "resultJson" TEXT,
    "errorMessage" TEXT,
    "idempotencyKey" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "nextRunAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Job_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT,
    "initiativeId" TEXT,
    "contentBriefId" TEXT,
    "contentVersionId" TEXT,
    "eventType" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorExternalId" TEXT,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditEvent_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "AuditEvent_contentBriefId_fkey" FOREIGN KEY ("contentBriefId") REFERENCES "ContentBrief" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "AuditEvent_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "processedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SlackOAuthState" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "state" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ZohoOAuthState" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "state" TEXT NOT NULL,
    "userId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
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
