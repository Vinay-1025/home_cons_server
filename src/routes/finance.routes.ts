import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireProjectAccess } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { Budget } from '../models/Budget';
import { Expense } from '../models/Expense';
import { FinancialTransaction } from '../models/FinancialTransaction';
import { Payment } from '../models/Payment';
import { Purchase } from '../models/Purchase';
import { recordAudit } from '../services/audit.service';
import { financialService } from '../services/financial.service';
import { ApiError, asyncHandler } from '../utils/errors';
import { parsePagination } from '../utils/pagination';

const router = Router({ mergeParams: true });

const purchaseSchema = z.object({
  sectionId: z.string().nullable().optional(),
  supplierId: z.string().nullable().optional(),
  supplierName: z.string().max(160).optional(),
  invoiceNumber: z.string().max(80).optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  items: z
    .array(
      z.object({
        materialId: z.string().optional(),
        materialName: z.string().min(1).max(140),
        quantity: z.number().positive(),
        unit: z.string().min(1).max(30),
        unitPrice: z.number().min(0),
      })
    )
    .min(1),
  discount: z.number().min(0).default(0),
  tax: z.number().min(0).default(0),
  transportation: z.number().min(0).default(0),
  loadingUnloading: z.number().min(0).default(0),
  otherCharges: z.number().min(0).default(0),
  initialAmountPaid: z.number().min(0).default(0),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other']).default('cash'),
  notes: z.string().max(2000).optional(),
  receiptAttachments: z.array(z.string()).optional(),
  clientGeneratedId: z.string().optional(),
});

const expenseSchema = z.object({
  sectionId: z.string().nullable().optional(),
  workLogId: z.string().nullable().optional(),
  workStoppageId: z.string().nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  category: z.enum([
    'material',
    'labour',
    'contractor',
    'equipment_rental',
    'transportation',
    'permits',
    'utilities',
    'other',
  ]),
  title: z.string().min(1).max(180),
  description: z.string().max(2000).optional(),
  amount: z.number().positive(),
  initialAmountPaid: z.number().min(0).optional(),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other']).default('cash'),
  paidTo: z.string().max(160).optional(),
  supplierId: z.string().nullable().optional(),
  workerId: z.string().nullable().optional(),
  notes: z.string().max(2000).optional(),
  receiptAttachments: z.array(z.string()).optional(),
  clientGeneratedId: z.string().optional(),
});

const paymentSchema = z.object({
  sectionId: z.string().nullable().optional(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().positive(),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other']).default('bank_transfer'),
  paidToType: z.enum(['supplier', 'worker', 'contractor', 'other']).default('other'),
  partyName: z.string().max(160).optional(),
  supplierId: z.string().nullable().optional(),
  workerId: z.string().nullable().optional(),
  purchaseId: z.string().nullable().optional(),
  expenseId: z.string().nullable().optional(),
  attendanceIds: z.array(z.string()).optional(),
  isAdvance: z.boolean().default(false),
  referenceNumber: z.string().max(100).optional(),
  notes: z.string().max(2000).optional(),
  receiptAttachments: z.array(z.string()).optional(),
  allowOverpayment: z.boolean().default(false),
  clientGeneratedId: z.string().optional(),
});

const adjustmentSchema = z.object({
  sectionId: z.string().nullable().optional(),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  transactionType: z.enum(['refund', 'credit', 'adjustment']),
  category: z.string().min(1).max(80),
  amount: z.number().positive(),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other']).default('bank_transfer'),
  partyName: z.string().max(160).optional(),
  supplierId: z.string().nullable().optional(),
  workerId: z.string().nullable().optional(),
  purchaseId: z.string().nullable().optional(),
  notes: z.string().max(2000).optional(),
  clientGeneratedId: z.string().optional(),
});

const budgetSchema = z.object({
  sectionId: z.string().nullable().optional(),
  category: z.string().max(80).optional(),
  allocatedAmount: z.number().min(0),
  alertThresholdPercent: z.number().min(1).max(100).default(85),
  notes: z.string().max(1000).optional(),
  attachments: z.array(z.string()).optional(),
});

router.use(authenticate, requireProjectAccess());

// Overview
router.get(
  '/finance/overview',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const overview = await financialService.getFinancialOverview(
      req.params.projectId as string,
      req.query.sectionId ? String(req.query.sectionId) : undefined
    );
    res.json({ success: true, data: overview });
  })
);

// Purchases
router.get(
  '/purchases',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { projectId, isArchived: false };
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.supplierId) filter.supplierId = req.query.supplierId;
    if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus;

    const [items, total] = await Promise.all([
      Purchase.find(filter)
        .populate('supplierId', 'name phone')
        .populate('sectionId', 'name color')
        .sort({ purchaseDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Purchase.countDocuments(filter),
    ]);

    res.json({ success: true, data: { items, total, page, limit } });
  })
);

