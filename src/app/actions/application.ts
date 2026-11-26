"use server"

import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import {
  isValidImageMagicBytes,
  isValidPdfMagicBytes,
  sanitizeFilename,
} from "@/lib/security"

const MAX_DOC_BYTES = 5 * 1024 * 1024 // 5 MB

const applicationSchema = z.object({
  requestedAmount: z.number().finite().positive().max(1_000_000_000),
  dob: z.string().trim().max(30).optional().default(""),
  panNumber: z.string().trim().max(20).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  propertyCity: z.string().trim().max(100).optional().default(""),
  propertyStatus: z.string().trim().max(100).optional().default(""),
  employmentType: z.string().trim().max(100).optional().default(""),
  monthlyIncome: z.number().finite().min(0).max(1_000_000_000),
  employerName: z.string().trim().max(150).optional().default(""),
})

async function validateUploadedDoc(file: File | null): Promise<{ valid: boolean; safeName?: string; error?: string }> {
  if (!file || typeof file === "string" || !file.name || file.size === 0) {
    return { valid: false }
  }
  if (file.size > MAX_DOC_BYTES) {
    return { valid: false, error: "Uploaded document must be 5 MB or smaller." }
  }
  const buffer = Buffer.from(await file.arrayBuffer())
  const isDoc = isValidPdfMagicBytes(buffer) || isValidImageMagicBytes(buffer) !== null
  if (!isDoc) {
    return { valid: false, error: "Invalid document format. Only PDF, PNG, JPEG, and WEBP are allowed." }
  }
  return { valid: true, safeName: sanitizeFilename(file.name) }
}

export async function submitApplication(formData: FormData) {
  const session = await auth()
  if (!session?.user?.id) {
    return { error: "You must be logged in to submit an application." }
  }

  const userId = session.user.id
  const amountStr = formData.get("amount") as string
  const requestedAmount = parseFloat(amountStr) || 5000000

  const parsed = applicationSchema.safeParse({
    requestedAmount,
    dob: (formData.get("dob") as string) || "",
    panNumber: (formData.get("panNumber") as string) || "",
    address: (formData.get("address") as string) || "",
    propertyCity: (formData.get("propertyCity") as string) || "",
    propertyStatus: (formData.get("propertyStatus") as string) || "",
    employmentType: (formData.get("employmentType") as string) || "",
    monthlyIncome: parseFloat(formData.get("monthlyIncome") as string) || 0,
    employerName: (formData.get("employerName") as string) || "",
  })

  if (!parsed.success) {
    return { error: "Please check your application fields and try again." }
  }

  const panFile = formData.get("pan-upload") as File | null
  const incomeFile = formData.get("income-upload") as File | null

  const panCheck = await validateUploadedDoc(panFile)
  if (panCheck.error) return { error: panCheck.error }

  const incomeCheck = await validateUploadedDoc(incomeFile)
  if (incomeCheck.error) return { error: incomeCheck.error }

  const data = parsed.data

  try {
    // 0. Ensure User exists in the database (handles the case where session is from env vars)
    const dbUser = await prisma.user.findUnique({ where: { id: userId } })
    if (!dbUser) {
      await prisma.user.create({
        data: {
          id: userId,
          email: session.user.email || `user-${userId}@example.com`,
          name: session.user.name || "System User",
          role: "CLIENT",
        }
      })
    }

    // 1. Ensure CustomerProfile exists and update it
    let profile = await prisma.customerProfile.findUnique({
      where: { userId }
    })

    if (!profile) {
      profile = await prisma.customerProfile.create({
        data: {
          userId,
          dob: data.dob,
          panNumber: data.panNumber,
          address: data.address,
          employmentType: data.employmentType,
          monthlyIncome: data.monthlyIncome,
          employerName: data.employerName
        }
      })
    } else {
      profile = await prisma.customerProfile.update({
        where: { userId },
        data: {
          dob: data.dob,
          panNumber: data.panNumber,
          address: data.address,
          employmentType: data.employmentType,
          monthlyIncome: data.monthlyIncome,
          employerName: data.employerName
        }
      })
    }

    // 2. Get or create a default loan product
    let product = await prisma.loanProduct.findFirst()
    if (!product) {
      product = await prisma.loanProduct.create({
        data: {
          name: "Home Loan",
          slug: "home-loan",
          status: "PUBLISHED"
        }
      })
    }

    // 3. Create Application
    const application = await prisma.application.create({
      data: {
        customerId: profile.id,
        loanProductId: product.id,
        requestedAmount: data.requestedAmount,
        propertyCity: data.propertyCity,
        propertyStatus: data.propertyStatus,
        status: "SUBMITTED"
      }
    })

    // 4. Save validated Documents metadata
    if (panCheck.valid && panCheck.safeName) {
      await prisma.document.create({
        data: {
          customerId: profile.id,
          applicationId: application.id,
          name: panCheck.safeName,
          type: "PAN Card",
          url: `/uploads/${panCheck.safeName}`,
          status: "PENDING"
        }
      })
    }

    if (incomeCheck.valid && incomeCheck.safeName) {
      await prisma.document.create({
        data: {
          customerId: profile.id,
          applicationId: application.id,
          name: incomeCheck.safeName,
          type: "Income Proof",
          url: `/uploads/${incomeCheck.safeName}`,
          status: "PENDING"
        }
      })
    }

    revalidatePath("/dashboard/applications")
    revalidatePath("/admin/applications")
    
    return { success: true, applicationId: application.id }
  } catch (error) {
    console.error("Submit application error:", error)
    return { error: "Failed to submit application. Please try again later." }
  }
}
