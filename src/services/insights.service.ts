import { Types } from 'mongoose';
import { Attendance } from '../models/Attendance';
import { Attachment } from '../models/Attachment';
import { ConstructionSection } from '../models/ConstructionSection';
import { DailyWorkLog } from '../models/DailyWorkLog';
import { ProjectDocument } from '../models/Document';
import { Expense } from '../models/Expense';
import { FinancialTransaction } from '../models/FinancialTransaction';
import { Milestone } from '../models/Milestone';
import { Payment } from '../models/Payment';
import { Project } from '../models/Project';
import { Purchase } from '../models/Purchase';
import { Supplier } from '../models/Supplier';
import { WorkCompletionSummary } from '../models/WorkCompletionSummary';
import { WorkStoppage } from '../models/WorkStoppage';
import { Worker } from '../models/Worker';
import { ApiError } from '../utils/errors';
import { roundMoney } from '../utils/money';
import { financialService } from './financial.service';

export interface TimelineEvent {
  id: string;
  eventType:
    | 'section_created'
    | 'work_started'
    | 'daily_activity'
    | 'material_delivery'
    | 'labour_activity'
    | 'work_stoppage'
    | 'milestone'
    | 'completion';
  date: string;
  timestamp: string;
  title: string;
  subtitle?: string;
  sectionId?: string | null;
  sectionName?: string;
  status?: string;
  amount?: number;
  metadata?: Record<string, unknown>;
}

export class InsightsService {
  async getGridData(
    projectId: string,
    filters: { status?: string; sortBy?: string; sortOrder?: 'asc' | 'desc' }
  ) {
    const query: Record<string, unknown> = { projectId, isArchived: false };
    if (filters.status && filters.status !== 'all') {
      query.status = filters.status;
    }

    const sections = await ConstructionSection.find(query).sort({ order: 1, createdAt: 1 }).lean();
    const enriched = await Promise.all(
      sections.map(async (sec) => {
        const fin = await financialService.getFinancialOverview(projectId, sec._id.toString());
        return {
          ...sec,
          spentAmount: fin.totalExpensesIncurred,
          paidAmount: fin.totalMoneyPaid,
          pendingAmount: fin.pendingPayments,
          remainingBudget: roundMoney(sec.estimatedBudget - fin.totalExpensesIncurred),
        };
      })
    );

    const sortBy = filters.sortBy || 'order';
    const dir = filters.sortOrder === 'desc' ? -1 : 1;
    enriched.sort((a, b) => {
      if (sortBy === 'progress') return (a.progress - b.progress) * dir;
      if (sortBy === 'budget') return (a.estimatedBudget - b.estimatedBudget) * dir;
      if (sortBy === 'spent') return (a.spentAmount - b.spentAmount) * dir;
      if (sortBy === 'startDate') {
        return (
          ((a.startDate ? new Date(a.startDate).getTime() : 0) -
            (b.startDate ? new Date(b.startDate).getTime() : 0)) *
          dir
        );
      }
      if (sortBy === 'expectedCompletionDate') {
        return (
          ((a.expectedCompletionDate ? new Date(a.expectedCompletionDate).getTime() : 0) -
            (b.expectedCompletionDate ? new Date(b.expectedCompletionDate).getTime() : 0)) *
          dir
        );
      }
      return (a.order - b.order) * dir;
    });

    return enriched;
  }

