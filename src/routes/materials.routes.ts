import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireProjectAccess } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { Material } from '../models/Material';
import { Purchase } from '../models/Purchase';
import { Supplier } from '../models/Supplier';
import { financialService } from '../services/financial.service';
import { ApiError, asyncHandler } from '../utils/errors';

const router = Router({ mergeParams: true });

const materialSchema = z.object({
  name: z.string().min(1).max(140),
  category: z.string().max(80).default('general'),
  defaultUnit: z.string().max(30).default('units'),
  trackInventory: z.boolean().default(false),
  stockReceived: z.number().min(0).default(0),
  stockConsumed: z.number().min(0).default(0),
  wastage: z.number().min(0).default(0),
  notes: z.string().max(1000).optional(),
});

const supplierSchema = z.object({
  name: z.string().min(1).max(160),
  contactPerson: z.string().max(120).optional(),
  phone: z.string().max(30).optional(),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().max(500).optional(),
  gstNumber: z.string().max(30).optional(),
  categories: z.array(z.string()).default([]),
  notes: z.string().max(1500).optional(),
});

router.use(authenticate, requireProjectAccess());

// Materials
router.get(
  '/materials',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const projectId = req.params.projectId as string;
    const materials = await Material.find({ projectId, isArchived: false }).sort({ name: 1 }).lean();

    const priceComparison = await Purchase.aggregate([
      { $match: { projectId: new Types.ObjectId(projectId), isArchived: false } },
      { $unwind: '$items' },
      {
        $group: {
          _id: { materialName: { $toLower: '$items.materialName' }, supplierName: '$supplierName' },
          displayName: { $first: '$items.materialName' },
          avgUnitPrice: { $avg: '$items.unitPrice' },
          minUnitPrice: { $min: '$items.unitPrice' },
          maxUnitPrice: { $max: '$items.unitPrice' },
          totalQuantity: { $sum: '$items.quantity' },
          unit: { $first: '$items.unit' },
          lastPurchaseDate: { $max: '$purchaseDate' },
        },
      },
      { $sort: { displayName: 1, avgUnitPrice: 1 } },
    ]);

    res.json({
      success: true,
      data: {
        materials: materials.map((m) => ({
          ...m,
          remainingStock: Math.max(0, m.stockReceived - m.stockConsumed - m.wastage),
        })),
        priceComparison,
      },
    });
  })
);

router.post(
  '/materials',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(materialSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const material = await Material.create({
      ...req.body,
      projectId: req.params.projectId,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: material });
  })
);

router.patch(
  '/materials/:materialId',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(materialSchema.partial()),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const material = await Material.findOneAndUpdate(
      { _id: req.params.materialId, projectId: req.params.projectId, isArchived: false },
      { $set: req.body },
      { new: true }
    );
    if (!material) throw new ApiError(404, 'Material not found', 'NOT_FOUND');
    res.json({ success: true, data: material });
  })
);

// Suppliers
router.get(
  '/suppliers',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const balances = await financialService.getSupplierBalances(req.params.projectId as string);
    res.json({ success: true, data: balances });
  })
);

router.post(
  '/suppliers',
  requireProjectAccess(['owner', 'administrator', 'contractor']),
  validateBody(supplierSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const supplier = await Supplier.create({
      ...req.body,
      projectId: req.params.projectId,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: supplier });
  })
);

router.patch(
  '/suppliers/:supplierId',
  requireProjectAccess(['owner', 'administrator']),
  validateBody(supplierSchema.partial()),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const supplier = await Supplier.findOneAndUpdate(
      { _id: req.params.supplierId, projectId: req.params.projectId, isArchived: false },
      { $set: req.body },
      { new: true }
    );
    if (!supplier) throw new ApiError(404, 'Supplier not found', 'NOT_FOUND');
    res.json({ success: true, data: supplier });
  })
);

router.get(
  '/suppliers/:supplierId/history',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const supplier = await Supplier.findOne({
      _id: req.params.supplierId,
      projectId: req.params.projectId,
    }).lean();
    if (!supplier) throw new ApiError(404, 'Supplier not found', 'NOT_FOUND');

    const purchases = await Purchase.find({
      projectId: req.params.projectId,
      supplierId: req.params.supplierId,
      isArchived: false,
    })
      .populate('sectionId', 'name')
      .sort({ purchaseDate: -1 })
      .lean();

    res.json({ success: true, data: { supplier, purchases } });
  })
);

export default router;
