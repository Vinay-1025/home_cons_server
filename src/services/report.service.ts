import { stringify } from 'csv-stringify/sync';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Attendance } from '../models/Attendance';
import { Attachment } from '../models/Attachment';
import { ConstructionSection } from '../models/ConstructionSection';
import { DailyWorkLog } from '../models/DailyWorkLog';
import { Expense } from '../models/Expense';
import { FinancialTransaction } from '../models/FinancialTransaction';
import { Payment } from '../models/Payment';
import { Project } from '../models/Project';
import { Purchase } from '../models/Purchase';
import { WorkCompletionSummary } from '../models/WorkCompletionSummary';
import { WorkStoppage } from '../models/WorkStoppage';
import { ApiError } from '../utils/errors';
import { roundMoney } from '../utils/money';
import { financialService } from './financial.service';
import { insightsService } from './insights.service';

export type ReportType =
  | 'overall'
  | 'section'
  | 'daily_work'
  | 'weekly'
  | 'monthly'
  | 'work_stoppage'
  | 'labour'
  | 'material_purchase'
  | 'supplier'
  | 'expense'
  | 'cash_flow'
  | 'outstanding_payment'
  | 'budget_variance'
  | 'completion';

export type ExportFormat = 'json' | 'csv' | 'xlsx' | 'pdf';

export interface GeneratedReport {
  title: string;
  reportType: ReportType;
  generatedAt: string;
  currency: string;
  dateRange: { startDate?: string; endDate?: string };
  summary: Record<string, unknown>;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, unknown>>;
  photos?: Array<{ caption?: string; capturedAt: Date; storageKey: string }>;
}

