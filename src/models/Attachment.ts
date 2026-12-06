import mongoose, { Document, Schema, Types } from 'mongoose';

export type AttachmentEntityType =
  | 'project'
  | 'section'
  | 'daily_work'
  | 'stoppage'
  | 'completion'
  | 'purchase'
  | 'expense'
  | 'payment'
  | 'attendance'
  | 'budget'
  | 'document';

export type PhotoStage = 'before' | 'during' | 'after' | 'final' | 'receipt' | 'general';

export interface IAttachment extends Document {
  projectId: Types.ObjectId;
  sectionId?: Types.ObjectId | null;
  entityType: AttachmentEntityType;
  entityId?: Types.ObjectId | null;
  storageProvider: 'cloudinary' | 'local-dev';
  storageKey: string;
  thumbnailKey?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  caption?: string;
  photoStage: PhotoStage;
  capturedAt: Date;
  locationMeta?: {
    latitude?: number;
    longitude?: number;
    label?: string;
  };
  uploadStatus: 'pending' | 'uploaded' | 'failed';
  createdBy: Types.ObjectId;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const attachmentSchema = new Schema<IAttachment>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', default: null },
    entityType: {
      type: String,
      required: true,
      enum: [
        'project',
        'section',
        'daily_work',
        'stoppage',
        'completion',
        'purchase',
        'expense',
        'payment',
        'attendance',
        'budget',
        'document',
      ],
    },
    entityId: { type: Schema.Types.ObjectId, default: null },
    storageProvider: { type: String, enum: ['cloudinary', 'local-dev'], required: true },
    storageKey: { type: String, required: true },
    thumbnailKey: { type: String },
    fileName: { type: String, required: true, trim: true, maxlength: 255 },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 0 },
    caption: { type: String, trim: true, maxlength: 500 },
    photoStage: {
      type: String,
      enum: ['before', 'during', 'after', 'final', 'receipt', 'general'],
      default: 'general',
    },
    capturedAt: { type: Date, default: Date.now },
    locationMeta: {
      latitude: { type: Number },
      longitude: { type: Number },
      label: { type: String, trim: true, maxlength: 200 },
    },
    uploadStatus: { type: String, enum: ['pending', 'uploaded', 'failed'], default: 'uploaded' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

attachmentSchema.index({ projectId: 1, entityType: 1, entityId: 1 });
attachmentSchema.index({ projectId: 1, sectionId: 1, capturedAt: -1 });

export const Attachment = mongoose.model<IAttachment>('Attachment', attachmentSchema);
