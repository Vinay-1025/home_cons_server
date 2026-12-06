import { Types } from 'mongoose';
import { Attendance } from '../models/Attendance';
import { Attachment } from '../models/Attachment';
import { ConstructionSection } from '../models/ConstructionSection';
import { DailyWorkLog } from '../models/DailyWorkLog';
import { ProjectDocument } from '../models/Document';
import { Expense } from '../models/Expense';
import { Purchase } from '../models/Purchase';
import { SectionTask } from '../models/SectionTask';
import { WorkCompletionSummary } from '../models/WorkCompletionSummary';
import { WorkStoppage } from '../models/WorkStoppage';
import { ApiError } from '../utils/errors';
import { roundMoney } from '../utils/money';
import { recordAudit } from './audit.service';
import { financialService } from './financial.service';

export class SectionService {
  async getSectionOverview(projectId: string, sectionId: string) {
    const section = await ConstructionSection.findOne({ _id: sectionId, projectId });
    if (!section) throw new ApiError(404, 'Construction section not found', 'SECTION_NOT_FOUND');

    const [
      financials,
      workLogs,
      stoppages,
      tasks,
      photoCount,
      docCount,
      latestCompletion,
      childSections,
    ] = await Promise.all([
      financialService.getFinancialOverview(projectId, sectionId),
      DailyWorkLog.find({ projectId, sectionId, isArchived: false }).select('workDate').lean(),
      WorkStoppage.find({ projectId, sectionId, isArchived: false }).select('date').lean(),
      SectionTask.find({ projectId, sectionId, isArchived: false }).select('status').lean(),
      Attachment.countDocuments({ projectId, sectionId, isArchived: false, mimeType: /^image\// }),
      ProjectDocument.countDocuments({ projectId, sectionId, isArchived: false }),
      WorkCompletionSummary.findOne({ projectId, sectionId, isLatest: true }).lean(),
      ConstructionSection.find({ projectId, parentSectionId: sectionId, isArchived: false })
        .sort({ order: 1 })
        .lean(),
    ]);

    const uniqueWorkDays = new Set(workLogs.map((w) => w.workDate)).size;
    const uniqueStoppedDays = new Set(stoppages.map((s) => s.date)).size;
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === 'completed').length;

    return {
      section,
      childSections,
      metrics: {
        budget: roundMoney(section.estimatedBudget),
        expensesIncurred: financials.totalExpensesIncurred,
        moneyPaid: financials.totalMoneyPaid,
        pendingPayments: financials.pendingPayments,
        remainingBudget: roundMoney(section.estimatedBudget - financials.totalExpensesIncurred),
        materialCost: financials.totalMaterialCost,
        labourCost: financials.totalLabourCost,
        otherExpenses: roundMoney(financials.contractorCost + financials.otherExpenses),
        workdaysCount: uniqueWorkDays,
        stoppedDaysCount: uniqueStoppedDays,
        totalLogsCount: workLogs.length,
        totalTasks,
        completedTasks,
        photoCount,
        documentCount: docCount,
      },
      latestCompletion,
    };
  }

  async completeSection(
    projectId: string,
    sectionId: string,
    userId: string,
    input: {
      finalDescription?: string;
      actualCompletionDate?: string;
      finalObservations?: string;
      issuesResolved?: string;
      outstandingIssues?: string;
      finalPhotos?: string[];
      supportingDocuments?: string[];
      completionNotes?: string;
    }
  ) {
    const section = await ConstructionSection.findOne({ _id: sectionId, projectId });
    if (!section) throw new ApiError(404, 'Section not found', 'SECTION_NOT_FOUND');

    const overview = await this.getSectionOverview(projectId, sectionId);
    const completionDate = input.actualCompletionDate ? new Date(input.actualCompletionDate) : new Date();
    const startRef = section.startDate ?? section.createdAt;
    const durationDays = Math.max(
      1,
      Math.ceil((completionDate.getTime() - new Date(startRef).getTime()) / (1000 * 60 * 60 * 24))
    );

    // Mark previous completion summaries as non-latest while preserving all historical summaries
    await WorkCompletionSummary.updateMany(
      { projectId, sectionId, isLatest: true },
      { $set: { isLatest: false } }
    );

    const summary = await WorkCompletionSummary.create({
      projectId,
      sectionId,
      finalDescription: input.finalDescription,
      actualCompletionDate: completionDate,
      totalDurationDays: durationDays,
      totalWorkingDays: overview.metrics.workdaysCount,
      totalStoppedDays: overview.metrics.stoppedDaysCount,
      totalLabourExpense: overview.metrics.labourCost,
      totalMaterialExpense: overview.metrics.materialCost,
      otherExpense: overview.metrics.otherExpenses,
      totalSectionCost: overview.metrics.expensesIncurred,
      originalBudget: roundMoney(section.estimatedBudget),
      budgetVariance: roundMoney(section.estimatedBudget - overview.metrics.expensesIncurred),
      finalObservations: input.finalObservations,
      issuesResolved: input.issuesResolved,
      outstandingIssues: input.outstandingIssues,
      finalPhotos: input.finalPhotos ?? [],
      supportingDocuments: input.supportingDocuments ?? [],
      completionNotes: input.completionNotes,
      isLatest: true,
      createdBy: userId,
    });

    const previousState = { status: section.status, progress: section.progress };
    section.status = 'completed';
    section.progress = 100;
    section.actualCompletionDate = completionDate;
    section.completedAt = completionDate;
    await section.save();

    await recordAudit({
      projectId,
      userId,
      action: 'COMPLETE_SECTION',
      entityType: 'ConstructionSection',
      entityId: section._id,
      previousState,
      newState: { status: section.status, progress: 100, summaryId: summary._id },
    });

    return { section, summary };
  }

  async reopenSection(projectId: string, sectionId: string, userId: string, reason: string) {
    const section = await ConstructionSection.findOne({ _id: sectionId, projectId });
    if (!section) throw new ApiError(404, 'Section not found', 'SECTION_NOT_FOUND');
    if (section.status !== 'completed') {
      throw new ApiError(400, 'Only completed sections can be reopened', 'INVALID_SECTION_STATE');
    }

    const now = new Date();
    const previousState = {
      status: section.status,
      progress: section.progress,
      actualCompletionDate: section.actualCompletionDate,
    };

    // Preserve historical WorkCompletionSummary records; record reopen metadata
    await WorkCompletionSummary.updateMany(
      { projectId, sectionId, isLatest: true },
      { $set: { reopenedAt: now, reopenReason: reason, reopenedBy: new Types.ObjectId(userId) } }
    );

    section.status = 'in_progress';
    section.reopenedAt = now;
    section.reopenCount += 1;
    await section.save();

    await recordAudit({
      projectId,
      userId,
      action: 'REOPEN_SECTION',
      entityType: 'ConstructionSection',
      entityId: section._id,
      previousState,
      newState: { status: section.status, reopenCount: section.reopenCount },
      reason,
    });

    return section;
  }

  async recalculateProgressFromTasks(projectId: string, sectionId: string): Promise<number> {
    const tasks = await SectionTask.find({ projectId, sectionId, isArchived: false }).lean();
    if (tasks.length === 0) return 0;
    const totalWeight = tasks.reduce((acc, t) => acc + (t.progressWeight || 1), 0);
    const doneWeight = tasks
      .filter((t) => t.status === 'completed')
      .reduce((acc, t) => acc + (t.progressWeight || 1), 0);
    const pct = totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0;
    await ConstructionSection.updateOne(
      { _id: sectionId, projectId, status: { $ne: 'completed' } },
      { $set: { progress: pct, status: pct > 0 ? 'in_progress' : 'not_started' } }
    );
    return pct;
  }

  async getSectionTabRecords(projectId: string, sectionId: string) {
    const filter = { projectId, sectionId };
    const [workLogs, stoppages, tasks, purchases, attendance, expenses, attachments, documents, summaries] =
      await Promise.all([
        DailyWorkLog.find({ ...filter, isArchived: false })
          .populate('workersInvolved', 'name workCategory')
          .sort({ workDate: -1, createdAt: -1 })
          .lean(),
        WorkStoppage.find({ ...filter, isArchived: false }).sort({ date: -1 }).lean(),
        SectionTask.find({ ...filter, isArchived: false }).sort({ order: 1, createdAt: 1 }).lean(),
        Purchase.find({ ...filter, isArchived: false })
          .populate('supplierId', 'name phone')
          .sort({ purchaseDate: -1 })
          .lean(),
        Attendance.find(filter)
          .populate('workerId', 'name workCategory dailyWage')
          .sort({ date: -1 })
          .lean(),
        Expense.find({ ...filter, isArchived: false }).sort({ date: -1 }).lean(),
        Attachment.find({ ...filter, isArchived: false }).sort({ capturedAt: -1 }).lean(),
        ProjectDocument.find({ ...filter, isArchived: false })
          .populate('attachmentId')
          .sort({ createdAt: -1 })
          .lean(),
        WorkCompletionSummary.find(filter).sort({ createdAt: -1 }).lean(),
      ]);

    return {
      workLogs,
      stoppages,
      tasks,
      purchases,
      attendance,
      expenses,
      attachments,
      documents,
      summaries,
    };
  }
}

export const sectionService = new SectionService();
