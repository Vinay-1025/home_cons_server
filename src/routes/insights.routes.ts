import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireProjectAccess } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { Attendance } from '../models/Attendance';
import { ConstructionSection } from '../models/ConstructionSection';
import { DailyWorkLog } from '../models/DailyWorkLog';
import { Milestone } from '../models/Milestone';
import { Notification } from '../models/Notification';
import { WorkStoppage } from '../models/WorkStoppage';
import { financialService } from '../services/financial.service';
import { insightsService } from '../services/insights.service';
import { ExportFormat, ReportType, reportService } from '../services/report.service';
import { ApiError, asyncHandler } from '../utils/errors';

const router = Router({ mergeParams: true });

const milestoneSchema = z.object({
  sectionId: z.string().nullable().optional(),
  title: z.string().min(1).max(180),
  description: z.string().max(1500).optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  completedDate: z.string().optional(),
  status: z.enum(['upcoming', 'in_progress', 'completed', 'delayed']).default('upcoming'),
});

const syncBatchSchema = z.object({
  operations: z.array(
    z.object({
      opId: z.string(),
      entityType: z.enum(['section', 'daily_work', 'stoppage', 'attendance', 'purchase', 'expense', 'payment']),
      payload: z.record(z.unknown()),
    })
  ),
});

router.use(authenticate, requireProjectAccess());

// Grid, Timeline, Calendar, Analytics
router.get(
  '/insights/grid',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const items = await insightsService.getGridData(req.params.projectId as string, {
      status: req.query.status ? String(req.query.status) : undefined,
      sortBy: req.query.sortBy ? String(req.query.sortBy) : undefined,
      sortOrder: req.query.sortOrder === 'desc' ? 'desc' : 'asc',
    });
    res.json({ success: true, data: items });
  })
);

router.get(
  '/insights/timeline',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const events = await insightsService.getTimeline(req.params.projectId as string, {
      sectionId: req.query.sectionId ? String(req.query.sectionId) : undefined,
      startDate: req.query.startDate ? String(req.query.startDate) : undefined,
      endDate: req.query.endDate ? String(req.query.endDate) : undefined,
      eventType: req.query.eventType ? String(req.query.eventType) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
    });
    res.json({ success: true, data: events });
  })
);

router.get(
  '/insights/calendar',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const month = String(req.query.month || new Date().toISOString().slice(0, 7));
    const days = await insightsService.getCalendarMonth(req.params.projectId as string, month);
    res.json({ success: true, data: days });
  })
);

router.get(
  '/insights/calendar/:date',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const details = await insightsService.getCalendarDateDetails(
      req.params.projectId as string,
      req.params.date as string
    );
    res.json({ success: true, data: details });
  })
);

router.get(
  '/insights/analytics',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const analytics = await insightsService.getAnalytics(req.params.projectId as string);
    res.json({ success: true, data: analytics });
  })
);

// Global Search
router.get(
  '/search',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json({
        success: true,
        data: {
          sections: [],
          dailyLogs: [],
          purchases: [],
          suppliers: [],
          workers: [],
          payments: [],
          documents: [],
          photos: [],
        },
      });
      return;
    }
    const results = await insightsService.globalSearch(req.params.projectId as string, q);
    res.json({ success: true, data: results });
  })
);

// Milestones
router.get(
  '/milestones',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const items = await Milestone.find({ projectId: req.params.projectId, isArchived: false })
      .populate('sectionId', 'name color')
      .sort({ targetDate: 1 })
      .lean();
    res.json({ success: true, data: items });
  })
);

router.post(
  '/milestones',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(milestoneSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const item = await Milestone.create({
      ...req.body,
      projectId: req.params.projectId,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: item });
  })
);

router.patch(
  '/milestones/:milestoneId',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(milestoneSchema.partial()),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const item = await Milestone.findOneAndUpdate(
      { _id: req.params.milestoneId, projectId: req.params.projectId, isArchived: false },
      { $set: req.body },
      { new: true }
    );
    if (!item) throw new ApiError(404, 'Milestone not found', 'NOT_FOUND');
    res.json({ success: true, data: item });
  })
);

// Notifications
router.get(
  '/notifications',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const items = await Notification.find({
      projectId: req.params.projectId,
      userId: req.user!.id,
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ success: true, data: items });
  })
);

router.patch(
  '/notifications/:notificationId/read',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    await Notification.updateOne(
      { _id: req.params.notificationId, userId: req.user!.id },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.json({ success: true, data: { read: true } });
  })
);

