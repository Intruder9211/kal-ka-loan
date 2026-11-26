import { NextRequest, NextResponse } from "next/server";
import { writeFile } from "fs/promises";
import path from "path";
import { requireAdminSession, isValidImageMagicBytes } from "@/lib/security";

const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export async function POST(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminSession();
    if (errorResponse) return errorResponse;

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No file received." }, { status: 400 });
    }

    if (file.size === 0 || file.size > MAX_LOGO_SIZE_BYTES) {
      return NextResponse.json(
        { error: "Logo file must be between 1 byte and 2 MB." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const detectedType = isValidImageMagicBytes(buffer);
    if (detectedType !== "png") {
      return NextResponse.json(
        { error: "Invalid file format. Only valid PNG images are allowed for logo.png." },
        { status: 400 }
      );
    }

    // Always overwrite public/logo.png so it updates everywhere dynamically
    const filepath = path.join(process.cwd(), "public", "logo.png");
    await writeFile(filepath, buffer);

    return NextResponse.json({ message: "Logo updated successfully", success: true });
  } catch (error) {
    console.error("Error uploading logo:", error);
    return NextResponse.json({ error: "Failed to upload logo" }, { status: 500 });
  }
}
