import { computePaymentStatus, computePendingAmount, roundMoney } from '../utils/money';
import { sanitizeFileName, validateUploadFile } from '../services/storage.service';
import { isOriginAllowed } from '../app';

describe('Financial & Storage Unit Tests', () => {
  it('calculates currency precision and payment statuses accurately', () => {
    expect(roundMoney(10.125)).toBe(10.13);
    expect(computePaymentStatus(40000, 0)).toBe('unpaid');
    expect(computePaymentStatus(40000, 25000)).toBe('partially_paid');
    expect(computePaymentStatus(40000, 40000)).toBe('paid');
    expect(computePendingAmount(40000, 25000)).toBe(15000);
    expect(computePendingAmount(40000, 45000)).toBe(0);
  });

  it('validates allowed file types and sanitizes upload filenames', () => {
    expect(() => validateUploadFile('image/jpeg', 1024)).not.toThrow();
    expect(() => validateUploadFile('application/pdf', 2048)).not.toThrow();
    expect(() => validateUploadFile('application/x-msdownload', 1024)).toThrow();
    expect(() => validateUploadFile('image/png', 0)).toThrow();
    expect(sanitizeFileName('../../evil script?.png')).toBe('evil_script_.png');
  });

  it('allows native mobile requests without Origin and matches configured wildcard origins', () => {
    expect(isOriginAllowed(undefined, ['http://localhost:8081'])).toBe(true);
    expect(isOriginAllowed('http://192.168.1.42:8081', ['http://192.168.*'])).toBe(true);
    expect(isOriginAllowed('https://anything.example.com', ['*'])).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', ['http://localhost:8081'])).toBe(false);
  });
});
