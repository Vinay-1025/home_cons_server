import mongoose, { Document, Schema, Types } from 'mongoose';

export type NotificationType =
  | 'upcoming_milestone'
  | 'expected_completion'
  | 'pending_supplier_payment'
  | 'pending_wages'
  | 'budget_threshold_exceeded'
  | 'unfinished_daily_report'
  | 'failed_cloud_sync'
  | 'reminder';

export interface INotification extends Document {
  projectId: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  title: string;
  message: string;
  entityType?: string;
  entityId?: Types.ObjectId | null;
  isRead: boolean;
  readAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      required: true,
      enum: [
        'upcoming_milestone',
        'expected_completion',
        'pending_supplier_payment',
        'pending_wages',
        'budget_threshold_exceeded',
        'unfinished_daily_report',
        'failed_cloud_sync',
        'reminder',
      ],
    },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    entityType: { type: String },
    entityId: { type: Schema.Types.ObjectId, default: null },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, projectId: 1, isRead: 1, createdAt: -1 });

export const Notification = mongoose.model<INotification>('Notification', notificationSchema);
