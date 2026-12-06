import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';
import { env } from '../config/env';
import { logger } from '../config/logger';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

export interface UploadObjectParams {
  projectId: string;
  folder: 'photos' | 'thumbnails' | 'receipts' | 'documents';
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}

export interface StoredObjectResult {
  storageKey: string;
  thumbnailKey?: string;
  bucket: string;
  provider: 'cloudinary' | 'local-dev';
  sizeBytes: number;
  resourceType: 'image' | 'raw';
}

export function validateUploadFile(mimeType: string, sizeBytes: number): void {
  if (!ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())) {
    throw new Error(`Unsupported file type: ${mimeType}`);
  }
  if (sizeBytes <= 0 || sizeBytes > MAX_UPLOAD_BYTES) {
    throw new Error(`File size must be between 1 byte and ${MAX_UPLOAD_BYTES} bytes`);
  }
}

export function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 100) || 'file';
}

export function buildStorageKey(
  projectId: string,
  folder: 'photos' | 'thumbnails' | 'receipts' | 'documents',
  originalName: string
): string {
  const id = crypto.randomUUID();
  const rootFolder = env.CLOUDINARY_FOLDER || 'house-construction';
  const safe = sanitizeFileName(originalName).replace(/\.[^.]+$/, '');
  return `${rootFolder}/projects/${projectId}/${folder}/${id}-${safe}`;
}

export class CloudinaryStorageService {
  private configured = false;
  private localBaseDir = path.resolve(process.cwd(), '.local_storage');

  private getCredentials() {
    return {
      cloudName: env.CLOUDINARY_CLOUD_NAME,
      apiKey: env.CLOUDINARY_API_KEY,
      apiSecret: env.CLOUDINARY_API_SECRET,
    };
  }

  isCloudinaryConfigured(): boolean {
    const { cloudName, apiKey, apiSecret } = this.getCredentials();
    return (
      env.STORAGE_PROVIDER === 'cloudinary' &&
      Boolean(cloudName && apiKey && apiSecret && !cloudName.startsWith('your-'))
    );
  }

  private ensureConfigured(): { cloudName: string; apiKey: string; apiSecret: string } {
    const creds = this.getCredentials();
    if (!this.configured) {
      cloudinary.config({
        cloud_name: creds.cloudName,
        api_key: creds.apiKey,
        api_secret: creds.apiSecret,
        secure: true,
      });
      this.configured = true;
    }
    return creds;
  }

  private resolveResourceType(mimeType: string): 'image' | 'raw' {
    return mimeType.toLowerCase().startsWith('image/') ? 'image' : 'raw';
  }

