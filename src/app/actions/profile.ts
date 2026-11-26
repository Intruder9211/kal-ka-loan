"use server"

import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { revalidatePath } from "next/cache"
import { isValidImageMagicBytes } from "@/lib/security"

const MAX_AVATAR_BYTES = 2 * 1024 * 1024 // 2 MB

export async function updateProfile(prevState: any, formData: FormData) {
  const session = await auth()
  
  if (!session?.user?.email) {
    return { error: "You must be logged in to update your profile." }
  }

  const name = formData.get("name") as string
  const phone = formData.get("phone") as string
  const imageFile = formData.get("image") as File | null

  if (!name || name.trim().length < 2 || name.trim().length > 100) {
    return { error: "Name must be between 2 and 100 characters." }
  }

  const cleanPhone = phone ? phone.trim().slice(0, 20) : null

  try {
    let imageBase64: string | undefined = undefined;
    
    // Process image if a new one was uploaded (validate size and magic bytes)
    if (imageFile && typeof imageFile !== "string" && imageFile.size > 0) {
      if (imageFile.size > MAX_AVATAR_BYTES) {
        return { error: "Profile image must be 2 MB or smaller." }
      }
      const buffer = Buffer.from(await imageFile.arrayBuffer());
      const detectedType = isValidImageMagicBytes(buffer);
      if (!detectedType) {
        return { error: "Invalid image format. Only PNG, JPEG, and WEBP images are allowed." }
      }
      const safeMime = detectedType === "jpeg" ? "image/jpeg" : `image/${detectedType}`;
      imageBase64 = `data:${safeMime};base64,${buffer.toString("base64")}`;
    }

    const userUpdateData: { name: string; image?: string } = {
      name: name.trim(),
    }

    if (imageBase64) {
      userUpdateData.image = imageBase64;
    }

    const updatedUser = await prisma.user.update({
      where: { email: session.user.email },
      data: userUpdateData,
      select: { id: true }
    })

    if (cleanPhone !== null) {
      await prisma.customerProfile.upsert({
        where: { userId: updatedUser.id },
        update: { phone: cleanPhone },
        create: { userId: updatedUser.id, phone: cleanPhone }
      })
    }

    revalidatePath("/dashboard/profile")
    return { success: true }
  } catch (error) {
    console.error("Profile update error:", error)
    return { error: "Failed to update profile. Please try again." }
  }
}
