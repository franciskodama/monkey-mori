import { NextResponse } from 'next/server';
import { resend, EMAIL_FROM, getBaseUrl } from '@/lib/email';
import { prisma } from '@/lib/db';
import { generateCheckInToken } from '@/lib/token';
import { auth } from '@/auth';
import CheckInEmail from '@/components/emails/check-in';

export async function GET() {
  // Only a signed-in user can send a test, and only to themselves: this route
  // mints a real check-in link, so it must never go to an arbitrary address.
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  const recipientEmail = user?.email;
  if (!user || !recipientEmail) {
    return NextResponse.json({ error: 'No email on your account' }, { status: 400 });
  }

  const token = generateCheckInToken(user.id);
  const baseUrl = getBaseUrl();
  const checkInUrl = `${baseUrl}/api/check-in?u=${user.id}&t=${token}`;

  try {
    const { data, error } = await resend.emails.send({
      from: EMAIL_FROM,
      to: [recipientEmail],
      subject: 'Action Required: Monkey Mori Monthly Check-In',
      react: CheckInEmail({
        userName: user.name?.split(' ')[0] || 'there',
        checkInUrl,
        baseUrl,
      }),
    });

    if (error) {
      return NextResponse.json({ error }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      recipient: recipientEmail,
      data,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    );
  }
}

