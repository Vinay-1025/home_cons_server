import mongoose, { ClientSession, Types } from 'mongoose';
import { runInTransaction } from '../config/db';
import { Attendance } from '../models/Attendance';
import { ConstructionSection } from '../models/ConstructionSection';
import { Expense, ExpenseCategory } from '../models/Expense';
import { FinancialTransaction, PaymentMethod, TransactionType } from '../models/FinancialTransaction';
import { Material } from '../models/Material';
import { Notification } from '../models/Notification';
import { PaidToType, Payment } from '../models/Payment';
import { Project } from '../models/Project';
import { IPurchaseLineItem, Purchase } from '../models/Purchase';
import { Supplier } from '../models/Supplier';
import { ApiError } from '../utils/errors';
import { computePaymentStatus, computePendingAmount, roundMoney } from '../utils/money';
import { recordAudit } from './audit.service';

export interface CreatePurchaseInput {
  projectId: string;
  sectionId?: string | null;
  supplierId?: string | null;
  supplierName?: string;
  invoiceNumber?: string;
  purchaseDate: string;
  items: Array<{
    materialId?: string;
    materialName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
  }>;
  discount?: number;
  tax?: number;
  transportation?: number;
  loadingUnloading?: number;
  otherCharges?: number;
  initialAmountPaid?: number;
  paymentMethod?: PaymentMethod;
  notes?: string;
  receiptAttachments?: string[];
  clientGeneratedId?: string;
}

export interface CreatePaymentInput {
  projectId: string;
  sectionId?: string | null;
  paymentDate: string;
  amount: number;
  paymentMethod: PaymentMethod;
  paidToType: PaidToType;
  partyName?: string;
  supplierId?: string | null;
  workerId?: string | null;
  purchaseId?: string | null;
  expenseId?: string | null;
  attendanceIds?: string[];
  isAdvance?: boolean;
  referenceNumber?: string;
  notes?: string;
  receiptAttachments?: string[];
  allowOverpayment?: boolean;
  clientGeneratedId?: string;
}

