import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IWorkCompletionSummary extends Document {
  projectId: Types.ObjectId;
  sectionId: Types.ObjectId;
  finalDescription?: string;
  actualCompletionDate: Date;
  totalDurationDays: number;
  totalWorkingDays: number;
  totalStoppedDays: number;
  totalLabourExpense: number;
  totalMaterialExpense: number;
  otherExpense: number;
  totalSectionCost: number;
  originalBudget: number;
  budgetVariance: number; // originalBudget - totalSectionCost
  finalObservations?: string;
  issuesResolved?: string;
  outstandingIssues?: string;
  finalPhotos: Types.ObjectId[];
  supportingDocuments: Types.ObjectId[];
  completionNotes?: string;
  isLatest: boolean;
  reopenedAt?: Date;
  reopenReason?: string;
  reopenedBy?: Types.ObjectId;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const workCompletionSummarySchema = new Schema<IWorkCompletionSummary>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', required: true },
    finalDescription: { type: String, trim: true, maxlength: 4000 },
    actualCompletionDate: { type: Date, required: true },
    totalDurationDays: { type: Number, default: 0, min: 0 },
    totalWorkingDays: { type: Number, default: 0, min: 0 },
    totalStoppedDays: { type: Number, default: 0, min: 0 },
    totalLabourExpense: { type: Number, default: 0 },
    totalMaterialExpense: { type: Number, default: 0 },
    otherExpense: { type: Number, default: 0 },
    totalSectionCost: { type: Number, default: 0 },
    originalBudget: { type: Number, default: 0 },
    budgetVariance: { type: Number, default: 0 },
    finalObservations: { type: String, trim: true, maxlength: 3000 },
    issuesResolved: { type: String, trim: true, maxlength: 3000 },
    outstandingIssues: { type: String, trim: true, maxlength: 3000 },
    finalPhotos: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    supportingDocuments: [{ type: Schema.Types.ObjectId, ref: 'Document' }],
    completionNotes: { type: String, trim: true, maxlength: 3000 },
    isLatest: { type: Boolean, default: true },
    reopenedAt: { type: Date },
    reopenReason: { type: String, trim: true, maxlength: 1000 },
    reopenedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

workCompletionSummarySchema.index({ projectId: 1, sectionId: 1, createdAt: -1 });

export const WorkCompletionSummary = mongoose.model<IWorkCompletionSummary>(
  'WorkCompletionSummary',
  workCompletionSummarySchema
);
