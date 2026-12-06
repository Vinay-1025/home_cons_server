import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireProjectAccess } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { ConstructionSection } from '../models/ConstructionSection';
import { SectionTask } from '../models/SectionTask';
import { recordAudit } from '../services/audit.service';
import { sectionService } from '../services/section.service';
import { ApiError, asyncHandler } from '../utils/errors';

const router = Router({ mergeParams: true });

const createSectionSchema = z.object({
  name: z.string().min(1).max(140),
  description: z.string().max(2000).optional(),
  icon: z.string().max(60).optional(),
  color: z.string().max(30).optional(),
  parentSectionId: z.string().nullable().optional(),
  order: z.number().int().optional(),
  startDate: z.string().optional(),
  expectedCompletionDate: z.string().optional(),
  estimatedBudget: z.number().min(0).default(0),
  status: z.enum(['not_started', 'in_progress', 'on_hold', 'completed', 'archived']).optional(),
  progress: z.number().min(0).max(100).optional(),
  attachments: z.array(z.string()).optional(),
  clientGeneratedId: z.string().optional(),
});

const updateSectionSchema = createSectionSchema.partial();

const reorderSchema = z.object({
  items: z.array(
    z.object({
      sectionId: z.string(),
      order: z.number().int(),
      parentSectionId: z.string().nullable().optional(),
    })
  ),
});

const completeSectionSchema = z.object({
  finalDescription: z.string().max(4000).optional(),
  actualCompletionDate: z.string().optional(),
  finalObservations: z.string().max(3000).optional(),
  issuesResolved: z.string().max(3000).optional(),
  outstandingIssues: z.string().max(3000).optional(),
  finalPhotos: z.array(z.string()).optional(),
  supportingDocuments: z.array(z.string()).optional(),
  completionNotes: z.string().max(3000).optional(),
});

const reopenSchema = z.object({
  reason: z.string().min(2).max(1000).default('Reopened by user'),
});

const taskSchema = z.object({
  title: z.string().min(1).max(180),
  description: z.string().max(2000).optional(),
  status: z.enum(['todo', 'in_progress', 'blocked', 'completed']).default('todo'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  assignedTo: z.string().max(120).optional(),
  dueDate: z.string().optional(),
  order: z.number().int().optional(),
  progressWeight: z.number().min(0).default(1),
  clientGeneratedId: z.string().optional(),
});

router.use(authenticate, requireProjectAccess());

router.get(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const includeArchived = req.query.includeArchived === 'true';
    const filter: Record<string, unknown> = { projectId: req.params.projectId };
    if (!includeArchived) filter.isArchived = false;
    const sections = await ConstructionSection.find(filter).sort({ order: 1, createdAt: 1 }).lean();
    res.json({ success: true, data: sections });
  })
);

router.post(
  '/',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(createSectionSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    if (req.body.clientGeneratedId) {
      const existing = await ConstructionSection.findOne({
        projectId,
        clientGeneratedId: req.body.clientGeneratedId,
      });
      if (existing) {
        res.json({ success: true, data: existing });
        return;
      }
    }

    const maxOrderDoc = await ConstructionSection.findOne({ projectId })
      .sort({ order: -1 })
      .select('order')
      .lean();

    const section = await ConstructionSection.create({
      ...req.body,
      projectId,
      order: req.body.order ?? (maxOrderDoc ? maxOrderDoc.order + 1 : 0),
      createdBy: req.user!.id,
    });

    await recordAudit({
      projectId,
      userId: req.user!.id,
      action: 'CREATE_SECTION',
      entityType: 'ConstructionSection',
      entityId: section._id,
      newState: { name: section.name, estimatedBudget: section.estimatedBudget },
    });

    res.status(201).json({ success: true, data: section });
  })
);

router.patch(
  '/reorder',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(reorderSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    await Promise.all(
      req.body.items.map((item: { sectionId: string; order: number; parentSectionId?: string | null }) =>
        ConstructionSection.updateOne(
          { _id: item.sectionId, projectId },
          {
            $set: {
              order: item.order,
              ...(item.parentSectionId !== undefined ? { parentSectionId: item.parentSectionId } : {}),
            },
          }
        )
      )
    );
    const sections = await ConstructionSection.find({ projectId, isArchived: false })
      .sort({ order: 1 })
      .lean();
    res.json({ success: true, data: sections });
  })
);