export class FinancialService {
  async createPurchase(userId: string, input: CreatePurchaseInput) {
    if (input.clientGeneratedId) {
      const existing = await Purchase.findOne({
        projectId: input.projectId,
        clientGeneratedId: input.clientGeneratedId,
      });
      if (existing) {
        return existing;
      }
    }

    const lineItems: IPurchaseLineItem[] = input.items.map((item) => {
      const lineTotal = roundMoney(item.quantity * item.unitPrice);
      return {
        materialId: item.materialId ? new Types.ObjectId(item.materialId) : undefined,
        materialName: item.materialName,
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: roundMoney(item.unitPrice),
        lineTotal,
      };
    });

    const subtotal = roundMoney(lineItems.reduce((acc, i) => acc + i.lineTotal, 0));
    const discount = roundMoney(input.discount ?? 0);
    const tax = roundMoney(input.tax ?? 0);
    const transportation = roundMoney(input.transportation ?? 0);
    const loadingUnloading = roundMoney(input.loadingUnloading ?? 0);
    const otherCharges = roundMoney(input.otherCharges ?? 0);
    const totalAmount = Math.max(
      0,
      roundMoney(subtotal - discount + tax + transportation + loadingUnloading + otherCharges)
    );

    const initialPaid = roundMoney(input.initialAmountPaid ?? 0);
    if (initialPaid > totalAmount) {
      throw new ApiError(400, 'Initial paid amount cannot exceed total purchase value', 'OVERPAYMENT');
    }

    const pendingAmount = computePendingAmount(totalAmount, initialPaid);
    const paymentStatus = computePaymentStatus(totalAmount, initialPaid);

    let resolvedSupplierName = input.supplierName;
    if (input.supplierId && !resolvedSupplierName) {
      const supplier = await Supplier.findOne({ _id: input.supplierId, projectId: input.projectId });
      resolvedSupplierName = supplier?.name;
    }

    const createdPurchase = await runInTransaction(async (session) => {
      const [purchase] = await Purchase.create(
        [
          {
            projectId: input.projectId,
            sectionId: input.sectionId || null,
            supplierId: input.supplierId || null,
            supplierName: resolvedSupplierName,
            invoiceNumber: input.invoiceNumber,
            purchaseDate: input.purchaseDate,
            items: lineItems,
            subtotal,
            discount,
            tax,
            transportation,
            loadingUnloading,
            otherCharges,
            totalAmount,
            amountPaid: initialPaid,
            pendingAmount,
            paymentStatus,
            receiptAttachments: input.receiptAttachments ?? [],
            notes: input.notes,
            clientGeneratedId: input.clientGeneratedId,
            createdBy: userId,
          },
        ],
        session ? { session } : undefined
      );

      // Update optional inventory tracking on linked materials
      for (const item of lineItems) {
        if (item.materialId) {
          await Material.updateOne(
            { _id: item.materialId, projectId: input.projectId, trackInventory: true },
            { $inc: { stockReceived: item.quantity } },
            session ? { session } : undefined
          );
        }
      }

      // Create canonical Expense/Liability ledger transaction (ONE liability record for the purchase total)
      await FinancialTransaction.create(
        [
          {
            projectId: input.projectId,
            sectionId: input.sectionId || null,
            transactionDate: input.purchaseDate,
            transactionType: 'expense',
            category: 'material',
            amount: totalAmount,
            paymentMethod: input.paymentMethod ?? 'cash',
            partyName: resolvedSupplierName || 'Supplier',
            supplierId: input.supplierId || null,
            purchaseId: purchase._id,
            paymentStatus: paymentStatus === 'paid' ? 'completed' : paymentStatus === 'partially_paid' ? 'partially_paid' : 'pending',
            affectsLiability: true,
            affectsCashFlow: false,
            notes: `Purchase${input.invoiceNumber ? ` #${input.invoiceNumber}` : ''}: ${lineItems.map((i) => i.materialName).join(', ')}`,
            receiptAttachments: input.receiptAttachments ?? [],
            createdBy: userId,
          },
        ],
        session ? { session } : undefined
      );

      // If initial payment was made, create Payment + Cash-Flow Payment transaction (NOT a second expense)
      if (initialPaid > 0) {
        const [payment] = await Payment.create(
          [
            {
              projectId: input.projectId,
              sectionId: input.sectionId || null,
              paymentDate: input.purchaseDate,
              amount: initialPaid,
              paymentMethod: input.paymentMethod ?? 'cash',
              paidToType: 'supplier',
              partyName: resolvedSupplierName || 'Supplier',
              supplierId: input.supplierId || null,
              purchaseId: purchase._id,
              notes: `Initial payment for purchase ${purchase._id.toString()}`,
              receiptAttachments: input.receiptAttachments ?? [],
              createdBy: userId,
            },
          ],
          session ? { session } : undefined
        );

        await FinancialTransaction.create(
          [
            {
              projectId: input.projectId,
              sectionId: input.sectionId || null,
              transactionDate: input.purchaseDate,
              transactionType: 'payment',
              category: 'material',
              amount: initialPaid,
              paymentMethod: input.paymentMethod ?? 'cash',
              partyName: resolvedSupplierName || 'Supplier',
              supplierId: input.supplierId || null,
              purchaseId: purchase._id,
              paymentId: payment._id,
              paymentStatus: 'completed',
              affectsLiability: false,
              affectsCashFlow: true,
              notes: `Payment towards purchase${input.invoiceNumber ? ` #${input.invoiceNumber}` : ''}`,
              receiptAttachments: input.receiptAttachments ?? [],
              createdBy: userId,
            },
          ],
          session ? { session } : undefined
        );
      }

      await recordAudit(
        {
          projectId: input.projectId,
          userId,
          action: 'CREATE_PURCHASE',
          entityType: 'Purchase',
          entityId: purchase._id,
          newState: { totalAmount, amountPaid: initialPaid, pendingAmount },
        },
        session
      );

      return purchase;
    });

    await this.checkBudgetThresholdAlert(input.projectId, userId);
    return createdPurchase;
  }

