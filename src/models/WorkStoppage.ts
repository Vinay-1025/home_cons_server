import mongoose, { Document, Schema, Types } from 'mongoose';

export type StoppageReason =
  | 'rain'
  | 'material_shortage'
  | 'labour_unavailable'
  | 'contractor_unavailable'
  | 'payment_delay'
  | 'govt_approval_delay'
  | 'equipment_failure'
  | 'planned_holiday'
  | 'personal'
  | 'other';

export interface IWorkStoppage extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  date: string; // YYYY-MM-DD
  reason: StoppageReason;
  description?: string;
  expectedRestartDate?: string;
  actualRestartDate?: string;
  photos: Types.ObjectId[];
  documents: Types.ObjectId[];
  notes?: string;
  clientGeneratedId?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const workStoppageSchema = new Schema<IWorkStoppage>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    reason: {
      type: String,
      required: true,
      enum: [
        'rain',
        'material_shortage',
        'labour_unavailable',
        'contractor_unavailable',
        'payment_delay',
        'govt_approval_delay',
        'equipment_failure',
        'planned_holiday',
        'personal',
        'other',
      ],
    },
    description: { type: String, trim: true, maxlength: 2000 },
    expectedRestartDate: { type: String },
    actualRestartDate: { type: String },
    photos: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    documents: [{ type: Schema.Types.ObjectId, ref: 'Document' }],
    notes: { type: String, trim: true, maxlength: 2000 },
    clientGeneratedId: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

workStoppageSchema.index({ projectId: 1, date: -1 });
workStoppageSchema.index({ projectId: 1, sectionId: 1, date: -1 });
workStoppageSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);

export const WorkStoppage = mongoose.model<IWorkStoppage>('WorkStoppage', workStoppageSchema);
