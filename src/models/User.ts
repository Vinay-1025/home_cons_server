import mongoose, { Document, Schema } from 'mongoose';

export type ProjectRole = 'owner' | 'administrator' | 'viewer' | 'contractor';
export type ThemePreference = 'light' | 'dark' | 'system';

export interface IRefreshTokenRecord {
  tokenHash: string;
  expiresAt: Date;
  createdAt?: Date;
  deviceInfo?: string;
}

export interface INotificationPreferences {
  upcomingMilestones: boolean;
  expectedCompletions: boolean;
  pendingSupplierPayments: boolean;
  pendingWages: boolean;
  budgetThreshold: boolean;
  unfinishedDailyReport: boolean;
  failedCloudSync: boolean;
}

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash: string;
  phone?: string;
  themePreference: ThemePreference;
  refreshTokens: IRefreshTokenRecord[];
  passwordResetTokenHash?: string;
  passwordResetExpiresAt?: Date;
  notificationPreferences: INotificationPreferences;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const refreshTokenSchema = new Schema<IRefreshTokenRecord>(
  {
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    createdAt: { type: Date, default: Date.now },
    deviceInfo: { type: String },
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    phone: { type: String, trim: true },
    themePreference: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
    refreshTokens: { type: [refreshTokenSchema], default: [], select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false },
    notificationPreferences: {
      upcomingMilestones: { type: Boolean, default: true },
      expectedCompletions: { type: Boolean, default: true },
      pendingSupplierPayments: { type: Boolean, default: true },
      pendingWages: { type: Boolean, default: true },
      budgetThreshold: { type: Boolean, default: true },
      unfinishedDailyReport: { type: Boolean, default: true },
      failedCloudSync: { type: Boolean, default: true },
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const User = mongoose.model<IUser>('User', userSchema);