  async createStandaloneExpense(
    userId: string,
    input: {
      projectId: string;
      sectionId?: string | null;
      workLogId?: string | null;
      workStoppageId?: string | null;
      date: string;
      category: ExpenseCategory;
      title: string;
      description?: string;
      amount: number;
      initialAmountPaid?: number;
      paymentMethod?: PaymentMethod;
      paidTo?: string;
      supplierId?: string | null;
      workerId?: string | null;
      notes?: string;
      receiptAttachments?: string[];
      clientGeneratedId?: string;
    }
  ) {
    if (input.clientGeneratedId) {
      const existing = await Expense.findOne({
        projectId: input.projectId,
        clientGeneratedId: input.clientGeneratedId,
      });
      if (existing) return existing;
    }

    const total = roundMoney(input.amount);
    const paid = roundMoney(input.initialAmountPaid ?? total);
    if (paid > total) {
      throw new ApiError(400, 'Paid amount cannot exceed expense amount', 'OVERPAYMENT');
    }
    const pending = computePendingAmount(total, paid);
    const paymentStatus = computePaymentStatus(total, paid);

    const createdExpense = await runInTransaction(async (session) => {
      const [expense] = await Expense.create(
        [
          {
            projectId: input.projectId,
            sectionId: input.sectionId || null,
            workLogId: input.workLogId || null,
            workStoppageId: input.workStoppageId || null,
            date: input.date,
            category: input.category,
            title: input.title,
            description: input.description,
            amount: total,
            amountPaid: paid,
            pendingAmount: pending,
            paymentStatus,
            paidTo: input.paidTo,
            supplierId: input.supplierId || null,
            workerId: input.workerId || null,
            receiptAttachments: input.receiptAttachments ?? [],
            notes: input.notes,
            clientGeneratedId: input.clientGeneratedId,
            createdBy: userId,
          },
        ],
        session ? { session } : undefined
      );

      await FinancialTransaction.create(
        [
          {
            projectId: input.projectId,
            sectionId: input.sectionId || null,
            transactionDate: input.date,
            transactionType: 'expense',
            category: input.category,
            amount: total,
            paymentMethod: input.paymentMethod ?? 'cash',
            partyName: input.paidTo,
            supplierId: input.supplierId || null,
            workerId: input.workerId || null,
            expenseId: expense._id,
            workLogId: input.workLogId || null,
            paymentStatus: paymentStatus === 'paid' ? 'completed' : paymentStatus === 'partially_paid' ? 'partially_paid' : 'pending',
            affectsLiability: true,
            affectsCashFlow: false,
            notes: input.title,
            receiptAttachments: input.receiptAttachments ?? [],
            createdBy: userId,
          },
        ],
        session ? { session } : undefined
      );

      if (paid > 0) {
        const [payment] = await Payment.create(
          [
            {
              projectId: input.projectId,
              sectionId: input.sectionId || null,
              paymentDate: input.date,
              amount: paid,
              paymentMethod: input.paymentMethod ?? 'cash',
              paidToType: input.category === 'contractor' ? 'contractor' : input.supplierId ? 'supplier' : input.workerId ? 'worker' : 'other',
              partyName: input.paidTo,
              supplierId: input.supplierId || null,
              workerId: input.workerId || null,
              expenseId: expense._id,
              notes: `Payment for expense: ${input.title}`,
              receiptAttachments: input.receiptAttachments ?? [],
              createdBy: userId,
            },
          ],
          session ? { session } : undefined
        );

        await FinancialTransaction.create(
          [
            {
              projectId: input.projectId,
              sectionId: input.sectionId || null,
              transactionDate: input.date,
              transactionType: 'payment',
              category: input.category,
              amount: paid,
              paymentMethod: input.paymentMethod ?? 'cash',
              partyName: input.paidTo,
              supplierId: input.supplierId || null,
              workerId: input.workerId || null,
              expenseId: expense._id,
              paymentId: payment._id,
              paymentStatus: 'completed',
              affectsLiability: false,
              affectsCashFlow: true,
              notes: `Payment for ${input.title}`,
              receiptAttachments: input.receiptAttachments ?? [],
              createdBy: userId,
            },
          ],
          session ? { session } : undefined
        );
      }

      return expense;
    });

    await this.checkBudgetThresholdAlert(input.projectId, userId);
    return createdExpense;
  }

