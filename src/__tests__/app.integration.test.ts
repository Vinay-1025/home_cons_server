import request from 'supertest';
import { createApp } from '../app';
import { AuditLog } from '../models/AuditLog';
import { FinancialTransaction } from '../models/FinancialTransaction';
import { storageService } from '../services/storage.service';

const app = createApp();

describe('House Construction Management API - End-to-End Integration', () => {
  async function registerAndCreateProject(email: string, name = 'Homeowner') {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ name, email, password: 'Password123!' })
      .expect(201);

    const token = reg.body.data.accessToken as string;
    const refreshToken = reg.body.data.refreshToken as string;

    const projRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Dream House Project',
        location: 'Bengaluru',
        areaSqFt: 2000,
        currency: 'INR',
        totalBudget: 5000000,
      })
      .expect(201);

    return { token, refreshToken, projectId: projRes.body.data._id as string };
  }

  it('supports auth lifecycle: register, login, refresh rotation, forgot/reset password, and logout', async () => {
    const { token, refreshToken } = await registerAndCreateProject('auth-test@example.com');

    // Refresh token rotation
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken })
      .expect(200);
    expect(refreshRes.body.data.accessToken).toBeTruthy();
    expect(refreshRes.body.data.refreshToken).not.toBe(refreshToken);

    // Reusing old refresh token must fail and revoke sessions
    await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken })
      .expect(401);

    // Forgot + Reset password
    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'auth-test@example.com' })
      .expect(200);
    const resetCode = forgotRes.body.data.resetTokenPreview as string;
    expect(resetCode).toBeTruthy();

    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: resetCode, newPassword: 'NewPassword456!' })
      .expect(200);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'auth-test@example.com', password: 'NewPassword456!' })
      .expect(200);

    await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .send({ refreshToken: loginRes.body.data.refreshToken })
      .expect(200);

    // Profile still reachable with valid access token? Check invalidation on refresh
    await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: loginRes.body.data.refreshToken })
      .expect(401);

    expect(token).toBeTruthy();
  });

  it('enforces strict cross-user project isolation (Scenario 16)', async () => {
    const owner = await registerAndCreateProject('owner1@example.com', 'Owner One');
    const intruder = await registerAndCreateProject('intruder@example.com', 'Intruder');

    // Intruder cannot read Owner's project, sections, or finances
    await request(app)
      .get(`/api/v1/projects/${owner.projectId}`)
      .set('Authorization', `Bearer ${intruder.token}`)
      .expect(403);

    await request(app)
      .get(`/api/v1/projects/${owner.projectId}/finance/overview`)
      .set('Authorization', `Bearer ${intruder.token}`)
      .expect(403);

    await request(app)
      .post(`/api/v1/projects/${owner.projectId}/sections`)
      .set('Authorization', `Bearer ${intruder.token}`)
      .send({ name: 'Unauthorized' })
      .expect(403);
  });

  it('executes full construction & financial integrity workflow (Scenarios 1-13, 15)', async () => {
    const { token, projectId } = await registerAndCreateProject('builder@example.com');

    // 1. Create custom section named Basement + nested sub-section
    const secRes = await request(app)
      .post(`/api/v1/projects/${projectId}/sections`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Basement',
        description: 'Excavation, foundation, waterproofing',
        color: '#EE8E46',
        estimatedBudget: 500000,
        startDate: '2026-12-01',
      })
      .expect(201);
    const basementId = secRes.body.data._id as string;

    await request(app)
      .post(`/api/v1/projects/${projectId}/sections`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Excavation',
        parentSectionId: basementId,
        estimatedBudget: 100000,
      })
      .expect(201);

    // 2. Add multiple daily work records on the same date & section
    await request(app)
      .post(`/api/v1/projects/${projectId}/work-logs`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sectionId: basementId,
        workDate: '2026-12-06',
        title: 'Excavation completed',
        category: 'Earthwork',
        progressPercentage: 40,
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/projects/${projectId}/work-logs`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sectionId: basementId,
        workDate: '2026-12-06',
        title: 'Foundation marking completed',
        category: 'Layout',
        progressPercentage: 55,
      })
      .expect(201);

    // 3. Record a work stoppage + unavoidable expense on stopped day
    const stopRes = await request(app)
      .post(`/api/v1/projects/${projectId}/stoppages`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sectionId: basementId,
        date: '2026-12-07',
        reason: 'rain',
        description: 'Heavy evening rainfall halted excavation',
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/projects/${projectId}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sectionId: basementId,
        workStoppageId: stopRes.body.data._id,
        date: '2026-12-07',
        category: 'equipment_rental',
        title: 'Dewatering pump standby charge',
        amount: 2000,
        initialAmountPaid: 2000,
      })
      .expect(201);

    // 4 & 11-13. Material purchase: Cement 40,000, paid 25,000, outstanding 15,000
    const supRes = await request(app)
      .post(`/api/v1/projects/${projectId}/suppliers`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Lakshmi Cement Traders', phone: '9876543210' })
      .expect(201);
    const supplierId = supRes.body.data._id as string;

    const purRes = await request(app)
      .post(`/api/v1/projects/${projectId}/purchases`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sectionId: basementId,
        supplierId,
        purchaseDate: '2026-12-06',
        invoiceNumber: 'INV-100',
        items: [{ materialName: 'OPC 53 Cement', quantity: 100, unit: 'bags', unitPrice: 400 }],
        initialAmountPaid: 25000,
        paymentMethod: 'bank_transfer',
      })
      .expect(201);
    const purchaseId = purRes.body.data._id as string;
    expect(purRes.body.data.totalAmount).toBe(40000);
    expect(purRes.body.data.amountPaid).toBe(25000);
    expect(purRes.body.data.pendingAmount).toBe(15000);

    // Partial payment of 10,000 against existing purchase
    await request(app)
      .post(`/api/v1/projects/${projectId}/payments`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        purchaseId,
        paymentDate: '2026-12-08',
        amount: 10000,
        paymentMethod: 'upi',
        paidToType: 'supplier',
      })
      .expect(201);

    // Attempting overpayment (> 5,000 pending) must be rejected
    await request(app)
      .post(`/api/v1/projects/${projectId}/payments`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        purchaseId,
        paymentDate: '2026-12-09',
        amount: 6000,
        paymentMethod: 'upi',
        paidToType: 'supplier',
      })
      .expect(400);

    // Verify NO duplicate expense was created when recording partial payment
    const expenseTxs = await FinancialTransaction.find({
      projectId,
      purchaseId,
      transactionType: 'expense',
    });
    expect(expenseTxs).toHaveLength(1);
    expect(expenseTxs[0].amount).toBe(40000);

    // 5. Record worker & attendance with wage override + audit trail
    const workerRes = await request(app)
      .post(`/api/v1/projects/${projectId}/workers`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Raju Mason', workCategory: 'Mason', dailyWage: 1000 })
      .expect(201);
    const workerId = workerRes.body.data._id as string;

    const attRes = await request(app)
      .post(`/api/v1/projects/${projectId}/attendance`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sectionId: basementId,
        workerId,
        date: '2026-12-06',
        attendanceType: 'half_day',
      })
      .expect(201);
    expect(attRes.body.data.calculatedWage).toBe(500);
    expect(attRes.body.data.finalWage).toBe(500);

    const overrideRes = await request(app)
      .patch(`/api/v1/projects/${projectId}/attendance/${attRes.body.data._id}/override-wage`)
      .set('Authorization', `Bearer ${token}`)
      .send({ overrideWage: 750, reason: 'Extra concreting shift' })
      .expect(200);
    expect(overrideRes.body.data.finalWage).toBe(750);
    expect(overrideRes.body.data.wageAuditTrail).toHaveLength(1);

    // Verify financial overview accuracy across Material (40,000) + Pump (2,000) + Labour (750)
    const finRes = await request(app)
      .get(`/api/v1/projects/${projectId}/finance/overview`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const fin = finRes.body.data;
    expect(fin.totalMaterialCost).toBe(40000);
    expect(fin.totalLabourCost).toBe(750);
    expect(fin.otherExpenses).toBe(2000);
    expect(fin.totalExpensesIncurred).toBe(42750);
    expect(fin.totalMoneyPaid).toBe(37000); // 25,000 + 10,000 + 2,000
    expect(fin.pendingSupplierPayments).toBe(5000);
    expect(fin.pendingLabourWages).toBe(750);
    expect(fin.pendingPayments).toBe(5750);

    // 6. Upload construction photo & verify signed private URL (not public)
    const uploadRes = await request(app)
      .post(`/api/v1/projects/${projectId}/attachments/upload`)
      .set('Authorization', `Bearer ${token}`)
      .field('folder', 'photos')
      .field('entityType', 'section')
      .field('sectionId', basementId)
      .field('photoStage', 'during')
      .field('caption', 'Basement footing shuttering')
      .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), {
        filename: 'basement.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);

    const signedUrl = uploadRes.body.data.signedUrl as string;
    expect(signedUrl).toContain('/storage/signed?token=');
    // Clean up local test file
    await storageService.deleteObject(uploadRes.body.data.attachment.storageKey);

    // 7 & 8. Complete Basement section and generate final summary
    const compRes = await request(app)
      .post(`/api/v1/projects/${projectId}/sections/${basementId}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        finalDescription: 'Basement structure and waterproofing finished',
        finalObservations: 'No seepage observed',
      })
      .expect(200);

    expect(compRes.body.data.section.status).toBe('completed');
    expect(compRes.body.data.summary.totalSectionCost).toBe(42750);
    expect(compRes.body.data.summary.totalWorkingDays).toBe(1);
    expect(compRes.body.data.summary.totalStoppedDays).toBe(1);

    // 9 & 10. Reopen section and verify historical records & audit logs remain intact
    const reopenRes = await request(app)
      .post(`/api/v1/projects/${projectId}/sections/${basementId}/reopen`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Extra drainage sump modification' })
      .expect(200);
    expect(reopenRes.body.data.status).toBe('in_progress');
    expect(reopenRes.body.data.reopenCount).toBe(1);

    const tabsRes = await request(app)
      .get(`/api/v1/projects/${projectId}/sections/${basementId}/tabs`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(tabsRes.body.data.workLogs).toHaveLength(2);
    expect(tabsRes.body.data.stoppages).toHaveLength(1);
    expect(tabsRes.body.data.purchases).toHaveLength(1);
    expect(tabsRes.body.data.summaries).toHaveLength(1);
    expect(tabsRes.body.data.summaries[0].reopenReason).toBe('Extra drainage sump modification');

    const audits = await AuditLog.find({ projectId, entityId: basementId });
    expect(audits.length).toBeGreaterThanOrEqual(3);

    // 15. Offline sync batch idempotency (sending same clientGeneratedId twice creates only 1 record)
    const syncPayload = {
      operations: [
        {
          opId: 'offline-log-001',
          entityType: 'daily_work',
          payload: {
            sectionId: basementId,
            workDate: '2026-12-08',
            title: 'Offline sump excavation',
            clientGeneratedId: 'offline-log-001',
          },
        },
      ],
    };

    const sync1 = await request(app)
      .post(`/api/v1/projects/${projectId}/sync/batch`)
      .set('Authorization', `Bearer ${token}`)
      .send(syncPayload)
      .expect(200);
    const sync2 = await request(app)
      .post(`/api/v1/projects/${projectId}/sync/batch`)
      .set('Authorization', `Bearer ${token}`)
      .send(syncPayload)
      .expect(200);
    expect(sync1.body.data.results[0].serverId).toBe(sync2.body.data.results[0].serverId);

    // Verify Reports & Exports (JSON, CSV, XLSX, PDF)
    await request(app)
      .get(`/api/v1/projects/${projectId}/reports/overall?format=json`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(app)
      .get(`/api/v1/projects/${projectId}/reports/expense?format=csv`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(app)
      .get(`/api/v1/projects/${projectId}/reports/cash_flow?format=xlsx`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(app)
      .get(`/api/v1/projects/${projectId}/reports/section?format=pdf`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
});
