import mongoose, { Document, Schema, Types } from 'mongoose';
import { PaymentStatus } from './Attendance';

export interface IPurchaseLineItem {
  materialId?: Types.ObjectId;
  materialName: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
}

export interface IPurchase extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  supplierId?: Types.ObjectId | null;
  supplierName?: string;
  invoiceNumber?: string;
  purchaseDate: string; // YYYY-MM-DD
  items: IPurchaseLineItem[];
  subtotal: number;
  discount: number;
  tax: number;
  transportation: number;
  loadingUnloading: number;
  otherCharges: number;
  totalAmount: number;
  amountPaid: number;
  pendingAmount: number;
  paymentStatus: PaymentStatus;
  receiptAttachments: Types.ObjectId[];
  notes?: string;
  clientGeneratedId?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseLineItemSchema = new Schema<IPurchaseLineItem>(
  {
    materialId: { type: Schema.Types.ObjectId, ref: 'Material' },
    materialName: { type: String, required: true, trim: true, maxlength: 140 },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, required: true, trim: true, maxlength: 30 },
    unitPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const purchaseSchema = new Schema<IPurchase>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
    supplierName: { type: String, trim: true, maxlength: 160 },
    invoiceNumber: { type: String, trim: true, maxlength: 80 },
    purchaseDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    items: { type: [purchaseLineItemSchema], required: true, validate: [(v: unknown[]) => v.length > 0, 'At least one line item required'] },
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    tax: { type: Number, default: 0, min: 0 },
    transportation: { type: Number, default: 0, min: 0 },
    loadingUnloading: { type: Number, default: 0, min: 0 },
    otherCharges: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    amountPaid: { type: Number, default: 0, min: 0 },
    pendingAmount: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ['unpaid', 'partially_paid', 'paid'], default: 'unpaid' },
    receiptAttachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    notes: { type: String, trim: true, maxlength: 2000 },
    clientGeneratedId: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

purchaseSchema.index({ projectId: 1, purchaseDate: -1 });
purchaseSchema.index({ projectId: 1, sectionId: 1, purchaseDate: -1 });
purchaseSchema.index({ projectId: 1, supplierId: 1 });
purchaseSchema.index({ projectId: 1, paymentStatus: 1 });
purchaseSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);

export const Purchase = mongoose.model<IPurchase>('Purchase', purchaseSchema);
