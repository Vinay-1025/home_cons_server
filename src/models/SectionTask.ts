import mongoose, { Document, Schema, Types } from 'mongoose';

export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface ISectionTask extends Document {
  projectId: Types.ObjectId;
  sectionId: Types.ObjectId;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignedTo?: string;
  dueDate?: Date;
  completedAt?: Date;
  order: number;
  progressWeight: number;
  clientGeneratedId?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const sectionTaskSchema = new Schema<ISectionTask>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', required: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    description: { type: String, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ['todo', 'in_progress', 'blocked', 'completed'],
      default: 'todo',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'urgent'],
      default: 'medium',
    },
    assignedTo: { type: String, trim: true, maxlength: 120 },
    dueDate: { type: Date },
    completedAt: { type: Date },
    order: { type: Number, default: 0 },
    progressWeight: { type: Number, default: 1, min: 0 },
    clientGeneratedId: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

sectionTaskSchema.index({ projectId: 1, sectionId: 1, order: 1 });
sectionTaskSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);

export const SectionTask = mongoose.model<ISectionTask>('SectionTask', sectionTaskSchema);
