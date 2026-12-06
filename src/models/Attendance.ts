import mongoose, { Document, Schema, Types } from 'mongoose';

export type AttendanceType = 'full_day' | 'half_day' | 'custom_hours' | 'absent' | 'paid_leave';
export type PaymentStatus = 'unpaid' | 'partially_paid' | 'paid';

export interface IWageAuditEntry {
  previousWage: number;
  newWage: number;
  reason: string;
  changedBy: Types.ObjectId;
  changedAt: Date;
}

export interface IAttendance extends Document {
  projectId: Types.ObjectId;
  sectionId: Types.ObjectId;
  workerId: Types.ObjectId;
  date: string; // YYYY-MM-DD
  attendanceType: AttendanceType;
  hoursWorked?: number;
  calculatedWage: number;
  overrideWage?: number;
  finalWage: number;
  overrideReason?: string;
  wageAuditTrail: IWageAuditEntry[];
  amountPaid: number;
  pendingWage: number;
  paymentStatus: PaymentStatus;
  notes?: string;
  attachments: Types.ObjectId[];
  clientGeneratedId?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const wageAuditSchema = new Schema<IWageAuditEntry>(
  {
    previousWage: { type: Number, required: true },
    newWage: { type: Number, required: true },
    reason: { type: String, required: true, trim: true },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const attendanceSchema = new Schema<IAttendance>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'ConstructionSection', required: true },
    workerId: { type: Schema.Types.ObjectId, ref: 'Worker', required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    attendanceType: {
      type: String,
      required: true,
      enum: ['full_day', 'half_day', 'custom_hours', 'absent', 'paid_leave'],
    },
    hoursWorked: { type: Number, min: 0, max: 24 },
    calculatedWage: { type: Number, required: true, min: 0 },
    overrideWage: { type: Number, min: 0 },
    finalWage: { type: Number, required: true, min: 0 },
    overrideReason: { type: String, trim: true, maxlength: 500 },
    wageAuditTrail: { type: [wageAuditSchema], default: [] },
    amountPaid: { type: Number, default: 0, min: 0 },
    pendingWage: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ['unpaid', 'partially_paid', 'paid'], default: 'unpaid' },
    notes: { type: String, trim: true, maxlength: 1000 },
    attachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    clientGeneratedId: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

attendanceSchema.index({ projectId: 1, date: -1 });
attendanceSchema.index({ projectId: 1, workerId: 1, date: -1 });
attendanceSchema.index({ projectId: 1, sectionId: 1, date: -1 });
attendanceSchema.index(
  { projectId: 1, clientGeneratedId: 1 },
  { unique: true, partialFilterExpression: { clientGeneratedId: { $type: 'string' } } }
);

export const Attendance = mongoose.model<IAttendance>('Attendance', attendanceSchema);
