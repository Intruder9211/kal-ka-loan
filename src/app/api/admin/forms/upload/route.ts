import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import path from "path";
import crypto from "crypto";
import {
  requireAdminSession,
  isValidPdfMagicBytes,
  isValidImageMagicBytes,
  sanitizeFilename,
} from "@/lib/security";

const MAX_FORM_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminSession();
    if (errorResponse) return errorResponse;

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    if (file.size === 0 || file.size > MAX_FORM_SIZE_BYTES) {
      return NextResponse.json(
        { error: "File must be between 1 byte and 10 MB" },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    let ext: string | null = null;
    if (isValidPdfMagicBytes(buffer)) {
      ext = "pdf";
    } else {
      ext = isValidImageMagicBytes(buffer);
    }

    if (!ext) {
      return NextResponse.json(
        { error: "Invalid file type. Only PDF, PNG, JPEG, and WEBP files are allowed." },
        { status: 400 }
      );
    }

    // Save to public/uploads/forms with server-generated random filename
    const uploadsDir = path.join(process.cwd(), "public", "uploads", "forms");
    await mkdir(uploadsDir, { recursive: true });

    const randomName = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const filePath = path.join(uploadsDir, randomName);
    await writeFile(filePath, buffer);

    const publicUrl = `/uploads/forms/${randomName}`;
    const sizeInKB = Math.round(file.size / 1024);
    const sizeFormatted = sizeInKB > 1024 ? `${(sizeInKB / 1024).toFixed(1)} MB` : `${sizeInKB} KB`;

    return NextResponse.json({
      success: true,
      fileUrl: publicUrl,
      fileName: sanitizeFilename(file.name),
      fileSize: sizeFormatted,
      format: ext.toUpperCase()
    });
  } catch (error) {
    console.error("Error uploading draft file:", error);
    return NextResponse.json({ error: "Failed to upload file" }, { status: 500 });
  }
}
