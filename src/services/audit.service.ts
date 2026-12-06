import { ClientSession, Types } from 'mongoose';
import { AuditLog } from '../models/AuditLog';

export async function recordAudit(
  params: {
    projectId: string | Types.ObjectId;
    userId: string | Types.ObjectId;
    action: string;
    entityType: string;
    entityId: string | Types.ObjectId;
    previousState?: Record<string, unknown>;
    newState?: Record<string, unknown>;
    reason?: string;
    ipAddress?: string;
  },
  session: ClientSession | null = null
): Promise<void> {
  await AuditLog.create([params], session ? { session } : undefined);
}