router.get(
  '/:sectionId/overview',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const overview = await sectionService.getSectionOverview(
      req.params.projectId as string,
      req.params.sectionId as string
    );
    res.json({ success: true, data: overview });
  })
);

router.get(
  '/:sectionId/tabs',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const tabs = await sectionService.getSectionTabRecords(
      req.params.projectId as string,
      req.params.sectionId as string
    );
    res.json({ success: true, data: tabs });
  })
);

router.patch(
  '/:sectionId',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(updateSectionSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const section = await ConstructionSection.findOne({
      _id: req.params.sectionId,
      projectId: req.params.projectId,
    });
    if (!section) throw new ApiError(404, 'Section not found', 'SECTION_NOT_FOUND');

    Object.assign(section, req.body);
    await section.save();
    res.json({ success: true, data: section });
  })
);

router.post(
  '/:sectionId/archive',
  requireProjectAccess(['owner', 'administrator']),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const section = await ConstructionSection.findOneAndUpdate(
      { _id: req.params.sectionId, projectId: req.params.projectId },
      { $set: { isArchived: true, status: 'archived' } },
      { new: true }
    );
    if (!section) throw new ApiError(404, 'Section not found', 'SECTION_NOT_FOUND');
    res.json({ success: true, data: section });
  })
);

router.post(
  '/:sectionId/complete',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(completeSectionSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const result = await sectionService.completeSection(
      req.params.projectId as string,
      req.params.sectionId as string,
      req.user!.id,
      req.body
    );
    res.json({ success: true, data: result });
  })
);

router.post(
  '/:sectionId/reopen',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(reopenSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const section = await sectionService.reopenSection(
      req.params.projectId as string,
      req.params.sectionId as string,
      req.user!.id,
      req.body.reason
    );
    res.json({ success: true, data: section });
  })
);

// Section Tasks
router.get(
  '/:sectionId/tasks',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const tasks = await SectionTask.find({
      projectId: req.params.projectId,
      sectionId: req.params.sectionId,
      isArchived: false,
    })
      .sort({ order: 1, createdAt: 1 })
      .lean();
    res.json({ success: true, data: tasks });
  })
);

router.post(
  '/:sectionId/tasks',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(taskSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const sectionId = req.params.sectionId as string;
    const task = await SectionTask.create({
      ...req.body,
      projectId,
      sectionId,
      completedAt: req.body.status === 'completed' ? new Date() : undefined,
      createdBy: req.user!.id,
    });
    const newProgress = await sectionService.recalculateProgressFromTasks(projectId, sectionId);
    res.status(201).json({ success: true, data: { task, sectionProgress: newProgress } });
  })
);

router.patch(
  '/:sectionId/tasks/:taskId',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(taskSchema.partial()),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const sectionId = req.params.sectionId as string;
    const task = await SectionTask.findOne({ _id: req.params.taskId, projectId, sectionId });
    if (!task) throw new ApiError(404, 'Task not found', 'TASK_NOT_FOUND');

    Object.assign(task, req.body);
    if (req.body.status === 'completed' && !task.completedAt) {
      task.completedAt = new Date();
    } else if (req.body.status && req.body.status !== 'completed') {
      task.completedAt = undefined;
    }
    await task.save();
    const newProgress = await sectionService.recalculateProgressFromTasks(projectId, sectionId);
    res.json({ success: true, data: { task, sectionProgress: newProgress } });
  })
);

router.delete(
  '/:sectionId/tasks/:taskId',
  requireProjectAccess(['owner', 'administrator']),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const sectionId = req.params.sectionId as string;
    await SectionTask.updateOne(
      { _id: req.params.taskId, projectId, sectionId },
      { $set: { isArchived: true } }
    );
    const newProgress = await sectionService.recalculateProgressFromTasks(projectId, sectionId);
    res.json({ success: true, data: { deleted: true, sectionProgress: newProgress } });
  })
);

export default router;
