import { NextResponse } from "next/server";
import crypto from "crypto";
import { setOtp } from "@/lib/otp-store";
import { checkRateLimit, getClientIpFromHeaders } from "@/lib/security";

export async function POST(request: Request) {
  try {
    const ip = getClientIpFromHeaders(request.headers);
    const ipRl = await checkRateLimit(`otp-send:ip:${ip}`, 10, 600);
    if (!ipRl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many OTP requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(ipRl.retryAfterSeconds) } }
      );
    }

    const body = await request.json();
    const rawPhone = typeof body?.phone === "string" ? body.phone.replace(/[^0-9]/g, "") : "";

    if (!/^[6-9]\d{9}$/.test(rawPhone)) {
      return NextResponse.json(
        { success: false, error: "Valid 10-digit Indian mobile number is required" },
        { status: 400 }
      );
    }

    const phoneRl = await checkRateLimit(`otp-send:phone:${rawPhone}`, 3, 600);
    if (!phoneRl.allowed) {
      return NextResponse.json(
        { success: false, error: "OTP limit reached for this number. Please wait 10 minutes." },
        { status: 429, headers: { "Retry-After": String(phoneRl.retryAfterSeconds) } }
      );
    }

    // 1. Generate a cryptographically secure 4-digit OTP
    const otp = crypto.randomInt(1000, 10000).toString();

    // 2. Store using our fallback-enabled store
    await setOtp(rawPhone, otp);

    // 3. Send REAL SMS via Fast2SMS
    if (process.env.FAST2SMS_API_KEY) {
      const smsResponse = await fetch("https://www.fast2sms.com/dev/bulkV2", {
        method: "POST",
        headers: {
          "authorization": process.env.FAST2SMS_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          route: "otp",
          variables_values: otp,
          numbers: rawPhone
        })
      });
      
      const smsData = await smsResponse.json();
      
      if (!smsResponse.ok || !smsData.return) {
        throw new Error("Fast2SMS API failed");
      }
    } else {
      console.warn("⚠️ FAST2SMS_API_KEY is not set. OTP was stored but SMS was not sent.");
      if (process.env.NODE_ENV === "development") {
        console.log(`[DEV MODE] OTP generated for ${rawPhone.slice(-4)}: ${otp}`);
      }
    }

    return NextResponse.json({ success: true, message: "OTP sent successfully" });
  } catch (error) {
    console.error("Error sending OTP:", error);
    return NextResponse.json({ success: false, error: "Failed to send OTP" }, { status: 500 });
  }
}
