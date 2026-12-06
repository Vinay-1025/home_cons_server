import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireProjectAccess } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { Attachment } from '../models/Attachment';
import { ProjectDocument } from '../models/Document';
import { MAX_UPLOAD_BYTES, storageService, validateUploadFile } from '../services/storage.service';
import { ApiError, asyncHandler } from '../utils/errors';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const presignSchema = z.object({
  folder: z.enum(['photos', 'thumbnails', 'receipts', 'documents']).default('photos'),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  sectionId: z.string().nullable().optional(),
  entityType: z.enum([
    'project',
    'section',
    'daily_work',
    'stoppage',
    'completion',
    'purchase',
    'expense',
    'payment',
    'attendance',
    'budget',
    'document',
  ]),
  entityId: z.string().nullable().optional(),
  caption: z.string().max(500).optional(),
  photoStage: z.enum(['before', 'during', 'after', 'final', 'receipt', 'general']).default('general'),
});

const documentSchema = z.object({
  sectionId: z.string().nullable().optional(),
  title: z.string().min(1).max(200),
  category: z.enum([
    'purchase_receipt',
    'supplier_invoice',
    'payment_proof',
    'construction_photo',
    'agreement',
    'contractor_estimate',
    'approval',
    'design_plan',
    'inspection_report',
    'other',
  ]),
  attachmentId: z.string(),
  linkedEntityType: z.string().optional(),
  linkedEntityId: z.string().nullable().optional(),
  supplierId: z.string().nullable().optional(),
  contractorName: z.string().max(160).optional(),
  documentDate: z.string().optional(),
  notes: z.string().max(2000).optional(),
});

// Signed private download endpoint for local-dev fallback (R2 uses direct presigned R2 URLs)
router.get(
  '/storage/signed',
  asyncHandler(async (req, res) => {
    const token = String(req.query.token || '');
    const { key } = storageService.verifyLocalSignedToken(token);
    const buffer = await storageService.readLocalObject(key);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buffer);
  })
);

router.put(
  '/storage/signed-upload',
  asyncHandler(async (req, res) => {
    const token = String(req.query.token || '');
    const { key } = storageService.verifyLocalSignedToken(token);
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    await storageService.writeLocalObject(key, Buffer.concat(chunks));
    res.json({ success: true });
  })
);

// Upload attachment directly via multipart form-data -> Cloudflare R2
router.post(
  '/projects/:projectId/attachments/upload',
  authenticate,
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  upload.single('file'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (!req.file) {
      throw new ApiError(400, 'File is required', 'FILE_REQUIRED');
    }
    validateUploadFile(req.file.mimetype, req.file.size);

    const folder = (req.body.folder as 'photos' | 'receipts' | 'documents') || 'photos';
    const stored = await storageService.uploadBuffer({
      projectId: req.params.projectId as string,
      folder,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      buffer: req.file.buffer,
    });

    const attachment = await Attachment.create({
      projectId: req.params.projectId,
      sectionId: req.body.sectionId || null,
      entityType: req.body.entityType || 'project',
      entityId: req.body.entityId || null,
      storageProvider: stored.provider,
      storageKey: stored.storageKey,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      sizeBytes: stored.sizeBytes,
      caption: req.body.caption,
      photoStage: req.body.photoStage || 'general',
      capturedAt: req.body.capturedAt ? new Date(req.body.capturedAt) : new Date(),
      locationMeta:
        req.body.latitude || req.body.longitude || req.body.locationLabel
          ? {
              latitude: req.body.latitude ? Number(req.body.latitude) : undefined,
              longitude: req.body.longitude ? Number(req.body.longitude) : undefined,
              label: req.body.locationLabel,
            }
          : undefined,
      uploadStatus: 'uploaded',
      createdBy: req.user!.id,
    });

    const signed = await storageService.getSignedDownloadUrl(attachment.storageKey, undefined, {
      mimeType: attachment.mimeType,
    });
    res.status(201).json({
      success: true,
      data: {
        attachment,
        signedUrl: signed.url,
        expiresAt: signed.expiresAt,
      },
    });
  })
);

