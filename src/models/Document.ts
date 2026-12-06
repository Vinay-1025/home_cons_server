import mongoose, { Document, Schema, Types } from 'mongoose';

export type DocumentCategory =
  | 'purchase_receipt'
  | 'supplier_invoice'
  | 'payment_proof'
  | 'construction_photo'
  | 'agreement'
  | 'contractor_estimate'
  | 'approval'
  | 'design_plan'
  | 'inspection_report'
  | 'other';

export interface IDocumentRecord extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  title: string;
  category: DocumentCategory;
  attachmentId: Types.ObjectId;
  linkedEntityType?: string;
  linkedEntityId?: Types.ObjectId | null;
  supplierId?: Types.ObjectId | null;
  contractorName?: string;
  documentDate?: string;
  notes?: string;
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const documentSchema = new Schema<IDocumentRecord>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    category: {
      type: String,
      required: true,
      enum: [
        'purchase_receipt',
        'supplier_invoice',
        'payment_proof',
        'construction_photo',
        'agreement',
        'contractor_estimate',
        'approval',
        'design_plan',
        'inspection_report',
        'other',
      ],
    },
    attachmentId: { type: Schema.Types.ObjectId, ref: 'Attachment', required: true },
    linkedEntityType: { type: String, trim: true },
    linkedEntityId: { type: Schema.Types.ObjectId, default: null },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
    contractorName: { type: String, trim: true, maxlength: 160 },
    documentDate: { type: String },
    notes: { type: String, trim: true, maxlength: 2000 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

documentSchema.index({ projectId: 1, category: 1, createdAt: -1 });
documentSchema.index({ projectId: 1, sectionId: 1 });
documentSchema.index({ title: 'text', notes: 'text' });

export const ProjectDocument = mongoose.model<IDocumentRecord>('Document', documentSchema);
