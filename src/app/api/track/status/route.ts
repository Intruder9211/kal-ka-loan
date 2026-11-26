import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, getClientIpFromHeaders } from '@/lib/security';

export const dynamic = "force-dynamic";
export const revalidate = 0;

function maskName(name: string | null | undefined): string {
  if (!name) return 'Applicant';
  const parts = name.trim().split(/\s+/);
  return parts
    .map((part) => (part.length <= 2 ? part[0] + '*' : part.slice(0, 2) + '*'.repeat(Math.min(4, part.length - 2))))
    .join(' ');
}

export async function GET(req: Request) {
  try {
    const ip = getClientIpFromHeaders(req.headers);
    const rl = await checkRateLimit(`track:${ip}`, 15, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many tracking requests. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const { searchParams } = new URL(req.url);
    const query = searchParams.get('q')?.trim();

    if (!query || query.length < 6 || query.length > 100) {
      return NextResponse.json(
        { error: 'Please enter a valid reference number, 10-digit mobile number, or email.' },
        { status: 400 }
      );
    }

    const digitsOnly = query.replace(/[^0-9]/g, '');
    const isExactPhone = digitsOnly.length === 10;
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(query);

    // 1. Search in formal Applications (exact ID, exact email, or exact 10-digit phone)
    const application = await prisma.application.findFirst({
      where: {
        OR: [
          { id: { equals: query } },
          ...(isExactPhone ? [{ customer: { phone: { endsWith: digitsOnly } } }] : []),
          ...(isEmail ? [{ customer: { user: { email: { equals: query.toLowerCase() } } } }] : []),
        ]
      },
      include: {
        loanProduct: true,
        customer: { include: { user: { select: { name: true } } } }
      }
    });

    if (application) {
      return NextResponse.json({
        found: true,
        type: 'APPLICATION',
        referenceNumber: application.id,
        name: maskName(application.customer?.user?.name),
        status: application.status,
        productName: application.loanProduct?.name || 'Home Loan',
        amount: application.requestedAmount,
        city: application.propertyCity || 'N/A',
        submittedAt: application.createdAt,
      });
    }

    // 2. Search in Leads (exact reference tag, exact 10-digit phone, exact email, or exact ID)
    const lead = await prisma.lead.findFirst({
      where: {
        OR: [
          { employment: { contains: `[REF: ${query}]` } },
          ...(isExactPhone ? [{ mobile: { endsWith: digitsOnly } }] : []),
          ...(isEmail ? [{ email: { equals: query.toLowerCase() } }] : []),
          { id: { equals: query } }
        ]
      },
      orderBy: { createdAt: 'desc' }
    });

    if (lead) {
      const refMatch = (lead.employment || '').match(/\[REF:\s*([^\]]+)\]/i);
      const refNumber = refMatch ? refMatch[1] : `MVHL-${lead.id.slice(0, 8)}`;
      const isDoorstep = (lead.employment || '').toLowerCase().includes('doorstep');

      return NextResponse.json({
        found: true,
        type: isDoorstep ? 'DOORSTEP_VISIT' : 'LEAD_ENQUIRY',
        referenceNumber: refNumber,
        name: maskName(lead.name),
        status: lead.status,
        productName: isDoorstep ? 'Doorstep Loan Consultation' : 'Home Loan Enquiry',
        amount: lead.loanAmount || null,
        city: lead.city || 'N/A',
        submittedAt: lead.createdAt,
      });
    }

    return NextResponse.json({ found: false, message: 'No application found with these details.' }, { status: 404 });
  } catch (error) {
    console.error('Error tracking application:', error);
    return NextResponse.json({ error: 'Server error while checking status.' }, { status: 500 });
  }
}
