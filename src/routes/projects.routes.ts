import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireProjectAccess } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { ConstructionSection } from '../models/ConstructionSection';
import { DailyWorkLog } from '../models/DailyWorkLog';
import { Milestone } from '../models/Milestone';
import { Payment } from '../models/Payment';
import { Project } from '../models/Project';
import { Purchase } from '../models/Purchase';
import { WorkStoppage } from '../models/WorkStoppage';
import { financialService } from '../services/financial.service';
import { insightsService } from '../services/insights.service';
import { asyncHandler } from '../utils/errors';

const router = Router();

const createProjectSchema = z.object({
  name: z.string().min(2).max(160),
  description: z.string().max(2000).optional(),
  location: z.string().max(240).optional(),
  areaSqFt: z.number().min(0).optional(),
  currency: z.string().min(2).max(10).default('INR'),
  status: z.enum(['planning', 'active', 'on_hold', 'completed', 'archived']).default('active'),
  startDate: z.string().optional(),
  expectedCompletionDate: z.string().optional(),
  totalBudget: z.number().min(0).default(0),
  budgetAlertThresholdPercent: z.number().min(1).max(100).default(85),
  attachments: z.array(z.string()).optional(),
});

const updateProjectSchema = createProjectSchema.partial();

router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projects = await Project.find({
      isArchived: false,
      $or: [{ ownerId: req.user!.id }, { 'members.userId': req.user!.id }],
    })
      .sort({ updatedAt: -1 })
      .lean();
    res.json({ success: true, data: projects });
  })
);

router.post(
  '/',
  validateBody(createProjectSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const project = await Project.create({
      ...req.body,
      ownerId: req.user!.id,
      members: [{ userId: req.user!.id, role: 'owner' }],
    });
    res.status(201).json({ success: true, data: project });
  })
);

router.get(
  '/:projectId',
  requireProjectAccess(),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    res.json({ success: true, data: req.project });
  })
);

router.patch(
  '/:projectId',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(updateProjectSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    Object.assign(req.project!, req.body);
    await req.project!.save();
    res.json({ success: true, data: req.project });
  })
);

router.delete(
  '/:projectId',
  requireProjectAccess(['owner']),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    req.project!.isArchived = true;
    req.project!.status = 'archived';
    await req.project!.save();
    res.json({ success: true, data: { archived: true } });
  })
);

router.get(
  '/:projectId/dashboard',
  requireProjectAccess(),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const today = new Date().toISOString().slice(0, 10);

    const [
      financials,
      sections,
      todaysWork,
      recentWork,
      latestPurchases,
      recentPayments,
      upcomingMilestones,
      recentStoppages,
      timelinePreview,
    ] = await Promise.all([
      financialService.getFinancialOverview(projectId),
      insightsService.getGridData(projectId, { sortBy: 'order', sortOrder: 'asc' }),
      DailyWorkLog.find({ projectId, workDate: today, isArchived: false })
        .populate('sectionId', 'name color')
        .sort({ createdAt: -1 })
        .lean(),
      DailyWorkLog.find({ projectId, isArchived: false })
        .populate('sectionId', 'name color')
        .sort({ workDate: -1, createdAt: -1 })
        .limit(8)
        .lean(),
      Purchase.find({ projectId, isArchived: false })
        .populate('supplierId', 'name')
        .populate('sectionId', 'name')
        .sort({ purchaseDate: -1, createdAt: -1 })
        .limit(5)
        .lean(),
      Payment.find({ projectId, isReversed: false })
        .sort({ paymentDate: -1, createdAt: -1 })
        .limit(5)
        .lean(),
      Milestone.find({ projectId, isArchived: false, status: { $ne: 'completed' } })
        .sort({ targetDate: 1 })
        .limit(5)
        .lean(),
      WorkStoppage.find({ projectId, isArchived: false })
        .populate('sectionId', 'name')
        .sort({ date: -1 })
        .limit(3)
        .lean(),
      insightsService.getTimeline(projectId, {}),
    ]);

    const activeSections = await ConstructionSection.find({ projectId, isArchived: false }).lean();
    const overallProgress =
      activeSections.length > 0
        ? Math.round(activeSections.reduce((a, s) => a + s.progress, 0) / activeSections.length)
        : 0;

    res.json({
      success: true,
      data: {
        project: req.project,
        overallProgress,
        financials,
        sections,
        todaysWork,
        recentActivities: recentWork,
        latestPurchases,
        recentPayments,
        upcomingMilestones,
        stoppageAlerts: recentStoppages,
        timelinePreview: timelinePreview.slice(0, 10),
      },
    });
  })
);

export default router;