  /**
   * Records a payment against an existing purchase, expense, attendance, or as an advance.
   * NEVER creates a duplicate expense record when settling an existing purchase or expense.
   */
  async recordPayment(userId: string, input: CreatePaymentInput) {
    if (input.clientGeneratedId) {
      const existing = await Payment.findOne({
        projectId: input.projectId,
        clientGeneratedId: input.clientGeneratedId,
      });
      if (existing) return existing;
    }

    const amount = roundMoney(input.amount);
    if (amount <= 0) {
      throw new ApiError(400, 'Payment amount must be greater than zero', 'INVALID_AMOUNT');
    }

    return runInTransaction(async (session) => {
      let sectionId = input.sectionId || null;
      let partyName = input.partyName;
      let supplierId = input.supplierId || null;
      let workerId = input.workerId || null;
      let category = input.paidToType === 'worker' ? 'labour' : input.paidToType === 'contractor' ? 'contractor' : 'material';

      if (input.purchaseId) {
        const purchase = await Purchase.findOne({
          _id: input.purchaseId,
          projectId: input.projectId,
          isArchived: false,
        }).session(session);
        if (!purchase) {
          throw new ApiError(404, 'Purchase not found', 'PURCHASE_NOT_FOUND');
        }
        if (!input.allowOverpayment && amount > purchase.pendingAmount) {
          throw new ApiError(
            400,
            `Payment (${amount}) exceeds pending purchase balance (${purchase.pendingAmount})`,
            'OVERPAYMENT_NOT_ALLOWED'
          );
        }
        const prevState = { amountPaid: purchase.amountPaid, pendingAmount: purchase.pendingAmount };
        purchase.amountPaid = roundMoney(purchase.amountPaid + amount);
        purchase.pendingAmount = computePendingAmount(purchase.totalAmount, purchase.amountPaid);
        purchase.paymentStatus = computePaymentStatus(purchase.totalAmount, purchase.amountPaid);
        await purchase.save(session ? { session } : undefined);

        sectionId = sectionId || (purchase.sectionId ? purchase.sectionId.toString() : null);
        supplierId = supplierId || (purchase.supplierId ? purchase.supplierId.toString() : null);
        partyName = partyName || purchase.supplierName || 'Supplier';
        category = 'material';

        await FinancialTransaction.updateMany(
          { projectId: input.projectId, purchaseId: purchase._id, transactionType: 'expense', isDeleted: false },
          {
            $set: {
              paymentStatus:
                purchase.paymentStatus === 'paid'
                  ? 'completed'
                  : purchase.paymentStatus === 'partially_paid'
                  ? 'partially_paid'
                  : 'pending',
            },
          },
          session ? { session } : undefined
        );

        await recordAudit(
          {
            projectId: input.projectId,
            userId,
            action: 'PARTIAL_OR_FULL_PURCHASE_PAYMENT',
            entityType: 'Purchase',
            entityId: purchase._id,
            previousState: prevState,
            newState: { amountPaid: purchase.amountPaid, pendingAmount: purchase.pendingAmount },
          },
          session
        );
      }

      if (input.expenseId) {
        const expense = await Expense.findOne({
          _id: input.expenseId,
          projectId: input.projectId,
          isArchived: false,
        }).session(session);
        if (!expense) {
          throw new ApiError(404, 'Expense not found', 'EXPENSE_NOT_FOUND');
        }
        if (!input.allowOverpayment && amount > expense.pendingAmount) {
          throw new ApiError(
            400,
            `Payment (${amount}) exceeds pending expense balance (${expense.pendingAmount})`,
            'OVERPAYMENT_NOT_ALLOWED'
          );
        }
        expense.amountPaid = roundMoney(expense.amountPaid + amount);
        expense.pendingAmount = computePendingAmount(expense.amount, expense.amountPaid);
        expense.paymentStatus = computePaymentStatus(expense.amount, expense.amountPaid);
        await expense.save(session ? { session } : undefined);
        category = expense.category;
        sectionId = sectionId || (expense.sectionId ? expense.sectionId.toString() : null);
        partyName = partyName || expense.paidTo;
      }

      if (input.attendanceIds && input.attendanceIds.length > 0) {
        let remainingToAllocate = amount;
        const records = await Attendance.find({
          _id: { $in: input.attendanceIds },
          projectId: input.projectId,
        })
          .sort({ date: 1 })
          .session(session);

        for (const att of records) {
          if (remainingToAllocate <= 0) break;
          const owed = computePendingAmount(att.finalWage, att.amountPaid);
          if (owed <= 0) continue;
          const alloc = Math.min(owed, remainingToAllocate);
          att.amountPaid = roundMoney(att.amountPaid + alloc);
          att.pendingWage = computePendingAmount(att.finalWage, att.amountPaid);
          att.paymentStatus = computePaymentStatus(att.finalWage, att.amountPaid);
          await att.save(session ? { session } : undefined);
          remainingToAllocate = roundMoney(remainingToAllocate - alloc);
          workerId = workerId || att.workerId.toString();
        }
        category = 'labour';
      }

      const [payment] = await Payment.create(
        [
          {
            projectId: input.projectId,
            sectionId,
            paymentDate: input.paymentDate,
            amount,
            paymentMethod: input.paymentMethod,
            paidToType: input.paidToType,
            partyName,
            supplierId,
            workerId,
            purchaseId: input.purchaseId || null,
            expenseId: input.expenseId || null,
            attendanceIds: input.attendanceIds ?? [],
            isAdvance: Boolean(input.isAdvance),
            referenceNumber: input.referenceNumber,
            notes: input.notes,
            receiptAttachments: input.receiptAttachments ?? [],
            allowOverpayment: Boolean(input.allowOverpayment),
            clientGeneratedId: input.clientGeneratedId,
            createdBy: userId,
          },
        ],
        session ? { session } : undefined
      );

      // Post ONLY a 'payment' or 'advance' transaction (cash flow), NEVER a second 'expense'
      const txType: TransactionType = input.isAdvance ? 'advance' : 'payment';
      await FinancialTransaction.create(
        [
          {
            projectId: input.projectId,
            sectionId,
            transactionDate: input.paymentDate,
            transactionType: txType,
            category,
            amount,
            paymentMethod: input.paymentMethod,
            partyName,
            supplierId,
            workerId,
            purchaseId: input.purchaseId || null,
            expenseId: input.expenseId || null,
            paymentId: payment._id,
            paymentStatus: 'completed',
            affectsLiability: false,
            affectsCashFlow: true,
            notes: input.notes || (input.isAdvance ? 'Advance payment' : 'Payment settlement'),
            receiptAttachments: input.receiptAttachments ?? [],
            createdBy: userId,
          },
        ],
        session ? { session } : undefined
      );

      return payment;
    });
  }

