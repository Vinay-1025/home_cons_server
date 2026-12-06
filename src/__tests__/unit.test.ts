import { computePaymentStatus, computePendingAmount, roundMoney } from '../utils/money';
import { sanitizeFileName, validateUploadFile } from '../services/storage.service';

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
});
