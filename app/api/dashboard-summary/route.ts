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

const WARNING_AT_DAY = 37;
const FINAL_WARNING_AT_DAY = 42;

// The daily cron only advances the status after a reminder email is sent, so a
// status that lags behind the day count (with a day of grace for the cron) means
// the reminder emails are failing.
function remindersFailing(status: string, lastCheckInAt: Date | null): boolean {
  if (!lastCheckInAt || status === 'TRIGGERED') return false;
  const days = (Date.now() - lastCheckInAt.getTime()) / (1000 * 60 * 60 * 24);
  if (days >= FINAL_WARNING_AT_DAY + 1) return status !== 'REMINDER_3';
  if (days >= WARNING_AT_DAY + 1) return status !== 'REMINDER_2' && status !== 'REMINDER_3';
  if (days >= REMINDER_AT_DAY + 1) return status === 'ACTIVE';
  return false;
}

// When the daily cron (00:00 UTC) last finished. Null if it never recorded a
// run or the table is missing; the dashboard then just hides the line.
async function lastCronRun() {
  try {
    const run = await prisma.cronRun.findUnique({ where: { id: 'evaluate' } });
    return run ? { at: run.lastRunAt.toISOString(), ok: run.ok, failed: run.failed } : null;
  } catch {
    return null;
  }
}

async function summary(user: { switchStatus: string; lastCheckInAt: Date | null }) {
  return {
    lastCronRun: await lastCronRun(),
    status: user.switchStatus, // ACTIVE | REMINDER_1 | REMINDER_2 | REMINDER_3 | TRIGGERED
    lastCheckInAt: user.lastCheckInAt ? user.lastCheckInAt.toISOString() : null,
    reminderAtDay: REMINDER_AT_DAY,
    triggerAtDay: TRIGGER_AT_DAY,
    remindersFailing: remindersFailing(user.switchStatus, user.lastCheckInAt),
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
  return NextResponse.json(await summary(user), { headers: noStore });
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
    return NextResponse.json(await summary(user), { headers: noStore });
  } catch (error) {
    console.error('Dashboard check-in error:', error);
    return NextResponse.json({ error: 'Check-in failed' }, { status: 500, headers: noStore });
  }
}
