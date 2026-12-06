import mongoose, { Document, Schema, Types } from 'mongoose';

export type SectionStatus = 'not_started' | 'in_progress' | 'on_hold' | 'completed' | 'archived';

export interface IConstructionSection extends Document {
  projectId: Types.ObjectId;
  parentSectionId?: Types.ObjectId | null;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  order: number;
  startDate?: Date;
  expectedCompletionDate?: Date;
  actualCompletionDate?: Date;
  estimatedBudget: number;
  status: SectionStatus;
  progress: number;
  completedAt?: Date;
  reopenedAt?: Date;
  reopenCount: number;
  attachments: Types.ObjectId[];
  clientGeneratedId?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const constructionSectionSchema = new Schema<IConstructionSection>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    parentSectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, trim: true, maxlength: 2000 },
    icon: { type: String, trim: true, maxlength: 60 },
    color: { type: String, trim: true, maxlength: 30 },
    order: { type: Number, default: 0 },
    startDate: { type: Date },
    expectedCompletionDate: { type: Date },
    actualCompletionDate: { type: Date },
    estimatedBudget: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['not_started', 'in_progress', 'on_hold', 'completed', 'archived'],
      default: 'not_started',
    },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    completedAt: { type: Date },
    reopenedAt: { type: Date },
    reopenCount: { type: Number, default: 0, min: 0 },
    attachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    clientGeneratedId: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

constructionSectionSchema.index({ projectId: 1, parentSectionId: 1, order: 1 });
constructionSectionSchema.index({ projectId: 1, status: 1, isArchived: 1 });
constructionSectionSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);

export const ConstructionSection = mongoose.model<IConstructionSection>(
  'ConstructionSection',
  constructionSectionSchema
);
