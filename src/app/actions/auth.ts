"use server"

import { signIn } from "@/auth"
import { AuthError } from "next-auth"
import { prisma } from "@/lib/prisma"
import { hash } from "bcryptjs"
import { redirect } from "next/navigation"
import { headers } from "next/headers"
import { z } from "zod"
import { checkRateLimit, getClientIpFromHeaders } from "@/lib/security"

const signupSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
  mobileNumber: z.string().trim().regex(/^[+]?[0-9\s-]{10,15}$/, "Please enter a valid mobile number."),
  email: z.string().trim().email("Please enter a valid email address.").max(150),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters long.")
    .max(128, "Password is too long.")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter.")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter.")
    .regex(/[0-9]/, "Password must contain at least one number."),
})

export async function authenticate(
  prevState: string | undefined,
  formData: FormData,
) {
  try {
    const hdrs = await headers()
    const ip = getClientIpFromHeaders(hdrs)
    const rl = await checkRateLimit(`login:ip:${ip}`, 20, 900)
    if (!rl.allowed) {
      return "Too many login attempts. Please try again in 15 minutes."
    }

    await signIn("credentials", formData)
  } catch (error) {
    if (error instanceof AuthError) {
      switch (error.type) {
        case "CredentialsSignin":
          return "Invalid email or password."
        default:
          return "Something went wrong."
      }
    }
    // Re-throw Next.js redirect errors and other unknown errors
    throw error
  }
}

export async function signup(
  prevState: any,
  formData: FormData
) {
  const hdrs = await headers()
  const ip = getClientIpFromHeaders(hdrs)
  const rl = await checkRateLimit(`signup:ip:${ip}`, 5, 3600)
  if (!rl.allowed) {
    return { error: "Too many signup attempts. Please try again later." }
  }

  const fullName = formData.get("fullName") as string
  const mobileNumber = formData.get("mobileNumber") as string
  const email = formData.get("email") as string
  const password = formData.get("password") as string
  const acceptTerms = formData.get("acceptTerms")

  if (!fullName || !mobileNumber || !email || !password || !acceptTerms) {
    return { error: "Please fill all required fields and accept the terms." }
  }

  const parsed = signupSchema.safeParse({ fullName, mobileNumber, email, password })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid signup details." }
  }

  const normalizedEmail = parsed.data.email.toLowerCase()
  const cleanDigits = parsed.data.mobileNumber.replace(/[^0-9]/g, '').slice(-10)

  try {
    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    })

    if (existingUser) {
      return { error: "Unable to create account with these details. Please sign in or use another email." }
    }

    const hashedPassword = await hash(parsed.data.password, 12)

    await prisma.user.create({
      data: {
        name: parsed.data.fullName,
        email: normalizedEmail,
        password: hashedPassword,
        role: "CLIENT",
        customerProfile: {
          create: {
            phone: parsed.data.mobileNumber,
          }
        }
      }
    })

    // Only link leads if we have a full 10-digit mobile number or exact email match
    await prisma.lead.updateMany({
      where: {
        OR: [
          { email: normalizedEmail },
          ...(cleanDigits.length === 10 ? [{ mobile: { endsWith: cleanDigits } }] : [])
        ]
      },
      data: {
        status: "IN_REVIEW"
      }
    }).catch(e => console.log("Lead status update notice:", e));

  } catch (error) {
    console.error("Signup error:", error)
    return { error: "Something went wrong while creating your account. Please try again." }
  }

  try {
    await signIn("credentials", {
      email: normalizedEmail,
      password: parsed.data.password,
    })
  } catch (error) {
    if (error instanceof AuthError) {
      redirect("/login")
    }
    throw error;
  }
}
