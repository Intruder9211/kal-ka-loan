import { NextResponse } from "next/server";
import { getOtpRecord, incrementOtpAttempts, deleteOtp } from "@/lib/otp-store";
import { checkRateLimit, getClientIpFromHeaders, timingSafeEqualStr } from "@/lib/security";

const MAX_OTP_ATTEMPTS = 3;

export async function POST(request: Request) {
  try {
    const ip = getClientIpFromHeaders(request.headers);
    const rl = await checkRateLimit(`otp-verify:ip:${ip}`, 10, 300);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many verification attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await request.json();
    const rawPhone = typeof body?.phone === "string" ? body.phone.replace(/[^0-9]/g, "") : "";
    const otp = typeof body?.otp === "string" ? body.otp.trim() : "";

    if (!/^[6-9]\d{9}$/.test(rawPhone) || !/^\d{4}$/.test(otp)) {
      return NextResponse.json({ success: false, error: "Valid phone number and 4-digit OTP are required" }, { status: 400 });
    }

    const record = await getOtpRecord(rawPhone);
    if (!record) {
      return NextResponse.json({ success: false, error: "OTP has expired or was not requested" }, { status: 400 });
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      await deleteOtp(rawPhone);
      return NextResponse.json(
        { success: false, error: "Too many failed attempts. Please request a new OTP." },
        { status: 429 }
      );
    }

    if (!timingSafeEqualStr(record.otp, otp)) {
      const attempts = await incrementOtpAttempts(rawPhone);
      if (attempts >= MAX_OTP_ATTEMPTS) {
        await deleteOtp(rawPhone);
        return NextResponse.json(
          { success: false, error: "Invalid OTP. Maximum attempts exceeded; please request a new OTP." },
          { status: 429 }
        );
      }
      return NextResponse.json({ success: false, error: "Invalid OTP" }, { status: 400 });
    }

    // OTP is valid, delete it so it can't be reused
    await deleteOtp(rawPhone);

    return NextResponse.json({ success: true, message: "OTP Verified successfully" });
  } catch (error) {
    console.error("Error verifying OTP:", error);
    return NextResponse.json({ success: false, error: "Failed to verify OTP" }, { status: 500 });
  }
}
