import mongoose, { Document, Schema, Types } from 'mongoose';
import { PaymentStatus } from './Attendance';

export type ExpenseCategory =
  | 'material'
  | 'labour'
  | 'contractor'
  | 'equipment_rental'
  | 'transportation'
  | 'permits'
  | 'utilities'
  | 'other';

export interface IExpense extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  workLogId?: Types.ObjectId | null;
  workStoppageId?: Types.ObjectId | null;
  date: string; // YYYY-MM-DD
  category: ExpenseCategory;
  title: string;
  description?: string;
  amount: number;
  amountPaid: number;
  pendingAmount: number;
  paymentStatus: PaymentStatus;
  paidTo?: string;
  supplierId?: Types.ObjectId | null;
  workerId?: Types.ObjectId | null;
  receiptAttachments: Types.ObjectId[];
  notes?: string;
  clientGeneratedId?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const expenseSchema = new Schema<IExpense>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    workLogId: { type: Schema.Types.ObjectId, ref: 'DailyWorkLog', default: null },
    workStoppageId: { type: Schema.Types.ObjectId, ref: 'WorkStoppage', default: null },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    category: {
      type: String,
      required: true,
      enum: [
        'material',
        'labour',
        'contractor',
        'equipment_rental',
        'transportation',
        'permits',
        'utilities',
        'other',
      ],
    },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    description: { type: String, trim: true, maxlength: 2000 },
    amount: { type: Number, required: true, min: 0 },
    amountPaid: { type: Number, default: 0, min: 0 },
    pendingAmount: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ['unpaid', 'partially_paid', 'paid'], default: 'unpaid' },
    paidTo: { type: String, trim: true, maxlength: 160 },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
    workerId: { type: Schema.Types.ObjectId, ref: 'Worker', default: null },
    receiptAttachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    notes: { type: String, trim: true, maxlength: 2000 },
    clientGeneratedId: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

expenseSchema.index({ projectId: 1, date: -1 });
expenseSchema.index({ projectId: 1, sectionId: 1, date: -1 });
expenseSchema.index({ projectId: 1, category: 1 });
expenseSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);

export const Expense = mongoose.model<IExpense>('Expense', expenseSchema);