  async uploadBuffer(params: UploadObjectParams): Promise<StoredObjectResult> {
    validateUploadFile(params.mimeType, params.buffer.length);
    const storageKey = buildStorageKey(params.projectId, params.folder, params.originalName);
    const resourceType = this.resolveResourceType(params.mimeType);

    if (this.isCloudinaryConfigured()) {
      this.ensureConfigured();
      const uploaded = await new Promise<UploadApiResponse>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            public_id: storageKey,
            resource_type: resourceType,
            type: 'authenticated', // Restricted delivery; requires signed URL with limited expiry
            overwrite: false,
            context: { projectId: params.projectId, folder: params.folder },
          },
          (error, result) => {
            if (error || !result) {
              reject(error || new Error('Cloudinary upload failed'));
              return;
            }
            resolve(result);
          }
        );
        stream.end(params.buffer);
      });

      return {
        storageKey: uploaded.public_id,
        thumbnailKey: resourceType === 'image' ? uploaded.public_id : undefined,
        bucket: env.CLOUDINARY_FOLDER || 'house-construction',
        provider: 'cloudinary',
        sizeBytes: uploaded.bytes ?? params.buffer.length,
        resourceType,
      };
    }

    if (env.NODE_ENV === 'production') {
      throw new Error('Cloudinary storage credentials must be configured in production');
    }

    const ext = path.extname(params.originalName) || '';
    const localKey = `${storageKey}${ext}`;
    const fullPath = path.join(this.localBaseDir, localKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, params.buffer);
    logger.debug({ storageKey: localKey }, 'Stored object in private local-dev fallback storage');
    return {
      storageKey: localKey,
      thumbnailKey: resourceType === 'image' ? localKey : undefined,
      bucket: 'local-dev',
      provider: 'local-dev',
      sizeBytes: params.buffer.length,
      resourceType,
    };
  }

  async getSignedDownloadUrl(
    storageKey: string,
    expiresInSeconds: number = env.STORAGE_SIGNED_URL_EXPIRY_SECONDS,
    options?: { mimeType?: string; thumbnail?: boolean }
  ): Promise<{ url: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
    const expUnix = Math.floor(expiresAt.getTime() / 1000);

    if (this.isCloudinaryConfigured() && !storageKey.includes('.')) {
      this.ensureConfigured();
      const resourceType = options?.mimeType ? this.resolveResourceType(options.mimeType) : 'image';
      const url = cloudinary.url(storageKey, {
        resource_type: resourceType,
        type: 'authenticated',
        sign_url: true,
        expires_at: expUnix,
        secure: true,
        ...(options?.thumbnail && resourceType === 'image'
          ? { transformation: [{ width: 400, height: 400, crop: 'fill', quality: 'auto', fetch_format: 'auto' }] }
          : {}),
      });
      return { url, expiresAt };
    }

    const token = this.createLocalSignedToken(storageKey, expiresAt.getTime());
    const url = `${env.APP_BASE_URL}${env.API_PREFIX}/storage/signed?token=${encodeURIComponent(token)}`;
    return { url, expiresAt };
  }

  /**
   * Generates signed upload credentials for direct mobile-to-Cloudinary authenticated upload.
   */
  async getSignedUploadParams(
    projectId: string,
    folder: 'photos' | 'thumbnails' | 'receipts' | 'documents',
    originalName: string,
    mimeType: string,
    sizeBytes: number
  ): Promise<{
    storageKey: string;
    uploadUrl: string;
    expiresAt: Date;
    cloudinaryParams?: {
      cloudName: string;
      apiKey: string;
      timestamp: number;
      signature: string;
      publicId: string;
      type: 'authenticated';
      resourceType: 'image' | 'raw';
    };
  }> {
    validateUploadFile(mimeType, sizeBytes);
    const storageKey = buildStorageKey(projectId, folder, originalName);
    const resourceType = this.resolveResourceType(mimeType);
    const expiresAt = new Date(Date.now() + 300 * 1000);

    if (this.isCloudinaryConfigured()) {
      const creds = this.ensureConfigured();
      const timestamp = Math.floor(Date.now() / 1000);
      const paramsToSign = {
        public_id: storageKey,
        timestamp,
        type: 'authenticated',
      };
      const signature = cloudinary.utils.api_sign_request(paramsToSign, creds.apiSecret);
      return {
        storageKey,
        uploadUrl: `https://api.cloudinary.com/v1_1/${creds.cloudName}/${resourceType}/upload`,
        expiresAt,
        cloudinaryParams: {
          cloudName: creds.cloudName,
          apiKey: creds.apiKey,
          timestamp,
          signature,
          publicId: storageKey,
          type: 'authenticated',
          resourceType,
        },
      };
    }

    const ext = path.extname(originalName) || '';
    const localKey = `${storageKey}${ext}`;
    const token = this.createLocalSignedToken(localKey, expiresAt.getTime());
    const uploadUrl = `${env.APP_BASE_URL}${env.API_PREFIX}/storage/signed-upload?token=${encodeURIComponent(token)}`;
    return { storageKey: localKey, uploadUrl, expiresAt };
  }

  async deleteObject(storageKey: string, mimeType?: string): Promise<void> {
    if (this.isCloudinaryConfigured()) {
      this.ensureConfigured();
      const resourceType = mimeType ? this.resolveResourceType(mimeType) : 'image';
      await cloudinary.uploader.destroy(storageKey, {
        resource_type: resourceType,
        type: 'authenticated',
      });
      return;
    }

    const fullPath = path.resolve(this.localBaseDir, storageKey);
    if (!fullPath.startsWith(this.localBaseDir)) {
      throw new Error('Invalid storage key');
    }
    await fs.rm(fullPath, { force: true });
  }

  createLocalSignedToken(storageKey: string, expMs: number): string {
    const payload = Buffer.from(JSON.stringify({ key: storageKey, exp: expMs })).toString('base64url');
    const sig = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  verifyLocalSignedToken(token: string): { key: string; exp: number } {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) {
      throw new Error('Malformed signed URL token');
    }
    const expected = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(payload).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      throw new Error('Invalid signed URL signature');
    }
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      key: string;
      exp: number;
    };
    if (Date.now() > parsed.exp) {
      throw new Error('Signed URL has expired');
    }
    return parsed;
  }

  async readLocalObject(storageKey: string): Promise<Buffer> {
    const fullPath = path.resolve(this.localBaseDir, storageKey);
    if (!fullPath.startsWith(this.localBaseDir)) {
      throw new Error('Invalid storage path');
    }
    return fs.readFile(fullPath);
  }

  async writeLocalObject(storageKey: string, buffer: Buffer): Promise<void> {
    const fullPath = path.resolve(this.localBaseDir, storageKey);
    if (!fullPath.startsWith(this.localBaseDir)) {
      throw new Error('Invalid storage path');
    }
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer);
  }
}

export const storageService = new CloudinaryStorageService();
