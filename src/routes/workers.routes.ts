import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireProjectAccess } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { Attendance, AttendanceType } from '../models/Attendance';
import { Worker } from '../models/Worker';
import { recordAudit } from '../services/audit.service';
import { ApiError, asyncHandler } from '../utils/errors';
import { computePaymentStatus, computePendingAmount, roundMoney } from '../utils/money';

const router = Router({ mergeParams: true });

const workerSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().max(30).optional(),
  workCategory: z.string().min(1).max(80),
  dailyWage: z.number().min(0),
  paymentPreference: z.string().max(60).optional(),
  notes: z.string().max(1000).optional(),
  isActive: z.boolean().default(true),
  clientGeneratedId: z.string().optional(),
});

const attendanceSchema = z.object({
  sectionId: z.string(),
  workerId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  attendanceType: z.enum(['full_day', 'half_day', 'custom_hours', 'absent', 'paid_leave']),
  hoursWorked: z.number().min(0).max(24).optional(),
  overrideWage: z.number().min(0).optional(),
  overrideReason: z.string().max(500).optional(),
  notes: z.string().max(1000).optional(),
  attachments: z.array(z.string()).optional(),
  clientGeneratedId: z.string().optional(),
});

function calculateWageFromType(
  dailyWage: number,
  attendanceType: AttendanceType,
  hoursWorked?: number
): number {
  switch (attendanceType) {
    case 'full_day':
    case 'paid_leave':
      return roundMoney(dailyWage);
    case 'half_day':
      return roundMoney(dailyWage * 0.5);
    case 'custom_hours':
      return roundMoney((dailyWage / 8) * (hoursWorked ?? 0));
    case 'absent':
      return 0;
  }
}

router.use(authenticate, requireProjectAccess());

// Workers Directory
router.get(
  '/workers',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const workers = await Worker.find({ projectId, isArchived: false }).sort({ name: 1 }).lean();

    const stats = await Attendance.aggregate([
      { $match: { projectId: new Types.ObjectId(projectId) } },
      {
        $group: {
          _id: '$workerId',
          daysWorked: { $sum: { $cond: [{ $ne: ['$attendanceType', 'absent'] }, 1, 0] } },
          totalEarned: { $sum: '$finalWage' },
          totalPaid: { $sum: '$amountPaid' },
          pendingWages: { $sum: '$pendingWage' },
        },
      },
    ]);
    const statsMap = new Map(stats.map((s) => [s._id.toString(), s]));

    const enriched = workers.map((w) => {
      const s = statsMap.get(w._id.toString());
      return {
        ...w,
        daysWorked: s?.daysWorked ?? 0,
        totalEarned: roundMoney(s?.totalEarned ?? 0),
        totalPaid: roundMoney(s?.totalPaid ?? 0),
        pendingWages: roundMoney(s?.pendingWages ?? 0),
      };
    });

    res.json({ success: true, data: enriched });
  })
);

router.post(
  '/workers',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(workerSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    if (req.body.clientGeneratedId) {
      const existing = await Worker.findOne({ projectId, clientGeneratedId: req.body.clientGeneratedId });
      if (existing) {
        res.json({ success: true, data: existing });
        return;
      }
    }
    const worker = await Worker.create({
      ...req.body,
      projectId,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: worker });
  })
);

router.patch(
  '/workers/:workerId',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(workerSchema.partial()),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const worker = await Worker.findOneAndUpdate(
      { _id: req.params.workerId, projectId: req.params.projectId, isArchived: false },
      { $set: req.body },
      { new: true }
    );
    if (!worker) throw new ApiError(404, 'Worker not found', 'NOT_FOUND');
    res.json({ success: true, data: worker });
  })
);

router.get(
  '/workers/:workerId/history',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const worker = await Worker.findOne({ _id: req.params.workerId, projectId: req.params.projectId }).lean();
    if (!worker) throw new ApiError(404, 'Worker not found', 'NOT_FOUND');
    const attendance = await Attendance.find({
      projectId: req.params.projectId,
      workerId: req.params.workerId,
    })
      .populate('sectionId', 'name color')
      .sort({ date: -1 })
      .lean();
    res.json({ success: true, data: { worker, attendance } });
  })
);