  async createAdjustmentOrRefund(
    userId: string,
    input: {
      projectId: string;
      sectionId?: string | null;
      transactionDate: string;
      transactionType: 'refund' | 'credit' | 'adjustment';
      category: string;
      amount: number;
      paymentMethod: PaymentMethod;
      partyName?: string;
      supplierId?: string | null;
      workerId?: string | null;
      purchaseId?: string | null;
      notes?: string;
      clientGeneratedId?: string;
    }
  ) {
    if (input.clientGeneratedId) {
      const existing = await FinancialTransaction.findOne({
        projectId: input.projectId,
        clientGeneratedId: input.clientGeneratedId,
      });
      if (existing) return existing;
    }
    const tx = await FinancialTransaction.create({
      projectId: input.projectId,
      sectionId: input.sectionId || null,
      transactionDate: input.transactionDate,
      transactionType: input.transactionType,
      category: input.category,
      amount: roundMoney(input.amount),
      paymentMethod: input.paymentMethod,
      partyName: input.partyName,
      supplierId: input.supplierId || null,
      workerId: input.workerId || null,
      purchaseId: input.purchaseId || null,
      paymentStatus: 'completed',
      affectsLiability: input.transactionType !== 'refund',
      affectsCashFlow: input.transactionType === 'refund',
      notes: input.notes,
      clientGeneratedId: input.clientGeneratedId,
      createdBy: userId,
    });

    await recordAudit({
      projectId: input.projectId,
      userId,
      action: `CREATE_${input.transactionType.toUpperCase()}`,
      entityType: 'FinancialTransaction',
      entityId: tx._id,
      newState: { amount: tx.amount, category: tx.category },
      reason: input.notes,
    });
    return tx;
  }

