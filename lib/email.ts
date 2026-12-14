import { Resend } from 'resend';

export const resend = new Resend(process.env.RESEND_API_KEY!);

export const EMAIL_FROM =
  process.env.EMAIL_FROM || 'Monkey Mori <onboarding@resend.dev>';

export function getBaseUrl(): string {
  if (process.env.NODE_ENV !== 'production') {
    return 'http://localhost:3000';
  }
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    // Stable production domain. VERCEL_URL is the per-deployment URL, which sits
    // behind Vercel Deployment Protection, so images and links in emails break.
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : 'http://localhost:3000')
  );
}