  async getTimeline(
    projectId: string,
    filters: {
      sectionId?: string;
      startDate?: string;
      endDate?: string;
      eventType?: string;
      status?: string;
    }
  ): Promise<TimelineEvent[]> {
    const sections = await ConstructionSection.find({ projectId }).lean();
    const secMap = new Map(sections.map((s) => [s._id.toString(), s.name]));
    const secFilter = filters.sectionId ? { sectionId: filters.sectionId } : {};

    const [workLogs, stoppages, purchases, attendance, milestones, completions] = await Promise.all([
      DailyWorkLog.find({ projectId, isArchived: false, ...secFilter }).lean(),
      WorkStoppage.find({ projectId, isArchived: false, ...secFilter }).lean(),
      Purchase.find({ projectId, isArchived: false, ...secFilter }).populate('supplierId', 'name').lean(),
      Attendance.find({ projectId, ...secFilter }).populate('workerId', 'name workCategory').lean(),
      Milestone.find({ projectId, isArchived: false, ...secFilter }).lean(),
      WorkCompletionSummary.find({ projectId, ...secFilter }).lean(),
    ]);

    const events: TimelineEvent[] = [];

    for (const sec of sections) {
      if (filters.sectionId && sec._id.toString() !== filters.sectionId) continue;
      const createdDay = new Date(sec.createdAt).toISOString().slice(0, 10);
      events.push({
        id: `sec-${sec._id.toString()}`,
        eventType: 'section_created',
        date: createdDay,
        timestamp: new Date(sec.createdAt).toISOString(),
        title: `Section created: ${sec.name}`,
        subtitle: sec.description,
        sectionId: sec._id.toString(),
        sectionName: sec.name,
        status: sec.status,
      });
      if (sec.startDate) {
        const startDay = new Date(sec.startDate).toISOString().slice(0, 10);
        events.push({
          id: `sec-start-${sec._id.toString()}`,
          eventType: 'work_started',
          date: startDay,
          timestamp: new Date(sec.startDate).toISOString(),
          title: `Work started: ${sec.name}`,
          sectionId: sec._id.toString(),
          sectionName: sec.name,
          status: sec.status,
        });
      }
    }

    for (const log of workLogs) {
      events.push({
        id: `log-${log._id.toString()}`,
        eventType: 'daily_activity',
        date: log.workDate,
        timestamp: new Date(log.createdAt).toISOString(),
        title: log.title,
        subtitle: log.description || log.category,
        sectionId: log.sectionId.toString(),
        sectionName: secMap.get(log.sectionId.toString()),
        status: log.status,
        metadata: { progressPercentage: log.progressPercentage, quantity: log.quantityCompleted, unit: log.measurementUnit },
      });
    }

    for (const st of stoppages) {
      events.push({
        id: `stop-${st._id.toString()}`,
        eventType: 'work_stoppage',
        date: st.date,
        timestamp: new Date(st.createdAt).toISOString(),
        title: `Work Stopped (${st.reason.replace(/_/g, ' ')})`,
        subtitle: st.description,
        sectionId: st.sectionId ? st.sectionId.toString() : null,
        sectionName: st.sectionId ? secMap.get(st.sectionId.toString()) : 'Entire Project',
        status: 'stopped',
      });
    }

    for (const pur of purchases) {
      const supName = (pur.supplierId as { name?: string } | null)?.name || pur.supplierName || 'Supplier';
      events.push({
        id: `pur-${pur._id.toString()}`,
        eventType: 'material_delivery',
        date: pur.purchaseDate,
        timestamp: new Date(pur.createdAt).toISOString(),
        title: `Material Purchase: ${pur.items.map((i) => i.materialName).join(', ')}`,
        subtitle: `From ${supName}`,
        sectionId: pur.sectionId ? pur.sectionId.toString() : null,
        sectionName: pur.sectionId ? secMap.get(pur.sectionId.toString()) : 'General Project',
        status: pur.paymentStatus,
        amount: pur.totalAmount,
      });
    }

    // Group attendance by date + section for cleaner timeline
    const attGroup = new Map<string, { date: string; sectionId: string; count: number; totalWage: number }>();
    for (const att of attendance) {
      if (att.attendanceType === 'absent') continue;
      const key = `${att.date}:${att.sectionId.toString()}`;
      const existing = attGroup.get(key) ?? {
        date: att.date,
        sectionId: att.sectionId.toString(),
        count: 0,
        totalWage: 0,
      };
      existing.count += 1;
      existing.totalWage = roundMoney(existing.totalWage + att.finalWage);
      attGroup.set(key, existing);
    }
    for (const [key, grp] of attGroup.entries()) {
      events.push({
        id: `att-${key}`,
        eventType: 'labour_activity',
        date: grp.date,
        timestamp: `${grp.date}T18:00:00.000Z`,
        title: `${grp.count} worker${grp.count === 1 ? '' : 's'} attended`,
        sectionId: grp.sectionId,
        sectionName: secMap.get(grp.sectionId),
        status: 'logged',
        amount: grp.totalWage,
      });
    }

    for (const ms of milestones) {
      events.push({
        id: `ms-${ms._id.toString()}`,
        eventType: 'milestone',
        date: ms.targetDate,
        timestamp: `${ms.targetDate}T09:00:00.000Z`,
        title: `Milestone: ${ms.title}`,
        subtitle: ms.description,
        sectionId: ms.sectionId ? ms.sectionId.toString() : null,
        sectionName: ms.sectionId ? secMap.get(ms.sectionId.toString()) : 'Project',
        status: ms.status,
      });
    }

    for (const comp of completions) {
      const compDate = new Date(comp.actualCompletionDate).toISOString().slice(0, 10);
      events.push({
        id: `comp-${comp._id.toString()}`,
        eventType: 'completion',
        date: compDate,
        timestamp: new Date(comp.actualCompletionDate).toISOString(),
        title: `Completed: ${secMap.get(comp.sectionId.toString()) ?? 'Section'}`,
        subtitle: comp.finalDescription,
        sectionId: comp.sectionId.toString(),
        sectionName: secMap.get(comp.sectionId.toString()),
        status: 'completed',
        amount: comp.totalSectionCost,
      });
    }

    const filtered = events.filter((ev) => {
      if (filters.startDate && ev.date < filters.startDate) return false;
      if (filters.endDate && ev.date > filters.endDate) return false;
      if (filters.eventType && filters.eventType !== 'all' && ev.eventType !== filters.eventType) return false;
      if (filters.status && filters.status !== 'all' && ev.status !== filters.status) return false;
      return true;
    });

    filtered.sort((a, b) => (a.date === b.date ? b.timestamp.localeCompare(a.timestamp) : b.date.localeCompare(a.date)));
    return filtered;
  }

