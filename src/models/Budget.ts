import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IBudget extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  category?: string;
  allocatedAmount: number;
  alertThresholdPercent: number;
  notes?: string;
  attachments: Types.ObjectId[];
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const budgetSchema = new Schema<IBudget>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    category: { type: String, trim: true, maxlength: 80 },
    allocatedAmount: { type: Number, required: true, min: 0 },
    alertThresholdPercent: { type: Number, default: 85, min: 1, max: 100 },
    notes: { type: String, trim: true, maxlength: 1000 },
    attachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

budgetSchema.index({ projectId: 1, sectionId: 1, category: 1 });

export const Budget = mongoose.model<IBudget>('Budget', budgetSchema);