  /**
   * Computes accurate, non-duplicated project or section financial overview directly from canonical records.
   */
  async getFinancialOverview(projectId: string, sectionId?: string) {
    const project = await Project.findById(projectId).lean();
    if (!project) throw new ApiError(404, 'Project not found', 'PROJECT_NOT_FOUND');

    const projObjId = new Types.ObjectId(projectId);
    const secFilter = sectionId ? { sectionId: new Types.ObjectId(sectionId) } : {};

    const [
      purchasesAgg,
      expensesAgg,
      attendanceAgg,
      paymentsAgg,
      advancesAgg,
      refundsCreditsAgg,
      monthlyAgg,
      sectionBudgetAgg,
    ] = await Promise.all([
      Purchase.aggregate([
        { $match: { projectId: projObjId, isArchived: false, ...secFilter } },
        {
          $group: {
            _id: null,
            totalPurchases: { $sum: '$totalAmount' },
            paidOnPurchases: { $sum: '$amountPaid' },
            pendingPurchases: { $sum: '$pendingAmount' },
          },
        },
      ]),
      Expense.aggregate([
        { $match: { projectId: projObjId, isArchived: false, ...secFilter } },
        {
          $group: {
            _id: '$category',
            totalAmount: { $sum: '$amount' },
            paidAmount: { $sum: '$amountPaid' },
            pendingAmount: { $sum: '$pendingAmount' },
          },
        },
      ]),
      Attendance.aggregate([
        { $match: { projectId: projObjId, ...secFilter } },
        {
          $group: {
            _id: null,
            totalWages: { $sum: '$finalWage' },
            paidWages: { $sum: '$amountPaid' },
            pendingWages: { $sum: '$pendingWage' },
          },
        },
      ]),
      Payment.aggregate([
        { $match: { projectId: projObjId, isReversed: false, isAdvance: false, ...secFilter } },
        {
          $group: {
            _id: '$paidToType',
            totalPaid: { $sum: '$amount' },
          },
        },
      ]),
      Payment.aggregate([
        { $match: { projectId: projObjId, isReversed: false, isAdvance: true, ...secFilter } },
        { $group: { _id: null, totalAdvances: { $sum: '$amount' } } },
      ]),
      FinancialTransaction.aggregate([
        {
          $match: {
            projectId: projObjId,
            isDeleted: false,
            transactionType: { $in: ['refund', 'credit'] },
            ...secFilter,
          },
        },
        { $group: { _id: '$transactionType', total: { $sum: '$amount' } } },
      ]),
      FinancialTransaction.aggregate([
        {
          $match: {
            projectId: projObjId,
            isDeleted: false,
            transactionType: { $in: ['expense', 'payment'] },
            ...secFilter,
          },
        },
        {
          $group: {
            _id: { month: { $substr: ['$transactionDate', 0, 7] }, type: '$transactionType' },
            total: { $sum: '$amount' },
          },
        },
        { $sort: { '_id.month': 1 } },
      ]),
      sectionId
        ? ConstructionSection.findById(sectionId).select('estimatedBudget').lean()
        : Promise.resolve(null),
    ]);

    const purchaseStats = purchasesAgg[0] ?? { totalPurchases: 0, paidOnPurchases: 0, pendingPurchases: 0 };
    const attendanceStats = attendanceAgg[0] ?? { totalWages: 0, paidWages: 0, pendingWages: 0 };

    const expenseByCat = new Map<string, { totalAmount: number; paidAmount: number; pendingAmount: number }>();
    for (const row of expensesAgg) {
      expenseByCat.set(row._id, row);
    }

    const materialCost = roundMoney(purchaseStats.totalPurchases + (expenseByCat.get('material')?.totalAmount ?? 0));
    const labourCost = roundMoney(attendanceStats.totalWages + (expenseByCat.get('labour')?.totalAmount ?? 0));
    const contractorCost = roundMoney(expenseByCat.get('contractor')?.totalAmount ?? 0);

    let otherExpensesCost = 0;
    let pendingExpenses = 0;
    for (const [cat, val] of expenseByCat.entries()) {
      pendingExpenses += val.pendingAmount;
      if (cat !== 'material' && cat !== 'labour' && cat !== 'contractor') {
        otherExpensesCost += val.totalAmount;
      }
    }
    otherExpensesCost = roundMoney(otherExpensesCost);

    const refundsTotal = refundsCreditsAgg.find((r) => r._id === 'refund')?.total ?? 0;
    const creditsTotal = refundsCreditsAgg.find((r) => r._id === 'credit')?.total ?? 0;

    const grossExpensesIncurred = roundMoney(materialCost + labourCost + contractorCost + otherExpensesCost);
    const totalExpensesIncurred = Math.max(0, roundMoney(grossExpensesIncurred - creditsTotal - refundsTotal));

    const cashPaidNonAdvance = roundMoney(paymentsAgg.reduce((acc, r) => acc + r.totalPaid, 0));
    const totalAdvances = roundMoney(advancesAgg[0]?.totalAdvances ?? 0);
    const totalMoneyPaid = roundMoney(cashPaidNonAdvance + totalAdvances);

    const pendingSupplierPayments = roundMoney(purchaseStats.pendingPurchases);
    const pendingLabourWages = roundMoney(attendanceStats.pendingWages);
    const pendingPayments = roundMoney(pendingSupplierPayments + pendingExpenses + pendingLabourWages);

    const totalBudget = sectionId
      ? roundMoney(sectionBudgetAgg?.estimatedBudget ?? 0)
      : roundMoney(project.totalBudget ?? 0);
    const remainingBudget = roundMoney(totalBudget - totalExpensesIncurred);
    const budgetUtilizationPercent =
      totalBudget > 0 ? roundMoney((totalExpensesIncurred / totalBudget) * 100) : 0;

    const monthlyMap = new Map<string, { month: string; expenses: number; payments: number }>();
    for (const row of monthlyAgg) {
      const m = row._id.month;
      const entry = monthlyMap.get(m) ?? { month: m, expenses: 0, payments: 0 };
      if (row._id.type === 'expense') entry.expenses = roundMoney(row.total);
      if (row._id.type === 'payment') entry.payments = roundMoney(row.total);
      monthlyMap.set(m, entry);
    }

    return {
      currency: project.currency,
      totalBudget,
      totalExpensesIncurred,
      totalMoneyPaid,
      totalAdvances,
      pendingPayments,
      pendingSupplierPayments,
      pendingLabourWages,
      pendingOtherExpenses: roundMoney(pendingExpenses),
      remainingBudget,
      budgetUtilizationPercent,
      totalMaterialCost: materialCost,
      totalLabourCost: labourCost,
      contractorPayments: roundMoney(
        (paymentsAgg.find((p) => p._id === 'contractor')?.totalPaid ?? 0) || contractorCost
      ),
      contractorCost,
      otherExpenses: otherExpensesCost,
      refundsAndCredits: roundMoney(refundsTotal + creditsTotal),
      monthlyExpenditure: Array.from(monthlyMap.values()),
    };
  }