  async getCalendarMonth(projectId: string, monthPrefix: string) {
    // monthPrefix: YYYY-MM
    const dateRegex = new RegExp(`^${monthPrefix}`);
    const [workLogs, stoppages, purchases, payments, milestones, sections] = await Promise.all([
      DailyWorkLog.find({ projectId, isArchived: false, workDate: dateRegex }).lean(),
      WorkStoppage.find({ projectId, isArchived: false, date: dateRegex }).lean(),
      Purchase.find({ projectId, isArchived: false, purchaseDate: dateRegex }).lean(),
      Payment.find({ projectId, isReversed: false, paymentDate: dateRegex }).lean(),
      Milestone.find({ projectId, isArchived: false, targetDate: dateRegex }).lean(),
      ConstructionSection.find({ projectId, isArchived: false }).lean(),
    ]);

    const dayMap = new Map<
      string,
      {
        date: string;
        dayStatus: 'working' | 'partial' | 'stopped' | 'empty';
        workCount: number;
        stoppageCount: number;
        purchaseCount: number;
        paymentCount: number;
        milestoneCount: number;
        completionCount: number;
      }
    >();

    const ensureDay = (date: string) => {
      if (!dayMap.has(date)) {
        dayMap.set(date, {
          date,
          dayStatus: 'empty',
          workCount: 0,
          stoppageCount: 0,
          purchaseCount: 0,
          paymentCount: 0,
          milestoneCount: 0,
          completionCount: 0,
        });
      }
      return dayMap.get(date)!;
    };

    for (const w of workLogs) ensureDay(w.workDate).workCount += 1;
    for (const s of stoppages) ensureDay(s.date).stoppageCount += 1;
    for (const p of purchases) ensureDay(p.purchaseDate).purchaseCount += 1;
    for (const pay of payments) ensureDay(pay.paymentDate).paymentCount += 1;
    for (const m of milestones) ensureDay(m.targetDate).milestoneCount += 1;
    for (const sec of sections) {
      if (sec.expectedCompletionDate) {
        const d = new Date(sec.expectedCompletionDate).toISOString().slice(0, 10);
        if (d.startsWith(monthPrefix)) ensureDay(d).completionCount += 1;
      }
      if (sec.actualCompletionDate) {
        const d = new Date(sec.actualCompletionDate).toISOString().slice(0, 10);
        if (d.startsWith(monthPrefix)) ensureDay(d).completionCount += 1;
      }
    }

    for (const entry of dayMap.values()) {
      if (entry.workCount > 0 && entry.stoppageCount > 0) {
        entry.dayStatus = 'partial';
      } else if (entry.stoppageCount > 0 && entry.workCount === 0) {
        entry.dayStatus = 'stopped';
      } else if (entry.workCount > 0) {
        entry.dayStatus = 'working';
      }
    }

    return Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  }

