import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env';
import { IProject, Project } from '../models/Project';
import { ProjectRole, User } from '../models/User';
import { ApiError } from '../utils/errors';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    name: string;
  };
  project?: IProject;
  projectRole?: ProjectRole;
}

export interface JwtPayload {
  sub: string;
  email: string;
  type: 'access' | 'refresh';
}

export async function authenticate(req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiError(401, 'Authentication required', 'UNAUTHORIZED');
    }
    const token = authHeader.slice(7).trim();
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
    if (decoded.type !== 'access') {
      throw new ApiError(401, 'Invalid access token', 'INVALID_TOKEN');
    }
    const user = await User.findById(decoded.sub).select('email name isActive').lean();
    if (!user || !user.isActive) {
      throw new ApiError(401, 'Account not found or inactive', 'UNAUTHORIZED');
    }
    req.user = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
    };
    next();
  } catch (err) {
    if (err instanceof ApiError) {
      next(err);
      return;
    }
    next(new ApiError(401, 'Invalid or expired access token', 'UNAUTHORIZED'));
  }
}

export function requireProjectAccess(allowedRoles: ProjectRole[] = ['owner', 'administrator', 'viewer', 'contractor']) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new ApiError(401, 'Authentication required', 'UNAUTHORIZED');
      }
      const rawProjectId = req.params.projectId || (req.body?.projectId as string | undefined);
      const projectId = Array.isArray(rawProjectId) ? rawProjectId[0] : rawProjectId;
      if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
        throw new ApiError(400, 'Valid projectId is required', 'INVALID_PROJECT_ID');
      }

      const project = await Project.findOne({ _id: projectId, isArchived: false });
      if (!project) {
        throw new ApiError(404, 'Project not found', 'PROJECT_NOT_FOUND');
      }

      let role: ProjectRole | null = null;
      if (project.ownerId.toString() === req.user.id) {
        role = 'owner';
      } else {
        const member = project.members.find((m) => m.userId.toString() === req.user!.id);
        if (member) {
          role = member.role;
        }
      }

      if (!role || !allowedRoles.includes(role)) {
        throw new ApiError(403, 'You do not have permission to access this project', 'FORBIDDEN');
      }

      req.project = project;
      req.projectRole = role;
      next();
    } catch (err) {
      next(err);
    }
  };
}