  async getSupplierBalances(projectId: string) {
    const projObjId = new Types.ObjectId(projectId);
    const [suppliers, purchaseTotals] = await Promise.all([
      Supplier.find({ projectId: projObjId, isArchived: false }).lean(),
      Purchase.aggregate([
        { $match: { projectId: projObjId, isArchived: false, supplierId: { $ne: null } } },
        {
          $group: {
            _id: '$supplierId',
            purchaseCount: { $sum: 1 },
            totalPurchased: { $sum: '$totalAmount' },
            totalPaid: { $sum: '$amountPaid' },
            outstandingBalance: { $sum: '$pendingAmount' },
            lastPurchaseDate: { $max: '$purchaseDate' },
          },
        },
      ]),
    ]);

    const statsMap = new Map(purchaseTotals.map((s) => [s._id.toString(), s]));
    return suppliers.map((sup) => {
      const stats = statsMap.get(sup._id.toString());
      return {
        ...sup,
        purchaseCount: stats?.purchaseCount ?? 0,
        totalPurchased: roundMoney(stats?.totalPurchased ?? 0),
        totalPaid: roundMoney(stats?.totalPaid ?? 0),
        outstandingBalance: roundMoney(stats?.outstandingBalance ?? 0),
        lastPurchaseDate: stats?.lastPurchaseDate ?? null,
      };
    });
  }

  async checkBudgetThresholdAlert(projectId: string, userId: string): Promise<void> {
    const project = await Project.findById(projectId).lean();
    if (!project || project.totalBudget <= 0) return;

    const overview = await this.getFinancialOverview(projectId);
    if (overview.budgetUtilizationPercent >= project.budgetAlertThresholdPercent) {
      const recentAlert = await Notification.findOne({
        projectId,
        type: 'budget_threshold_exceeded',
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      });
      if (!recentAlert) {
        await Notification.create({
          projectId,
          userId,
          type: 'budget_threshold_exceeded',
          title: 'Budget threshold reached',
          message: `${project.name} has reached ${overview.budgetUtilizationPercent}% of its allocated budget.`,
          entityType: 'Project',
          entityId: project._id,
        });
      }
    }
  }
}

export const financialService = new FinancialService();