  async getCalendarDateDetails(projectId: string, date: string) {
    const [workLogs, stoppages, purchases, payments, attendance, milestones] = await Promise.all([
      DailyWorkLog.find({ projectId, isArchived: false, workDate: date })
        .populate('sectionId', 'name color')
        .populate('workersInvolved', 'name workCategory')
        .lean(),
      WorkStoppage.find({ projectId, isArchived: false, date })
        .populate('sectionId', 'name color')
        .lean(),
      Purchase.find({ projectId, isArchived: false, purchaseDate: date })
        .populate('sectionId', 'name')
        .populate('supplierId', 'name')
        .lean(),
      Payment.find({ projectId, isReversed: false, paymentDate: date }).lean(),
      Attendance.find({ projectId, date })
        .populate('workerId', 'name workCategory')
        .populate('sectionId', 'name')
        .lean(),
      Milestone.find({ projectId, isArchived: false, targetDate: date }).lean(),
    ]);

    return { date, workLogs, stoppages, purchases, payments, attendance, milestones };
  }

  async getAnalytics(projectId: string) {
    const project = await Project.findById(projectId).lean();
    if (!project) throw new ApiError(404, 'Project not found', 'PROJECT_NOT_FOUND');

    const projObjId = new Types.ObjectId(projectId);
    const [sections, financialOverview, workLogs, stoppages, labourTrendsAgg, materialTrendsAgg, milestones] =
      await Promise.all([
        ConstructionSection.find({ projectId, isArchived: false }).sort({ order: 1 }).lean(),
        financialService.getFinancialOverview(projectId),
        DailyWorkLog.find({ projectId, isArchived: false }).select('workDate sectionId').lean(),
        WorkStoppage.find({ projectId, isArchived: false }).select('date reason').lean(),
        Attendance.aggregate([
          { $match: { projectId: projObjId } },
          {
            $group: {
              _id: { $substr: ['$date', 0, 7] },
              totalLabourCost: { $sum: '$finalWage' },
              attendanceCount: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ]),
        Purchase.aggregate([
          { $match: { projectId: projObjId, isArchived: false } },
          {
            $group: {
              _id: { $substr: ['$purchaseDate', 0, 7] },
              totalMaterialCost: { $sum: '$totalAmount' },
              purchaseCount: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ]),
        Milestone.find({ projectId, isArchived: false, status: { $ne: 'completed' } })
          .sort({ targetDate: 1 })
          .limit(10)
          .lean(),
      ]);

    const sectionAnalytics = await Promise.all(
      sections.map(async (sec) => {
        const fin = await financialService.getFinancialOverview(projectId, sec._id.toString());
        return {
          sectionId: sec._id.toString(),
          name: sec.name,
          color: sec.color,
          status: sec.status,
          progress: sec.progress,
          estimatedBudget: roundMoney(sec.estimatedBudget),
          spentAmount: fin.totalExpensesIncurred,
          variance: roundMoney(sec.estimatedBudget - fin.totalExpensesIncurred),
          startDate: sec.startDate,
          expectedCompletionDate: sec.expectedCompletionDate,
          actualCompletionDate: sec.actualCompletionDate,
        };
      })
    );

    const totalProjectProgress =
      sections.length > 0
        ? Math.round(sections.reduce((acc, s) => acc + s.progress, 0) / sections.length)
        : 0;

    const workingDaySet = new Set(workLogs.map((w) => w.workDate));
    const stoppedDaySet = new Set(stoppages.map((s) => s.date));

    const costPerSqFt =
      project.areaSqFt && project.areaSqFt > 0
        ? roundMoney(financialOverview.totalExpensesIncurred / project.areaSqFt)
        : null;

    const todayStr = new Date().toISOString().slice(0, 10);
    const upcomingSectionDeadlines = sections
      .filter((s) => s.expectedCompletionDate && s.status !== 'completed')
      .map((s) => ({
        type: 'section_completion',
        id: s._id.toString(),
        title: s.name,
        targetDate: new Date(s.expectedCompletionDate!).toISOString().slice(0, 10),
        status: s.status,
      }))
      .filter((d) => d.targetDate >= todayStr);

    const upcomingDeadlines = [
      ...milestones.map((m) => ({
        type: 'milestone',
        id: m._id.toString(),
        title: m.title,
        targetDate: m.targetDate,
        status: m.status,
      })),
      ...upcomingSectionDeadlines,
    ].sort((a, b) => a.targetDate.localeCompare(b.targetDate));

    return {
      totalProjectProgress,
      sectionProgress: sectionAnalytics,
      workingDaysCount: workingDaySet.size,
      stoppedDaysCount: stoppedDaySet.size,
      financialSummary: financialOverview,
      monthlySpending: financialOverview.monthlyExpenditure,
      labourCostTrends: labourTrendsAgg.map((l) => ({
        month: l._id,
        cost: roundMoney(l.totalLabourCost),
        attendanceCount: l.attendanceCount,
      })),
      materialCostTrends: materialTrendsAgg.map((m) => ({
        month: m._id,
        cost: roundMoney(m.totalMaterialCost),
        purchaseCount: m.purchaseCount,
      })),
      costPerSqFt,
      upcomingDeadlines,
    };
  }

  async globalSearch(projectId: string, q: string) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [sections, dailyLogs, purchases, suppliers, workers, payments, documents, photos] =
      await Promise.all([
        ConstructionSection.find({ projectId, isArchived: false, $or: [{ name: regex }, { description: regex }] })
          .limit(15)
          .lean(),
        DailyWorkLog.find({ projectId, isArchived: false, $or: [{ title: regex }, { description: regex }, { category: regex }, { notes: regex }] })
          .populate('sectionId', 'name')
          .limit(15)
          .lean(),
        Purchase.find({ projectId, isArchived: false, $or: [{ supplierName: regex }, { invoiceNumber: regex }, { 'items.materialName': regex }] })
          .limit(15)
          .lean(),
        Supplier.find({ projectId, isArchived: false, $or: [{ name: regex }, { contactPerson: regex }] })
          .limit(15)
          .lean(),
        Worker.find({ projectId, isArchived: false, $or: [{ name: regex }, { workCategory: regex }] })
          .limit(15)
          .lean(),
        Payment.find({ projectId, isReversed: false, $or: [{ partyName: regex }, { referenceNumber: regex }, { notes: regex }] })
          .limit(15)
          .lean(),
        ProjectDocument.find({ projectId, isArchived: false, $or: [{ title: regex }, { notes: regex }] })
          .limit(15)
          .lean(),
        Attachment.find({ projectId, isArchived: false, mimeType: /^image\//, $or: [{ caption: regex }, { fileName: regex }] })
          .limit(15)
          .lean(),
      ]);

    return { sections, dailyLogs, purchases, suppliers, workers, payments, documents, photos };
  }
}

export const insightsService = new InsightsService();
