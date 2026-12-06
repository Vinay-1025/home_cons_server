import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IMaterial extends Document {
  projectId: Types.ObjectId;
  name: string;
  category: string;
  defaultUnit: string;
  trackInventory: boolean;
  stockReceived: number;
  stockConsumed: number;
  wastage: number;
  notes?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const materialSchema = new Schema<IMaterial>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    category: { type: String, default: 'general', trim: true, maxlength: 80 },
    defaultUnit: { type: String, default: 'units', trim: true, maxlength: 30 },
    trackInventory: { type: Boolean, default: false },
    stockReceived: { type: Number, default: 0, min: 0 },
    stockConsumed: { type: Number, default: 0, min: 0 },
    wastage: { type: Number, default: 0, min: 0 },
    notes: { type: String, trim: true, maxlength: 1000 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

materialSchema.index({ projectId: 1, name: 1 });
materialSchema.index({ name: 'text', category: 'text' });

export const Material = mongoose.model<IMaterial>('Material', materialSchema);
