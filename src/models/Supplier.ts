import mongoose, { Document, Schema, Types } from 'mongoose';

export interface ISupplier extends Document {
  projectId: Types.ObjectId;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  gstNumber?: string;
  categories: string[];
  notes?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const supplierSchema = new Schema<ISupplier>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    contactPerson: { type: String, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 30 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    address: { type: String, trim: true, maxlength: 500 },
    gstNumber: { type: String, trim: true, maxlength: 30 },
    categories: { type: [String], default: [] },
    notes: { type: String, trim: true, maxlength: 1500 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

supplierSchema.index({ projectId: 1, isArchived: 1 });
supplierSchema.index({ name: 'text', contactPerson: 'text' });

export const Supplier = mongoose.model<ISupplier>('Supplier', supplierSchema);
