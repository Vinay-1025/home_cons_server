import mongoose, { Document, Schema, Types } from 'mongoose';
import { PaymentMethod } from './FinancialTransaction';

export type PaidToType = 'supplier' | 'worker' | 'contractor' | 'other';

export interface IPayment extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  paymentDate: string; // YYYY-MM-DD
  amount: number;
  paymentMethod: PaymentMethod;
  paidToType: PaidToType;
  partyName?: string;
  supplierId?: Types.ObjectId | null;
  workerId?: Types.ObjectId | null;
  purchaseId?: Types.ObjectId | null;
  expenseId?: Types.ObjectId | null;
  attendanceIds: Types.ObjectId[];
  isAdvance: boolean;
  advanceAppliedAmount: number;
  referenceNumber?: string;
  notes?: string;
  receiptAttachments: Types.ObjectId[];
  allowOverpayment: boolean;
  isReversed: boolean;
  reversedAt?: Date;
  reversalReason?: string;
  clientGeneratedId?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    paymentDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    amount: { type: Number, required: true, min: 0.01 },
    paymentMethod: {
      type: String,
      enum: ['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other'],
      default: 'bank_transfer',
    },
    paidToType: {
      type: String,
      enum: ['supplier', 'worker', 'contractor', 'other'],
      default: 'other',
    },
    partyName: { type: String, trim: true, maxlength: 160 },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
    workerId: { type: Schema.Types.ObjectId, ref: 'Worker', default: null },
    purchaseId: { type: Schema.Types.ObjectId, ref: 'Purchase', default: null },
    expenseId: { type: Schema.Types.ObjectId, ref: 'Expense', default: null },
    attendanceIds: [{ type: Schema.Types.ObjectId, ref: 'Attendance' }],
    isAdvance: { type: Boolean, default: false },
    advanceAppliedAmount: { type: Number, default: 0, min: 0 },
    referenceNumber: { type: String, trim: true, maxlength: 100 },
    notes: { type: String, trim: true, maxlength: 2000 },
    receiptAttachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    allowOverpayment: { type: Boolean, default: false },
    isReversed: { type: Boolean, default: false },
    reversedAt: { type: Date },
    reversalReason: { type: String, trim: true, maxlength: 500 },
    clientGeneratedId: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

paymentSchema.index({ projectId: 1, paymentDate: -1 });
paymentSchema.index({ projectId: 1, purchaseId: 1 });
paymentSchema.index({ projectId: 1, supplierId: 1 });
paymentSchema.index({ projectId: 1, workerId: 1 });
paymentSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);

export const Payment = mongoose.model<IPayment>('Payment', paymentSchema);
