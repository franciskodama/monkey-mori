import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

// Switch status and check-in for Francis's personal dashboard (franciskodama.com.br).
// Protected by a shared key; acts on one user only.
//   DASHBOARD_API_KEY   shared secret, sent as "Authorization: Bearer <key>"
//   DASHBOARD_EMAIL     whose switch to read and check in
// GET  -> current status (read-only)
// POST -> check in: same effect as the emailed check-in link (resets the timer
//         and any escalation to ACTIVE).
// Day thresholds mirror app/api/cron/evaluate.

export const dynamic = 'force-dynamic';

const REMINDER_AT_DAY = 30;
const TRIGGER_AT_DAY = 44;

function authorized(request: Request): boolean {
  const key = process.env.DASHBOARD_API_KEY;
  const header = request.headers.get('Authorization') ?? '';
  if (!key || !header.startsWith('Bearer ')) return false;
  const given = Buffer.from(header.slice(7));
  const expected = Buffer.from(key);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const noStore = { 'Cache-Control': 'no-store' };

function summary(user: { switchStatus: string; lastCheckInAt: Date | null }) {
  return {
    status: user.switchStatus, // ACTIVE | REMINDER_1 | REMINDER_2 | TRIGGERED
    lastCheckInAt: user.lastCheckInAt ? user.lastCheckInAt.toISOString() : null,
    reminderAtDay: REMINDER_AT_DAY,
    triggerAtDay: TRIGGER_AT_DAY,
  };
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore });
  }
  const email = process.env.DASHBOARD_EMAIL;
  const user = email
    ? await prisma.user.findUnique({ where: { email }, select: { switchStatus: true, lastCheckInAt: true } })
    : null;
  if (!user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404, headers: noStore });
  }
  return NextResponse.json(summary(user), { headers: noStore });
}

export async function POST(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore });
  }
  const email = process.env.DASHBOARD_EMAIL;
  if (!email) {
    return NextResponse.json({ error: 'Not configured' }, { status: 500, headers: noStore });
  }
  try {
    const user = await prisma.user.update({
      where: { email },
      data: { lastCheckInAt: new Date(), switchStatus: 'ACTIVE' },
      select: { switchStatus: true, lastCheckInAt: true },
    });
    return NextResponse.json(summary(user), { headers: noStore });
  } catch (error) {
    console.error('Dashboard check-in error:', error);
    return NextResponse.json({ error: 'Check-in failed' }, { status: 500, headers: noStore });
  }
}
