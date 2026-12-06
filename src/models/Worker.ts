import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IWorker extends Document {
  projectId: Types.ObjectId;
  name: string;
  phone?: string;
  workCategory: string;
  dailyWage: number;
  paymentPreference?: string;
  notes?: string;
  isActive: boolean;
  clientGeneratedId?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const workerSchema = new Schema<IWorker>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 30 },
    workCategory: { type: String, required: true, trim: true, maxlength: 80 },
    dailyWage: { type: Number, required: true, min: 0 },
    paymentPreference: { type: String, trim: true, maxlength: 60 },
    notes: { type: String, trim: true, maxlength: 1000 },
    isActive: { type: Boolean, default: true },
    clientGeneratedId: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

workerSchema.index({ projectId: 1, isActive: 1, isArchived: 1 });
workerSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);
workerSchema.index({ name: 'text', workCategory: 'text' });

export const Worker = mongoose.model<IWorker>('Worker', workerSchema);
