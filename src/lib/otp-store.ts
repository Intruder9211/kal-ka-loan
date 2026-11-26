// In-memory fallback for OTPs during local development
const otpStore = new Map<string, { otp: string; expiresAt: number; attempts: number }>();

export async function setOtp(phone: string, otp: string) {
  try {
    if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
      const { kv } = await import('@vercel/kv');
      await kv.set(`otp:${phone}`, JSON.stringify({ otp, attempts: 0 }), { ex: 300 });
      return;
    }
  } catch (e) {
    console.warn("KV set failed, falling back to in-memory store", e);
  }

  otpStore.set(phone, {
    otp,
    expiresAt: Date.now() + 300 * 1000, // 5 minutes
    attempts: 0,
  });
}

export async function getOtpRecord(
  phone: string
): Promise<{ otp: string; attempts: number } | null> {
  try {
    if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
      const { kv } = await import('@vercel/kv');
      const val = await kv.get(`otp:${phone}`);
      if (!val) return null;
      if (typeof val === "string") {
        try {
          const parsed = JSON.parse(val);
          return { otp: String(parsed.otp), attempts: Number(parsed.attempts || 0) };
        } catch {
          return { otp: val, attempts: 0 };
        }
      }
      if (typeof val === "object" && val !== null && "otp" in val) {
        const obj = val as { otp: string; attempts?: number };
        return { otp: String(obj.otp), attempts: Number(obj.attempts || 0) };
      }
      return null;
    }
  } catch (e) {
    console.warn("KV get failed, falling back to in-memory store", e);
  }

  const data = otpStore.get(phone);
  if (!data) return null;
  if (Date.now() > data.expiresAt) {
    otpStore.delete(phone);
    return null;
  }
  return { otp: data.otp, attempts: data.attempts };
}

export async function incrementOtpAttempts(phone: string): Promise<number> {
  try {
    if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
      const { kv } = await import('@vercel/kv');
      const rec = await getOtpRecord(phone);
      if (!rec) return 999;
      const nextAttempts = rec.attempts + 1;
      await kv.set(`otp:${phone}`, JSON.stringify({ otp: rec.otp, attempts: nextAttempts }), { ex: 300 });
      return nextAttempts;
    }
  } catch {
    // Fallback
  }

  const data = otpStore.get(phone);
  if (!data) return 999;
  data.attempts += 1;
  return data.attempts;
}

export async function getOtp(phone: string): Promise<string | null> {
  const rec = await getOtpRecord(phone);
  return rec ? rec.otp : null;
}

export async function deleteOtp(phone: string) {
  try {
    if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
      const { kv } = await import('@vercel/kv');
      await kv.del(`otp:${phone}`);
      return;
    }
  } catch {
    // Ignore KV deletion errors and fallback
  }

  otpStore.delete(phone);
}
