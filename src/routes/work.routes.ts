import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireProjectAccess } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { ConstructionSection } from '../models/ConstructionSection';
import { DailyWorkLog } from '../models/DailyWorkLog';
import { WorkStoppage } from '../models/WorkStoppage';
import { ApiError, asyncHandler } from '../utils/errors';
import { parsePagination } from '../utils/pagination';

const router = Router({ mergeParams: true });

const workLogSchema = z.object({
  sectionId: z.string(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(1).max(200),
  category: z.string().max(100).optional(),
  description: z.string().max(4000).optional(),
  location: z.string().max(200).optional(),
  quantityCompleted: z.number().min(0).optional(),
  measurementUnit: z.string().max(40).optional(),
  workersInvolved: z.array(z.string()).optional(),
  relatedMaterialPurchases: z.array(z.string()).optional(),
  relatedExpenses: z.array(z.string()).optional(),
  progressPercentage: z.number().min(0).max(100).optional(),
  startTime: z.string().max(20).optional(),
  endTime: z.string().max(20).optional(),
  notes: z.string().max(2000).optional(),
  issues: z.string().max(2000).optional(),
  nextDayPlan: z.string().max(2000).optional(),
  beforePhotos: z.array(z.string()).optional(),
  duringPhotos: z.array(z.string()).optional(),
  afterPhotos: z.array(z.string()).optional(),
  attachments: z.array(z.string()).optional(),
  status: z.enum(['draft', 'logged', 'completed']).default('logged'),
  clientGeneratedId: z.string().optional(),
  version: z.number().int().optional(),
});

const stoppageSchema = z.object({
  sectionId: z.string().nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.enum([
    'rain',
    'material_shortage',
    'labour_unavailable',
    'contractor_unavailable',
    'payment_delay',
    'govt_approval_delay',
    'equipment_failure',
    'planned_holiday',
    'personal',
    'other',
  ]),
  description: z.string().max(2000).optional(),
  expectedRestartDate: z.string().optional(),
  actualRestartDate: z.string().optional(),
  photos: z.array(z.string()).optional(),
  documents: z.array(z.string()).optional(),
  notes: z.string().max(2000).optional(),
  clientGeneratedId: z.string().optional(),
});

router.use(authenticate, requireProjectAccess());

// Daily Work Logs
router.get(
  '/work-logs',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { projectId, isArchived: false };
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.workDate) filter.workDate = req.query.workDate;
    if (req.query.startDate || req.query.endDate) {
      const range: Record<string, string> = {};
      if (req.query.startDate) range.$gte = String(req.query.startDate);
      if (req.query.endDate) range.$lte = String(req.query.endDate);
      filter.workDate = range;
    }

    const [items, total] = await Promise.all([
      DailyWorkLog.find(filter)
        .populate('sectionId', 'name color')
        .populate('workersInvolved', 'name workCategory')
        .sort({ workDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      DailyWorkLog.countDocuments(filter),
    ]);
    res.json({ success: true, data: { items, total, page, limit } });
  })
);

router.post(
  '/work-logs',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(workLogSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    if (req.body.clientGeneratedId) {
      const existing = await DailyWorkLog.findOne({
        projectId,
        clientGeneratedId: req.body.clientGeneratedId,
      });
      if (existing) {
        res.json({ success: true, data: existing });
        return;
      }
    }

    const log = await DailyWorkLog.create({
      ...req.body,
      projectId,
      createdBy: req.user!.id,
    });

    if (typeof req.body.progressPercentage === 'number') {
      await ConstructionSection.updateOne(
        { _id: req.body.sectionId, projectId, status: { $ne: 'completed' } },
        {
          $set: {
            progress: req.body.progressPercentage,
            status: req.body.progressPercentage > 0 ? 'in_progress' : 'not_started',
          },
        }
      );
    }

    res.status(201).json({ success: true, data: log });
  })
);

router.patch(
  '/work-logs/:logId',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(workLogSchema.partial()),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const log = await DailyWorkLog.findOne({
      _id: req.params.logId,
      projectId: req.params.projectId,
      isArchived: false,
    });
    if (!log) throw new ApiError(404, 'Daily work log not found', 'NOT_FOUND');

    if (req.body.version !== undefined && req.body.version < log.version) {
      throw new ApiError(409, 'Conflict: newer version exists on server', 'VERSION_CONFLICT', {
        serverVersion: log.version,
        serverRecord: log,
      });
    }

    Object.assign(log, req.body);
    log.version += 1;
    await log.save();

    if (typeof req.body.progressPercentage === 'number') {
      await ConstructionSection.updateOne(
        { _id: log.sectionId, projectId: req.params.projectId, status: { $ne: 'completed' } },
        { $set: { progress: req.body.progressPercentage } }
      );
    }

    res.json({ success: true, data: log });
  })
);

router.delete(
  '/work-logs/:logId',
  requireProjectAccess(['owner', 'administrator']),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const log = await DailyWorkLog.findOneAndUpdate(
      { _id: req.params.logId, projectId: req.params.projectId },
      { $set: { isArchived: true } },
      { new: true }
    );
    if (!log) throw new ApiError(404, 'Daily work log not found', 'NOT_FOUND');
    res.json({ success: true, data: { archived: true } });
  })
);

// Work Stoppages
router.get(
  '/stoppages',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const filter: Record<string, unknown> = { projectId: req.params.projectId, isArchived: false };
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    const stoppages = await WorkStoppage.find(filter)
      .populate('sectionId', 'name color')
      .sort({ date: -1, createdAt: -1 })
      .lean();
    res.json({ success: true, data: stoppages });
  })
);

router.post(
  '/stoppages',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(stoppageSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    if (req.body.clientGeneratedId) {
      const existing = await WorkStoppage.findOne({
        projectId,
        clientGeneratedId: req.body.clientGeneratedId,
      });
      if (existing) {
        res.json({ success: true, data: existing });
        return;
      }
    }
    const stoppage = await WorkStoppage.create({
      ...req.body,
      projectId,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: stoppage });
  })
);

router.patch(
  '/stoppages/:stoppageId',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(stoppageSchema.partial()),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const stoppage = await WorkStoppage.findOneAndUpdate(
      { _id: req.params.stoppageId, projectId: req.params.projectId, isArchived: false },
      { $set: req.body },
      { new: true }
    );
    if (!stoppage) throw new ApiError(404, 'Work stoppage not found', 'NOT_FOUND');
    res.json({ success: true, data: stoppage });
  })
);

export default router;
