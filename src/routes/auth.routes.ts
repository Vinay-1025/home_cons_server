import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { authService } from '../services/auth.service';
import { asyncHandler } from '../utils/errors';

const router = Router();

const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  phone: z.string().max(30).optional(),
  deviceInfo: z.string().max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceInfo: z.string().max(120).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
  deviceInfo: z.string().max(120).optional(),
});

const forgotSchema = z.object({ email: z.string().email() });
const resetSchema = z.object({ token: z.string().min(10), newPassword: z.string().min(8).max(128) });

const updatePrefsSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().max(30).optional(),
  themePreference: z.enum(['light', 'dark', 'system']).optional(),
  notificationPreferences: z
    .object({
      upcomingMilestones: z.boolean().optional(),
      expectedCompletions: z.boolean().optional(),
      pendingSupplierPayments: z.boolean().optional(),
      pendingWages: z.boolean().optional(),
      budgetThreshold: z.boolean().optional(),
      unfinishedDailyReport: z.boolean().optional(),
      failedCloudSync: z.boolean().optional(),
    })
    .optional(),
});

router.post(
  '/register',
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.register(req.body);
    res.status(201).json({ success: true, data: result });
  })
);

router.post(
  '/login',
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.login(req.body);
    res.json({ success: true, data: result });
  })
);

router.post(
  '/refresh',
  validateBody(refreshSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.refresh(req.body.refreshToken, req.body.deviceInfo);
    res.json({ success: true, data: result });
  })
);

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    await authService.logout(req.user!.id, req.body?.refreshToken, Boolean(req.body?.allSessions));
    res.json({ success: true, data: { message: 'Logged out successfully' } });
  })
);

router.post(
  '/forgot-password',
  validateBody(forgotSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.requestPasswordReset(req.body.email);
    res.json({
      success: true,
      data: {
        message: 'If an account exists for that email, reset instructions have been issued.',
        ...result,
      },
    });
  })
);

router.post(
  '/reset-password',
  validateBody(resetSchema),
  asyncHandler(async (req, res) => {
    await authService.resetPassword(req.body.token, req.body.newPassword);
    res.json({ success: true, data: { message: 'Password reset successful' } });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const profile = await authService.getProfile(req.user!.id);
    res.json({ success: true, data: profile });
  })
);

router.patch(
  '/me',
  authenticate,
  validateBody(updatePrefsSchema),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const profile = await authService.updatePreferences(req.user!.id, req.body);
    res.json({ success: true, data: profile });
  })
);

export default router;
