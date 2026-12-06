import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IDailyWorkLog extends Document {
  projectId: Types.ObjectId;
  sectionId: Types.ObjectId;
  workDate: string; // YYYY-MM-DD for exact calendar association
  title: string;
  category?: string;
  description?: string;
  location?: string;
  quantityCompleted?: number;
  measurementUnit?: string;
  workersInvolved: Types.ObjectId[];
  relatedMaterialPurchases: Types.ObjectId[];
  relatedExpenses: Types.ObjectId[];
  progressPercentage?: number;
  startTime?: string;
  endTime?: string;
  notes?: string;
  issues?: string;
  nextDayPlan?: string;
  beforePhotos: Types.ObjectId[];
  duringPhotos: Types.ObjectId[];
  afterPhotos: Types.ObjectId[];
  attachments: Types.ObjectId[];
  status: 'draft' | 'logged' | 'completed';
  clientGeneratedId?: string;
  version: number;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const dailyWorkLogSchema = new Schema<IDailyWorkLog>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', required: true },
    workDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    category: { type: String, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 4000 },
    location: { type: String, trim: true, maxlength: 200 },
    quantityCompleted: { type: Number, min: 0 },
    measurementUnit: { type: String, trim: true, maxlength: 40 },
    workersInvolved: [{ type: Schema.Types.ObjectId, ref: 'Worker' }],
    relatedMaterialPurchases: [{ type: Schema.Types.ObjectId, ref: 'Purchase' }],
    relatedExpenses: [{ type: Schema.Types.ObjectId, ref: 'Expense' }],
    progressPercentage: { type: Number, min: 0, max: 100 },
    startTime: { type: String, trim: true, maxlength: 20 },
    endTime: { type: String, trim: true, maxlength: 20 },
    notes: { type: String, trim: true, maxlength: 2000 },
    issues: { type: String, trim: true, maxlength: 2000 },
    nextDayPlan: { type: String, trim: true, maxlength: 2000 },
    beforePhotos: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    duringPhotos: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    afterPhotos: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    attachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    status: { type: String, enum: ['draft', 'logged', 'completed'], default: 'logged' },
    clientGeneratedId: { type: String },
    version: { type: Number, default: 1 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

dailyWorkLogSchema.index({ projectId: 1, sectionId: 1, workDate: -1 });
dailyWorkLogSchema.index({ projectId: 1, workDate: -1 });
dailyWorkLogSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);
dailyWorkLogSchema.index({ title: 'text', description: 'text', notes: 'text', category: 'text' });

export const DailyWorkLog = mongoose.model<IDailyWorkLog>('DailyWorkLog', dailyWorkLogSchema);