// Attendance
router.get(
  '/attendance',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const filter: Record<string, unknown> = { projectId: req.params.projectId };
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.workerId) filter.workerId = req.query.workerId;
    if (req.query.date) filter.date = req.query.date;
    const records = await Attendance.find(filter)
      .populate('workerId', 'name workCategory dailyWage')
      .populate('sectionId', 'name color')
      .sort({ date: -1, createdAt: -1 })
      .lean();
    res.json({ success: true, data: records });
  })
);

router.post(
  '/attendance',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(attendanceSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    if (req.body.clientGeneratedId) {
      const existing = await Attendance.findOne({
        projectId,
        clientGeneratedId: req.body.clientGeneratedId,
      });
      if (existing) {
        res.json({ success: true, data: existing });
        return;
      }
    }

    const worker = await Worker.findOne({ _id: req.body.workerId, projectId, isArchived: false });
    if (!worker) throw new ApiError(404, 'Worker not found', 'WORKER_NOT_FOUND');

    const calculatedWage = calculateWageFromType(
      worker.dailyWage,
      req.body.attendanceType,
      req.body.hoursWorked
    );

    const hasOverride = typeof req.body.overrideWage === 'number';
    if (hasOverride && !req.body.overrideReason) {
      throw new ApiError(400, 'Reason is required when overriding calculated wage', 'OVERRIDE_REASON_REQUIRED');
    }

    const finalWage = hasOverride ? roundMoney(req.body.overrideWage) : calculatedWage;
    const auditTrail = hasOverride
      ? [
          {
            previousWage: calculatedWage,
            newWage: finalWage,
            reason: req.body.overrideReason,
            changedBy: new Types.ObjectId(req.user!.id),
            changedAt: new Date(),
          },
        ]
      : [];

    const attendance = await Attendance.create({
      projectId,
      sectionId: req.body.sectionId,
      workerId: req.body.workerId,
      date: req.body.date,
      attendanceType: req.body.attendanceType,
      hoursWorked: req.body.hoursWorked,
      calculatedWage,
      overrideWage: hasOverride ? finalWage : undefined,
      finalWage,
      overrideReason: req.body.overrideReason,
      wageAuditTrail: auditTrail,
      amountPaid: 0,
      pendingWage: finalWage,
      paymentStatus: finalWage === 0 ? 'paid' : 'unpaid',
      notes: req.body.notes,
      attachments: req.body.attachments ?? [],
      clientGeneratedId: req.body.clientGeneratedId,
      createdBy: req.user!.id,
    });

    res.status(201).json({ success: true, data: attendance });
  })
);

router.patch(
  '/attendance/:attendanceId/override-wage',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(
    z.object({
      overrideWage: z.number().min(0),
      reason: z.string().min(2).max(500),
    })
  ),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const attendance = await Attendance.findOne({ _id: req.params.attendanceId, projectId });
    if (!attendance) throw new ApiError(404, 'Attendance record not found', 'NOT_FOUND');

    const previousWage = attendance.finalWage;
    const newWage = roundMoney(req.body.overrideWage);

    attendance.wageAuditTrail.push({
      previousWage,
      newWage,
      reason: req.body.reason,
      changedBy: new Types.ObjectId(req.user!.id),
      changedAt: new Date(),
    });
    attendance.overrideWage = newWage;
    attendance.overrideReason = req.body.reason;
    attendance.finalWage = newWage;
    attendance.pendingWage = computePendingAmount(newWage, attendance.amountPaid);
    attendance.paymentStatus = computePaymentStatus(newWage, attendance.amountPaid);
    await attendance.save();

    await recordAudit({
      projectId,
      userId: req.user!.id,
      action: 'OVERRIDE_ATTENDANCE_WAGE',
      entityType: 'Attendance',
      entityId: attendance._id,
      previousState: { finalWage: previousWage },
      newState: { finalWage: newWage },
      reason: req.body.reason,
    });

    res.json({ success: true, data: attendance });
  })
);

export default router;
