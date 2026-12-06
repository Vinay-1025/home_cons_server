import mongoose, { Document, Schema, Types } from 'mongoose';

export type TransactionType = 'expense' | 'payment' | 'advance' | 'refund' | 'credit' | 'adjustment';
export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'card' | 'other';

export interface IFinancialTransaction extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  transactionDate: string; // YYYY-MM-DD
  transactionType: TransactionType;
  category: string;
  amount: number;
  paymentMethod: PaymentMethod;
  partyName?: string;
  supplierId?: Types.ObjectId | null;
  workerId?: Types.ObjectId | null;
  purchaseId?: Types.ObjectId | null;
  expenseId?: Types.ObjectId | null;
  paymentId?: Types.ObjectId | null;
  workLogId?: Types.ObjectId | null;
  paymentStatus: 'completed' | 'pending' | 'partially_paid' | 'reversed';
  affectsLiability: boolean;
  affectsCashFlow: boolean;
  notes?: string;
  receiptAttachments: Types.ObjectId[];
  clientGeneratedId?: string;
  isDeleted: boolean;
  deletedAt?: Date;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const financialTransactionSchema = new Schema<IFinancialTransaction>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    transactionDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    transactionType: {
      type: String,
      required: true,
      enum: ['expense', 'payment', 'advance', 'refund', 'credit', 'adjustment'],
    },
    category: { type: String, required: true, trim: true, maxlength: 80 },
    amount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other'],
      default: 'cash',
    },
    partyName: { type: String, trim: true, maxlength: 160 },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
    workerId: { type: Schema.Types.ObjectId, ref: 'Worker', default: null },
    purchaseId: { type: Schema.Types.ObjectId, ref: 'Purchase', default: null },
    expenseId: { type: Schema.Types.ObjectId, ref: 'Expense', default: null },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    workLogId: { type: Schema.Types.ObjectId, ref: 'DailyWorkLog', default: null },
    paymentStatus: {
      type: String,
      enum: ['completed', 'pending', 'partially_paid', 'reversed'],
      default: 'completed',
    },
    affectsLiability: { type: Boolean, default: false },
    affectsCashFlow: { type: Boolean, default: false },
    notes: { type: String, trim: true, maxlength: 2000 },
    receiptAttachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    clientGeneratedId: { type: String },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

financialTransactionSchema.index({ projectId: 1, transactionDate: -1 });
financialTransactionSchema.index({ projectId: 1, transactionType: 1, isDeleted: 1 });
financialTransactionSchema.index({ projectId: 1, sectionId: 1 });
financialTransactionSchema.index({ projectId: 1, supplierId: 1 });
financialTransactionSchema.index({ projectId: 1, workerId: 1 });
financialTransactionSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);

export const FinancialTransaction = mongoose.model<IFinancialTransaction>(
  'FinancialTransaction',
  financialTransactionSchema
);
