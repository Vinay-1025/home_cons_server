import { env } from '../config/env';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { ConstructionSection } from '../models/ConstructionSection';
import { DailyWorkLog } from '../models/DailyWorkLog';
import { Milestone } from '../models/Milestone';
import { Project } from '../models/Project';
import { Supplier } from '../models/Supplier';
import { Worker } from '../models/Worker';
import { authService } from '../services/auth.service';
import { financialService } from '../services/financial.service';

/**
 * Development-only seed script to populate realistic sample construction data.
 * Never runs in production.
 */
async function seedDevelopmentData() {
  if (env.NODE_ENV === 'production') {
    throw new Error('Seed script is disabled in production');
  }

  await connectDatabase();
  const email = 'homeowner@buildledger.dev';
  let userId: string;

  try {
    const reg = await authService.register({
      name: 'Aarav Sharma',
      email,
      password: 'Password123!',
      phone: '+91 98765 43210',
    });
    userId = reg.user.id;
  } catch {
    const login = await authService.login({ email, password: 'Password123!' });
    userId = login.user.id;
  }

  const project = await Project.create({
    name: 'Shanti Residence - G+2 Build',
    description: 'Independent residential house construction with basement parking and terrace.',
    location: 'Bengaluru, Karnataka',
    areaSqFt: 2800,
    currency: 'INR',
    status: 'active',
    startDate: new Date('2026-10-01'),
    expectedCompletionDate: new Date('2027-08-31'),
    totalBudget: 7500000,
    ownerId: userId,
    members: [{ userId, role: 'owner' }],
  });

  const projectId = project._id.toString();

  const basement = await ConstructionSection.create({
    projectId,
    name: 'Basement',
    description: 'Excavation, PCC bed, footing, retaining wall, and waterproofing',
    icon: 'layers',
    color: '#EE8E46',
    order: 0,
    startDate: new Date('2026-10-05'),
    expectedCompletionDate: new Date('2026-12-20'),
    estimatedBudget: 1200000,
    status: 'in_progress',
    progress: 65,
    createdBy: userId,
  });

  const groundFloor = await ConstructionSection.create({
    projectId,
    name: 'Ground Floor',
    description: 'Columns, plinth beam, slab shuttering, and brickwork',
    icon: 'home',
    color: '#4E8BC3',
    order: 1,
    startDate: new Date('2026-12-22'),
    expectedCompletionDate: new Date('2027-03-15'),
    estimatedBudget: 2100000,
    status: 'not_started',
    progress: 0,
    createdBy: userId,
  });

  const supplier = await Supplier.create({
    projectId,
    name: 'Sri Lakshmi Cement & Steel Traders',
    contactPerson: 'Ramesh Rao',
    phone: '+91 98450 11223',
    categories: ['cement', 'steel'],
    createdBy: userId,
  });

  const mason = await Worker.create({
    projectId,
    name: 'Mahesh Kumar',
    phone: '+91 99001 22334',
    workCategory: 'Head Mason',
    dailyWage: 1100,
    createdBy: userId,
  });

  await DailyWorkLog.create({
    projectId,
    sectionId: basement._id,
    workDate: new Date().toISOString().slice(0, 10),
    title: 'Retaining wall reinforcement & curing',
    category: 'RCC Work',
    description: 'Completed 12mm rebar tying on east wall and cured north footing.',
    workersInvolved: [mason._id],
    progressPercentage: 65,
    status: 'logged',
    createdBy: userId,
  });

  await financialService.createPurchase(userId, {
    projectId,
    sectionId: basement._id.toString(),
    supplierId: supplier._id.toString(),
    supplierName: supplier.name,
    invoiceNumber: 'INV-2026-084',
    purchaseDate: new Date().toISOString().slice(0, 10),
    items: [
      { materialName: 'OPC 53 Cement Bags', quantity: 100, unit: 'bags', unitPrice: 400 },
    ],
    initialAmountPaid: 25000,
    paymentMethod: 'bank_transfer',
    notes: 'Delivered to basement site',
  });

  await Milestone.create({
    projectId,
    sectionId: basement._id,
    title: 'Basement Waterproofing Inspection',
    targetDate: '2026-12-18',
    status: 'upcoming',
    createdBy: userId,
  });

  await Milestone.create({
    projectId,
    sectionId: groundFloor._id,
    title: 'Ground Floor Plinth Beam Pour',
    targetDate: '2027-01-10',
    status: 'upcoming',
    createdBy: userId,
  });

  console.log('Development seed completed for:', email, 'Password: Password123!');
  await disconnectDatabase();
}

seedDevelopmentData().catch((err) => {
  console.error(err);
  process.exit(1);
});