// Generate Cloudinary signed upload parameters for direct upload + create pending Attachment record
router.post(
  '/projects/:projectId/attachments/presign',
  authenticate,
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(presignSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const { storageKey, uploadUrl, expiresAt, cloudinaryParams } = await storageService.getSignedUploadParams(
      projectId,
      req.body.folder,
      req.body.fileName,
      req.body.mimeType,
      req.body.sizeBytes
    );

    const attachment = await Attachment.create({
      projectId,
      sectionId: req.body.sectionId || null,
      entityType: req.body.entityType,
      entityId: req.body.entityId || null,
      storageProvider: storageService.isCloudinaryConfigured() ? 'cloudinary' : 'local-dev',
      storageKey,
      fileName: req.body.fileName,
      mimeType: req.body.mimeType,
      sizeBytes: req.body.sizeBytes,
      caption: req.body.caption,
      photoStage: req.body.photoStage,
      uploadStatus: 'pending',
      createdBy: req.user!.id,
    });

    res.status(201).json({
      success: true,
      data: { attachment, uploadUrl, expiresAt, cloudinaryParams },
    });
  })
);

router.post(
  '/projects/:projectId/attachments/:attachmentId/confirm',
  authenticate,
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const attachment = await Attachment.findOneAndUpdate(
      { _id: req.params.attachmentId, projectId: req.params.projectId },
      { $set: { uploadStatus: 'uploaded' } },
      { new: true }
    );
    if (!attachment) throw new ApiError(404, 'Attachment not found', 'NOT_FOUND');
    const signed = await storageService.getSignedDownloadUrl(attachment.storageKey, undefined, {
      mimeType: attachment.mimeType,
    });
    res.json({ success: true, data: { attachment, signedUrl: signed.url, expiresAt: signed.expiresAt } });
  })
);

router.get(
  '/projects/:projectId/attachments',
  authenticate,
  requireProjectAccess(),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const filter: Record<string, unknown> = { projectId: req.params.projectId, isArchived: false };
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.entityType) filter.entityType = req.query.entityType;
    if (req.query.onlyPhotos === 'true') filter.mimeType = /^image\//;

    const attachments = await Attachment.find(filter).sort({ capturedAt: -1 }).limit(100).lean();
    const withUrls = await Promise.all(
      attachments.map(async (att) => {
        const signed = await storageService.getSignedDownloadUrl(att.storageKey, undefined, {
          mimeType: att.mimeType,
          thumbnail: true,
        });
        const full = await storageService.getSignedDownloadUrl(att.storageKey, undefined, {
          mimeType: att.mimeType,
        });
        return {
          ...att,
          thumbnailUrl: signed.url,
          signedUrl: full.url,
          signedUrlExpiresAt: full.expiresAt,
        };
      })
    );
    res.json({ success: true, data: withUrls });
  })
);

router.get(
  '/projects/:projectId/attachments/:attachmentId/signed-url',
  authenticate,
  requireProjectAccess(),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const attachment = await Attachment.findOne({
      _id: req.params.attachmentId,
      projectId: req.params.projectId,
      isArchived: false,
    }).lean();
    if (!attachment) throw new ApiError(404, 'Attachment not found', 'NOT_FOUND');
    const signed = await storageService.getSignedDownloadUrl(attachment.storageKey, undefined, {
      mimeType: attachment.mimeType,
    });
    res.json({ success: true, data: signed });
  })
);

// Documents Repository
router.get(
  '/projects/:projectId/documents',
  authenticate,
  requireProjectAccess(),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const filter: Record<string, unknown> = { projectId: req.params.projectId, isArchived: false };
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.category && req.query.category !== 'all') filter.category = req.query.category;

    const docs = await ProjectDocument.find(filter)
      .populate('attachmentId')
      .populate('sectionId', 'name')
      .populate('supplierId', 'name')
      .sort({ createdAt: -1 })
      .lean();

    const enriched = await Promise.all(
      docs.map(async (d) => {
        const att = d.attachmentId as { storageKey?: string } | null;
        if (!att?.storageKey) return d;
        const signed = await storageService.getSignedDownloadUrl(att.storageKey);
        return { ...d, signedUrl: signed.url, signedUrlExpiresAt: signed.expiresAt };
      })
    );
    res.json({ success: true, data: enriched });
  })
);

router.post(
  '/projects/:projectId/documents',
  authenticate,
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(documentSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const doc = await ProjectDocument.create({
      ...req.body,
      projectId: req.params.projectId,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: doc });
  })
);

export default router;
