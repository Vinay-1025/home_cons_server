import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IMilestone extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  title: string;
  description?: string;
  targetDate: string; // YYYY-MM-DD
  completedDate?: string;
  status: 'upcoming' | 'in_progress' | 'completed' | 'delayed';
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const milestoneSchema = new Schema<IMilestone>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    description: { type: String, trim: true, maxlength: 1500 },
    targetDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    completedDate: { type: String },
    status: {
      type: String,
      enum: ['upcoming', 'in_progress', 'completed', 'delayed'],
      default: 'upcoming',
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

milestoneSchema.index({ projectId: 1, targetDate: 1 });

export const Milestone = mongoose.model<IMilestone>('Milestone', milestoneSchema);
