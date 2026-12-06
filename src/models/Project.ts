import mongoose, { Document, Schema, Types } from 'mongoose';
import { ProjectRole } from './User';

export type ProjectStatus = 'planning' | 'active' | 'on_hold' | 'completed' | 'archived';

export interface IProjectMember {
  userId: Types.ObjectId;
  role: ProjectRole;
  addedAt: Date;
}

export interface IProject extends Document {
  name: string;
  description?: string;
  location?: string;
  areaSqFt?: number;
  currency: string;
  status: ProjectStatus;
  startDate?: Date;
  expectedCompletionDate?: Date;
  actualCompletionDate?: Date;
  totalBudget: number;
  budgetAlertThresholdPercent: number;
  ownerId: Types.ObjectId;
  members: IProjectMember[];
  attachments: Types.ObjectId[];
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const projectMemberSchema = new Schema<IProjectMember>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['owner', 'administrator', 'viewer', 'contractor'], required: true },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const projectSchema = new Schema<IProject>(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 2000 },
    location: { type: String, trim: true, maxlength: 240 },
    areaSqFt: { type: Number, min: 0 },
    currency: { type: String, default: 'INR', uppercase: true, maxlength: 10 },
    status: {
      type: String,
      enum: ['planning', 'active', 'on_hold', 'completed', 'archived'],
      default: 'active',
    },
    startDate: { type: Date },
    expectedCompletionDate: { type: Date },
    actualCompletionDate: { type: Date },
    totalBudget: { type: Number, default: 0, min: 0 },
    budgetAlertThresholdPercent: { type: Number, default: 85, min: 1, max: 100 },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    members: { type: [projectMemberSchema], default: [] },
    attachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

projectSchema.index({ ownerId: 1, isArchived: 1 });
projectSchema.index({ 'members.userId': 1 });

export const Project = mongoose.model<IProject>('Project', projectSchema);
