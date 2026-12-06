import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { IUser, ThemePreference, User } from '../models/User';
import { ApiError } from '../utils/errors';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signAccessToken(user: { id: string; email: string }): string {
  return jwt.sign(
    { sub: user.id, email: user.email, type: 'access' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRY as jwt.SignOptions['expiresIn'] }
  );
}

function signRefreshToken(user: { id: string; email: string }): string {
  return jwt.sign(
    { sub: user.id, email: user.email, type: 'refresh', jti: crypto.randomUUID() },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRY as jwt.SignOptions['expiresIn'] }
  );
}

function parseExpiryMs(expiry: string): number {
  const match = expiry.match(/^(\d+)([smhd])$/);
  if (!match) return 30 * 24 * 60 * 60 * 1000;
  const val = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return val * multipliers[unit];
}

export interface AuthTokensResponse {
  user: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    themePreference: ThemePreference;
    notificationPreferences: IUser['notificationPreferences'];
  };
  accessToken: string;
  refreshToken: string;
}

function serializeUser(user: IUser): AuthTokensResponse['user'] {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone,
    themePreference: user.themePreference,
    notificationPreferences: user.notificationPreferences,
  };
}

export class AuthService {
  async register(input: {
    name: string;
    email: string;
    password: string;
    phone?: string;
    deviceInfo?: string;
  }): Promise<AuthTokensResponse> {
    const existing = await User.findOne({ email: input.email.toLowerCase() });
    if (existing) {
      throw new ApiError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = new User({
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash,
      phone: input.phone,
    });

    const accessToken = signAccessToken({ id: user._id.toString(), email: user.email });
    const refreshToken = signRefreshToken({ id: user._id.toString(), email: user.email });
    user.refreshTokens.push({
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + parseExpiryMs(env.JWT_REFRESH_EXPIRY)),
      deviceInfo: input.deviceInfo,
    });

    await user.save();
    return { user: serializeUser(user), accessToken, refreshToken };
  }

  async login(input: {
    email: string;
    password: string;
    deviceInfo?: string;
  }): Promise<AuthTokensResponse> {
    const user = await User.findOne({ email: input.email.toLowerCase() }).select(
      '+passwordHash +refreshTokens'
    );
    if (!user || !user.isActive) {
      throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    // Prune expired tokens & cap stored sessions
    const now = new Date();
    user.refreshTokens = user.refreshTokens
      .filter((t) => t.expiresAt > now)
      .slice(-9);

    const accessToken = signAccessToken({ id: user._id.toString(), email: user.email });
    const refreshToken = signRefreshToken({ id: user._id.toString(), email: user.email });
    user.refreshTokens.push({
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + parseExpiryMs(env.JWT_REFRESH_EXPIRY)),
      deviceInfo: input.deviceInfo,
    });
    await user.save();

    return { user: serializeUser(user), accessToken, refreshToken };
  }

  async refresh(refreshToken: string, deviceInfo?: string): Promise<AuthTokensResponse> {
    let decoded: { sub: string; email: string; type: string };
    try {
      decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as typeof decoded;
    } catch {
      throw new ApiError(401, 'Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
    }
    if (decoded.type !== 'refresh') {
      throw new ApiError(401, 'Invalid token type', 'INVALID_REFRESH_TOKEN');
    }

    const user = await User.findById(decoded.sub).select('+refreshTokens');
    if (!user || !user.isActive) {
      throw new ApiError(401, 'Account not found or inactive', 'UNAUTHORIZED');
    }

    const incomingHash = hashToken(refreshToken);
    const now = new Date();
    const matchIndex = user.refreshTokens.findIndex(
      (t) => t.tokenHash === incomingHash && t.expiresAt > now
    );

    if (matchIndex === -1) {
      // Possible token reuse: revoke all active sessions for safety
      user.refreshTokens = [];
      await user.save();
      throw new ApiError(401, 'Refresh token revoked or expired', 'REFRESH_TOKEN_REUSE');
    }

    // Rotate refresh token
    user.refreshTokens.splice(matchIndex, 1);
    const newAccessToken = signAccessToken({ id: user._id.toString(), email: user.email });
    const newRefreshToken = signRefreshToken({ id: user._id.toString(), email: user.email });
    user.refreshTokens.push({
      tokenHash: hashToken(newRefreshToken),
      expiresAt: new Date(Date.now() + parseExpiryMs(env.JWT_REFRESH_EXPIRY)),
      deviceInfo,
    });
    await user.save();

    return { user: serializeUser(user), accessToken: newAccessToken, refreshToken: newRefreshToken };
  }

  async logout(userId: string, refreshToken?: string, allSessions = false): Promise<void> {
    const user = await User.findById(userId).select('+refreshTokens');
    if (!user) return;
    if (allSessions || !refreshToken) {
      user.refreshTokens = [];
    } else {
      const targetHash = hashToken(refreshToken);
      user.refreshTokens = user.refreshTokens.filter((t) => t.tokenHash !== targetHash);
    }
    await user.save();
  }

  async requestPasswordReset(email: string): Promise<{ resetTokenPreview?: string }> {
    const user = await User.findOne({ email: email.toLowerCase() }).select(
      '+passwordResetTokenHash +passwordResetExpiresAt'
    );
    if (!user) {
      // Do not reveal user existence
      return {};
    }

    const rawToken = crypto.randomBytes(24).toString('hex');
    user.passwordResetTokenHash = hashToken(rawToken);
    user.passwordResetExpiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save();

    if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD) {
      const transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
      });
      await transporter.sendMail({
        from: env.SMTP_USER,
        to: user.email,
        subject: 'BuildLedger Password Reset',
        text: `Use this reset code within 1 hour: ${rawToken}`,
      });
    } else {
      logger.info({ email: user.email }, 'SMTP not configured; generated password reset token');
    }

    return env.NODE_ENV === 'test' || env.NODE_ENV === 'development'
      ? { resetTokenPreview: rawToken }
      : {};
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const tokenHash = hashToken(token);
    const user = await User.findOne({
      passwordResetTokenHash: tokenHash,
      passwordResetExpiresAt: { $gt: new Date() },
    }).select('+passwordHash +refreshTokens +passwordResetTokenHash +passwordResetExpiresAt');

    if (!user) {
      throw new ApiError(400, 'Reset token is invalid or expired', 'INVALID_RESET_TOKEN');
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.passwordResetTokenHash = undefined;
    user.passwordResetExpiresAt = undefined;
    user.refreshTokens = []; // Revoke all existing sessions
    await user.save();
  }

  async getProfile(userId: string) {
    const user = await User.findById(userId);
    if (!user) throw new ApiError(404, 'User not found', 'NOT_FOUND');
    return serializeUser(user);
  }

  async updatePreferences(
    userId: string,
    updates: {
      name?: string;
      phone?: string;
      themePreference?: ThemePreference;
      notificationPreferences?: Partial<IUser['notificationPreferences']>;
    }
  ) {
    const user = await User.findById(userId);
    if (!user) throw new ApiError(404, 'User not found', 'NOT_FOUND');
    if (updates.name !== undefined) user.name = updates.name;
    if (updates.phone !== undefined) user.phone = updates.phone;
    if (updates.themePreference !== undefined) user.themePreference = updates.themePreference;
    if (updates.notificationPreferences) {
      user.notificationPreferences = {
        ...user.notificationPreferences,
        ...updates.notificationPreferences,
      };
    }
    await user.save();
    return serializeUser(user);
  }
}

export const authService = new AuthService();