router.post(
  '/purchases',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(purchaseSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const purchase = await financialService.createPurchase(req.user!.id, {
      ...req.body,
      projectId: req.params.projectId as string,
    });
    res.status(201).json({ success: true, data: purchase });
  })
);

// Expenses
router.get(
  '/expenses',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { projectId, isArchived: false };
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.category) filter.category = req.query.category;
    if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus;

    const [items, total] = await Promise.all([
      Expense.find(filter)
        .populate('sectionId', 'name color')
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Expense.countDocuments(filter),
    ]);
    res.json({ success: true, data: { items, total, page, limit } });
  })
);

router.post(
  '/expenses',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(expenseSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const expense = await financialService.createStandaloneExpense(req.user!.id, {
      ...req.body,
      projectId: req.params.projectId as string,
    });
    res.status(201).json({ success: true, data: expense });
  })
);

// Payments
router.get(
  '/payments',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const filter: Record<string, unknown> = { projectId: req.params.projectId, isReversed: false };
    if (req.query.paidToType) filter.paidToType = req.query.paidToType;
    if (req.query.isAdvance !== undefined) filter.isAdvance = req.query.isAdvance === 'true';
    if (req.query.supplierId) filter.supplierId = req.query.supplierId;
    if (req.query.workerId) filter.workerId = req.query.workerId;

    const payments = await Payment.find(filter)
      .populate('sectionId', 'name color')
      .populate('supplierId', 'name')
      .populate('workerId', 'name')
      .sort({ paymentDate: -1, createdAt: -1 })
      .lean();
    res.json({ success: true, data: payments });
  })
);

router.post(
  '/payments',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(paymentSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const payment = await financialService.recordPayment(req.user!.id, {
      ...req.body,
      projectId: req.params.projectId as string,
    });
    res.status(201).json({ success: true, data: payment });
  })
);

// Transactions Ledger
router.get(
  '/transactions',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { projectId, isDeleted: false };

    if (req.query.transactionType && req.query.transactionType !== 'all') {
      filter.transactionType = req.query.transactionType;
    }
    if (req.query.category && req.query.category !== 'all') {
      filter.category = req.query.category;
    }
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.supplierId) filter.supplierId = req.query.supplierId;
    if (req.query.workerId) filter.workerId = req.query.workerId;
    if (req.query.paymentStatus && req.query.paymentStatus !== 'all') {
      filter.paymentStatus = req.query.paymentStatus;
    }
    if (req.query.paymentMethod && req.query.paymentMethod !== 'all') {
      filter.paymentMethod = req.query.paymentMethod;
    }
    if (req.query.startDate || req.query.endDate) {
      const range: Record<string, string> = {};
      if (req.query.startDate) range.$gte = String(req.query.startDate);
      if (req.query.endDate) range.$lte = String(req.query.endDate);
      filter.transactionDate = range;
    }

    const [items, total] = await Promise.all([
      FinancialTransaction.find(filter)
        .populate('sectionId', 'name color')
        .populate('supplierId', 'name')
        .populate('workerId', 'name')
        .sort({ transactionDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      FinancialTransaction.countDocuments(filter),
    ]);

    res.json({ success: true, data: { items, total, page, limit } });
  })
);

router.post(
  '/transactions/adjustment',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(adjustmentSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const tx = await financialService.createAdjustmentOrRefund(req.user!.id, {
      ...req.body,
      projectId: req.params.projectId as string,
    });
    res.status(201).json({ success: true, data: tx });
  })
);

router.delete(
  '/transactions/:transactionId',
  requireProjectAccess(['owner', 'administrator']),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const tx = await FinancialTransaction.findOne({
      _id: req.params.transactionId,
      projectId,
      isDeleted: false,
    });
    if (!tx) throw new ApiError(404, 'Transaction not found', 'NOT_FOUND');

    tx.isDeleted = true;
    tx.deletedAt = new Date();
    tx.paymentStatus = 'reversed';
    await tx.save();

    await recordAudit({
      projectId,
      userId: req.user!.id,
      action: 'SOFT_DELETE_TRANSACTION',
      entityType: 'FinancialTransaction',
      entityId: tx._id,
      previousState: { amount: tx.amount, transactionType: tx.transactionType },
    });

    res.json({ success: true, data: { deleted: true } });
  })
);

// Budgets
router.get(
  '/budgets',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const budgets = await Budget.find({ projectId: req.params.projectId, isArchived: false })
      .populate('sectionId', 'name color')
      .lean();
    res.json({ success: true, data: budgets });
  })
);

router.post(
  '/budgets',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(budgetSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const budget = await Budget.create({
      ...req.body,
      projectId: req.params.projectId,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: budget });
  })
);

export default router;