export class ReportService {
  async generateReportData(
    projectId: string,
    reportType: ReportType,
    filters: { sectionId?: string; startDate?: string; endDate?: string }
  ): Promise<GeneratedReport> {
    const project = await Project.findById(projectId).lean();
    if (!project) throw new ApiError(404, 'Project not found', 'PROJECT_NOT_FOUND');

    const dateFilter = (field: string) => {
      if (!filters.startDate && !filters.endDate) return {};
      const cond: Record<string, string> = {};
      if (filters.startDate) cond.$gte = filters.startDate;
      if (filters.endDate) cond.$lte = filters.endDate;
      return { [field]: cond };
    };
    const secFilter = filters.sectionId ? { sectionId: filters.sectionId } : {};

    if (reportType === 'overall' || reportType === 'budget_variance') {
      const analytics = await insightsService.getAnalytics(projectId);
      return {
        title: `${project.name} - ${reportType === 'budget_variance' ? 'Budget Variance Report' : 'Overall Construction Report'}`,
        reportType,
        generatedAt: new Date().toISOString(),
        currency: project.currency,
        dateRange: { startDate: filters.startDate, endDate: filters.endDate },
        summary: {
          projectName: project.name,
          totalProgressPercent: analytics.totalProjectProgress,
          workingDays: analytics.workingDaysCount,
          stoppedDays: analytics.stoppedDaysCount,
          ...analytics.financialSummary,
        },
        columns: [
          { key: 'name', label: 'Section' },
          { key: 'status', label: 'Status' },
          { key: 'progress', label: 'Progress (%)' },
          { key: 'estimatedBudget', label: 'Budget' },
          { key: 'spentAmount', label: 'Spent' },
          { key: 'variance', label: 'Variance' },
        ],
        rows: analytics.sectionProgress.map((s) => ({
          name: s.name,
          status: s.status,
          progress: s.progress,
          estimatedBudget: s.estimatedBudget,
          spentAmount: s.spentAmount,
          variance: s.variance,
        })),
      };
    }

    if (reportType === 'section' || reportType === 'completion') {
      const [sections, summaries, photos] = await Promise.all([
        ConstructionSection.find({ projectId, isArchived: false, ...(filters.sectionId ? { _id: filters.sectionId } : {}) }).lean(),
        WorkCompletionSummary.find({ projectId, ...secFilter, isLatest: true }).lean(),
        Attachment.find({ projectId, ...secFilter, isArchived: false, mimeType: /^image\// })
          .sort({ capturedAt: -1 })
          .limit(20)
          .lean(),
      ]);
      const summaryBySec = new Map(summaries.map((s) => [s.sectionId.toString(), s]));
      const rows = await Promise.all(
        sections.map(async (sec) => {
          const fin = await financialService.getFinancialOverview(projectId, sec._id.toString());
          const comp = summaryBySec.get(sec._id.toString());
          return {
            section: sec.name,
            status: sec.status,
            progress: sec.progress,
            budget: roundMoney(sec.estimatedBudget),
            totalCost: fin.totalExpensesIncurred,
            paid: fin.totalMoneyPaid,
            pending: fin.pendingPayments,
            workingDays: comp?.totalWorkingDays ?? 0,
            stoppedDays: comp?.totalStoppedDays ?? 0,
            completionDate: sec.actualCompletionDate ? new Date(sec.actualCompletionDate).toISOString().slice(0, 10) : '',
          };
        })
      );
      return {
        title: `${project.name} - ${reportType === 'completion' ? 'Completion Report' : 'Section-Wise Report'}`,
        reportType,
        generatedAt: new Date().toISOString(),
        currency: project.currency,
        dateRange: { startDate: filters.startDate, endDate: filters.endDate },
        summary: { sectionsCount: rows.length },
        columns: [
          { key: 'section', label: 'Section' },
          { key: 'status', label: 'Status' },
          { key: 'progress', label: 'Progress (%)' },
          { key: 'budget', label: 'Budget' },
          { key: 'totalCost', label: 'Total Cost' },
          { key: 'paid', label: 'Paid' },
          { key: 'pending', label: 'Pending' },
          { key: 'completionDate', label: 'Completed On' },
        ],
        rows,
        photos: photos.map((p) => ({ caption: p.caption, capturedAt: p.capturedAt, storageKey: p.storageKey })),
      };
    }

    if (reportType === 'daily_work' || reportType === 'weekly' || reportType === 'monthly') {
      const logs = await DailyWorkLog.find({
        projectId,
        isArchived: false,
        ...secFilter,
        ...dateFilter('workDate'),
      })
        .populate('sectionId', 'name')
        .sort({ workDate: -1 })
        .lean();

      const photos = await Attachment.find({
        projectId,
        ...secFilter,
        entityType: 'daily_work',
        isArchived: false,
      })
        .limit(20)
        .lean();

      return {
        title: `${project.name} - ${reportType.replace(/_/g, ' ').toUpperCase()} Report`,
        reportType,
        generatedAt: new Date().toISOString(),
        currency: project.currency,
        dateRange: { startDate: filters.startDate, endDate: filters.endDate },
        summary: { totalEntries: logs.length },
        columns: [
          { key: 'workDate', label: 'Date' },
          { key: 'section', label: 'Section' },
          { key: 'title', label: 'Activity' },
          { key: 'category', label: 'Category' },
          { key: 'quantity', label: 'Quantity' },
          { key: 'progress', label: 'Progress (%)' },
        ],
        rows: logs.map((l) => ({
          workDate: l.workDate,
          section: (l.sectionId as { name?: string } | null)?.name ?? '',
          title: l.title,
          category: l.category ?? '',
          quantity: l.quantityCompleted ? `${l.quantityCompleted} ${l.measurementUnit ?? ''}`.trim() : '',
          progress: l.progressPercentage ?? '',
        })),
        photos: photos.map((p) => ({ caption: p.caption, capturedAt: p.capturedAt, storageKey: p.storageKey })),
      };
    }

    if (reportType === 'work_stoppage') {
      const stoppages = await WorkStoppage.find({
        projectId,
        isArchived: false,
        ...secFilter,
        ...dateFilter('date'),
      })
        .populate('sectionId', 'name')
        .sort({ date: -1 })
        .lean();

      return {
        title: `${project.name} - Work Stoppage Report`,
        reportType,
        generatedAt: new Date().toISOString(),
        currency: project.currency,
        dateRange: { startDate: filters.startDate, endDate: filters.endDate },
        summary: { totalStoppageDays: stoppages.length },
        columns: [
          { key: 'date', label: 'Date' },
          { key: 'section', label: 'Scope' },
          { key: 'reason', label: 'Reason' },
          { key: 'description', label: 'Description' },
          { key: 'expectedRestartDate', label: 'Expected Restart' },
          { key: 'actualRestartDate', label: 'Actual Restart' },
        ],
        rows: stoppages.map((s) => ({
          date: s.date,
          section: (s.sectionId as { name?: string } | null)?.name ?? 'Entire Project',
          reason: s.reason.replace(/_/g, ' '),
          description: s.description ?? '',
          expectedRestartDate: s.expectedRestartDate ?? '',
          actualRestartDate: s.actualRestartDate ?? '',
        })),
      };
    }

    if (reportType === 'labour') {
      const records = await Attendance.find({ projectId, ...secFilter, ...dateFilter('date') })
        .populate('workerId', 'name workCategory')
        .populate('sectionId', 'name')
        .sort({ date: -1 })
        .lean();
      const totalWages = roundMoney(records.reduce((a, r) => a + r.finalWage, 0));
      const totalPaid = roundMoney(records.reduce((a, r) => a + r.amountPaid, 0));
      return {
        title: `${project.name} - Labour Report`,
        reportType,
        generatedAt: new Date().toISOString(),
        currency: project.currency,
        dateRange: { startDate: filters.startDate, endDate: filters.endDate },
        summary: { records: records.length, totalWages, totalPaid, pendingWages: roundMoney(totalWages - totalPaid) },
        columns: [
          { key: 'date', label: 'Date' },
          { key: 'worker', label: 'Worker' },
          { key: 'category', label: 'Category' },
          { key: 'section', label: 'Section' },
          { key: 'attendanceType', label: 'Attendance' },
          { key: 'finalWage', label: 'Wage' },
          { key: 'amountPaid', label: 'Paid' },
          { key: 'pendingWage', label: 'Pending' },
        ],
        rows: records.map((r) => ({
          date: r.date,
          worker: (r.workerId as { name?: string } | null)?.name ?? '',
          category: (r.workerId as { workCategory?: string } | null)?.workCategory ?? '',
          section: (r.sectionId as { name?: string } | null)?.name ?? '',
          attendanceType: r.attendanceType.replace(/_/g, ' '),
          finalWage: r.finalWage,
          amountPaid: r.amountPaid,
          pendingWage: r.pendingWage,
        })),
      };
    }

    if (reportType === 'supplier') {
      const balances = await financialService.getSupplierBalances(projectId);
      return {
        title: `${project.name} - Supplier Report`,
        reportType,
        generatedAt: new Date().toISOString(),
        currency: project.currency,
        dateRange: { startDate: filters.startDate, endDate: filters.endDate },
        summary: {
          supplierCount: balances.length,
          totalPurchased: roundMoney(balances.reduce((a, b) => a + b.totalPurchased, 0)),
          totalOutstanding: roundMoney(balances.reduce((a, b) => a + b.outstandingBalance, 0)),
        },
        columns: [
          { key: 'name', label: 'Supplier' },
          { key: 'phone', label: 'Phone' },
          { key: 'purchaseCount', label: 'Purchases' },
          { key: 'totalPurchased', label: 'Total Billed' },
          { key: 'totalPaid', label: 'Paid' },
          { key: 'outstandingBalance', label: 'Outstanding' },
        ],
        rows: balances.map((b) => ({
          name: b.name,
          phone: b.phone ?? '',
          purchaseCount: b.purchaseCount,
          totalPurchased: b.totalPurchased,
          totalPaid: b.totalPaid,
          outstandingBalance: b.outstandingBalance,
        })),
      };
    }

    if (reportType === 'material_purchase' || reportType === 'outstanding_payment') {
      const purchaseQuery: Record<string, unknown> = {
        projectId,
        isArchived: false,
        ...secFilter,
        ...dateFilter('purchaseDate'),
      };
      if (reportType === 'outstanding_payment') {
        purchaseQuery.pendingAmount = { $gt: 0 };
      }
      const purchases = await Purchase.find(purchaseQuery)
        .populate('supplierId', 'name')
        .populate('sectionId', 'name')
        .sort({ purchaseDate: -1 })
        .lean();

      return {
        title: `${project.name} - ${reportType === 'outstanding_payment' ? 'Outstanding Payment Report' : 'Material Purchase Report'}`,
        reportType,
        generatedAt: new Date().toISOString(),
        currency: project.currency,
        dateRange: { startDate: filters.startDate, endDate: filters.endDate },
        summary: {
          count: purchases.length,
          totalAmount: roundMoney(purchases.reduce((a, p) => a + p.totalAmount, 0)),
          totalPaid: roundMoney(purchases.reduce((a, p) => a + p.amountPaid, 0)),
          totalPending: roundMoney(purchases.reduce((a, p) => a + p.pendingAmount, 0)),
        },
        columns: [
          { key: 'purchaseDate', label: 'Date' },
          { key: 'invoiceNumber', label: 'Invoice #' },
          { key: 'supplier', label: 'Supplier' },
          { key: 'section', label: 'Section' },
          { key: 'items', label: 'Materials' },
          { key: 'totalAmount', label: 'Total' },
          { key: 'amountPaid', label: 'Paid' },
          { key: 'pendingAmount', label: 'Pending' },
          { key: 'paymentStatus', label: 'Status' },
        ],
        rows: purchases.map((p) => ({
          purchaseDate: p.purchaseDate,
          invoiceNumber: p.invoiceNumber ?? '',
          supplier: (p.supplierId as { name?: string } | null)?.name || p.supplierName || '',
          section: (p.sectionId as { name?: string } | null)?.name ?? 'General',
          items: p.items.map((i) => `${i.materialName} (${i.quantity} ${i.unit})`).join('; '),
          totalAmount: p.totalAmount,
          amountPaid: p.amountPaid,
          pendingAmount: p.pendingAmount,
          paymentStatus: p.paymentStatus,
        })),
      };
    }

    // 'expense' or 'cash_flow'
    const txFilter: Record<string, unknown> = {
      projectId,
      isDeleted: false,
      ...secFilter,
      ...dateFilter('transactionDate'),
    };
    if (reportType === 'cash_flow') {
      txFilter.affectsCashFlow = true;
    } else if (reportType === 'expense') {
      txFilter.transactionType = 'expense';
    }

    const txs = await FinancialTransaction.find(txFilter)
      .populate('sectionId', 'name')
      .sort({ transactionDate: -1 })
      .lean();

    const total = roundMoney(txs.reduce((a, t) => a + t.amount, 0));
    return {
      title: `${project.name} - ${reportType === 'cash_flow' ? 'Cash Flow Report' : 'Expense Report'}`,
      reportType,
      generatedAt: new Date().toISOString(),
      currency: project.currency,
      dateRange: { startDate: filters.startDate, endDate: filters.endDate },
      summary: { transactionCount: txs.length, totalAmount: total },
      columns: [
        { key: 'transactionDate', label: 'Date' },
        { key: 'transactionType', label: 'Type' },
        { key: 'category', label: 'Category' },
        { key: 'section', label: 'Section' },
        { key: 'partyName', label: 'Party' },
        { key: 'paymentMethod', label: 'Method' },
        { key: 'paymentStatus', label: 'Status' },
        { key: 'amount', label: 'Amount' },
        { key: 'reference', label: 'Reference ID' },
      ],
      rows: txs.map((t) => ({
        transactionDate: t.transactionDate,
        transactionType: t.transactionType,
        category: t.category,
        section: (t.sectionId as { name?: string } | null)?.name ?? 'Project',
        partyName: t.partyName ?? '',
        paymentMethod: t.paymentMethod,
        paymentStatus: t.paymentStatus,
        amount: t.amount,
        reference: t._id.toString(),
      })),
    };
  }

  toCsv(report: GeneratedReport): Buffer {
    const header = report.columns.map((c) => c.label);
    const body = report.rows.map((row) => report.columns.map((c) => row[c.key] ?? ''));
    const csvStr = stringify([header, ...body]);
    return Buffer.from(csvStr, 'utf8');
  }

  async toExcel(report: GeneratedReport): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Report');

    sheet.addRow([report.title]);
    sheet.addRow([`Generated: ${report.generatedAt}`, `Currency: ${report.currency}`]);
    sheet.addRow([]);
    sheet.addRow(report.columns.map((c) => c.label));

    for (const row of report.rows) {
      sheet.addRow(report.columns.map((c) => row[c.key] ?? ''));
    }

    sheet.getRow(1).font = { bold: true, size: 14 };
    sheet.getRow(4).font = { bold: true };
    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  async toPdf(report: GeneratedReport): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(16).fillColor('#EE8E46').text(report.title);
      doc.moveDown(0.3);
      doc.fontSize(9).fillColor('#697586').text(
        `Generated: ${report.generatedAt} | Currency: ${report.currency} | Range: ${report.dateRange.startDate || 'All'} to ${report.dateRange.endDate || 'Present'}`
      );
      doc.moveDown(0.8);

      doc.fontSize(11).fillColor('#20252D').text('Summary', { underline: true });
      for (const [k, v] of Object.entries(report.summary)) {
        if (typeof v !== 'object') {
          doc.fontSize(9).text(`${k}: ${String(v)}`);
        }
      }
      doc.moveDown(0.8);

      doc.fontSize(11).fillColor('#20252D').text('Records', { underline: true });
      doc.moveDown(0.3);
      for (const row of report.rows.slice(0, 150)) {
        const line = report.columns.map((c) => `${c.label}: ${row[c.key] ?? '-'}`).join(' | ');
        doc.fontSize(8).fillColor('#20252D').text(line);
        doc.moveDown(0.2);
      }

      doc.end();
    });
  }
}

export const reportService = new ReportService();