// Reports & Exports
router.get(
  '/reports/:reportType',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const reportType = req.params.reportType as ReportType;
    const format = (req.query.format as ExportFormat) || 'json';
    const report = await reportService.generateReportData(req.params.projectId as string, reportType, {
      sectionId: req.query.sectionId ? String(req.query.sectionId) : undefined,
      startDate: req.query.startDate ? String(req.query.startDate) : undefined,
      endDate: req.query.endDate ? String(req.query.endDate) : undefined,
    });

    if (format === 'csv') {
      const buf = reportService.toCsv(report);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${reportType}-report.csv"`);
      res.send(buf);
      return;
    }
    if (format === 'xlsx') {
      const buf = await reportService.toExcel(report);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${reportType}-report.xlsx"`);
      res.send(buf);
      return;
    }
    if (format === 'pdf') {
      const buf = await reportService.toPdf(report);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${reportType}-report.pdf"`);
      res.send(buf);
      return;
    }

    res.json({ success: true, data: report });
  })
);

// Offline Sync Batch Processor with idempotency via clientGeneratedId
router.post(
  '/sync/batch',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(syncBatchSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const userId = req.user!.id;
    const results: Array<{
      opId: string;
      status: 'synced' | 'conflict' | 'failed';
      serverId?: string;
      error?: string;
    }> = [];

    for (const op of req.body.operations) {
      try {
        const p = op.payload;
        const clientGeneratedId = String(p.clientGeneratedId || op.opId);

        if (op.entityType === 'section') {
          const existing = await ConstructionSection.findOne({ projectId, clientGeneratedId });
          if (existing) {
            results.push({ opId: op.opId, status: 'synced', serverId: existing._id.toString() });
          } else {
            const created = await ConstructionSection.create({
              ...p,
              projectId,
              clientGeneratedId,
              createdBy: userId,
            });
            results.push({ opId: op.opId, status: 'synced', serverId: created._id.toString() });
          }
        } else if (op.entityType === 'daily_work') {
          const existing = await DailyWorkLog.findOne({ projectId, clientGeneratedId });
          if (existing) {
            results.push({ opId: op.opId, status: 'synced', serverId: existing._id.toString() });
          } else {
            const created = await DailyWorkLog.create({
              ...p,
              projectId,
              clientGeneratedId,
              createdBy: userId,
            });
            results.push({ opId: op.opId, status: 'synced', serverId: created._id.toString() });
          }
        } else if (op.entityType === 'stoppage') {
          const existing = await WorkStoppage.findOne({ projectId, clientGeneratedId });
          if (existing) {
            results.push({ opId: op.opId, status: 'synced', serverId: existing._id.toString() });
          } else {
            const created = await WorkStoppage.create({
              ...p,
              projectId,
              clientGeneratedId,
              createdBy: userId,
            });
            results.push({ opId: op.opId, status: 'synced', serverId: created._id.toString() });
          }
        } else if (op.entityType === 'purchase') {
          const purchase = await financialService.createPurchase(userId, {
            ...(p as Parameters<typeof financialService.createPurchase>[1]),
            projectId,
            clientGeneratedId,
          });
          results.push({ opId: op.opId, status: 'synced', serverId: purchase._id.toString() });
        } else if (op.entityType === 'expense') {
          const expense = await financialService.createStandaloneExpense(userId, {
            ...(p as Parameters<typeof financialService.createStandaloneExpense>[1]),
            projectId,
            clientGeneratedId,
          });
          results.push({ opId: op.opId, status: 'synced', serverId: expense._id.toString() });
        } else if (op.entityType === 'payment') {
          const payment = await financialService.recordPayment(userId, {
            ...(p as Parameters<typeof financialService.recordPayment>[1]),
            projectId,
            clientGeneratedId,
          });
          results.push({ opId: op.opId, status: 'synced', serverId: payment._id.toString() });
        } else if (op.entityType === 'attendance') {
          const existing = await Attendance.findOne({ projectId, clientGeneratedId });
          if (existing) {
            results.push({ opId: op.opId, status: 'synced', serverId: existing._id.toString() });
          } else {
            const created = await Attendance.create({
              ...p,
              projectId,
              clientGeneratedId,
              createdBy: userId,
            });
            results.push({ opId: op.opId, status: 'synced', serverId: created._id.toString() });
          }
        }
      } catch (err) {
        results.push({
          opId: op.opId,
          status: 'failed',
          error: err instanceof Error ? err.message : 'Sync failed',
        });
      }
    }

    res.json({ success: true, data: { results } });
  })
);

export default router;
