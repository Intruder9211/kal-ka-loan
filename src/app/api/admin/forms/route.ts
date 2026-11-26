import { NextRequest, NextResponse } from "next/server";
import { readFile, writeFile } from "fs/promises";
import path from "path";
import { requireAdminSession } from "@/lib/security";

const DATA_FILE = path.join(process.cwd(), "src", "data", "forms-data.json");

async function getForms() {
  try {
    const raw = await readFile(DATA_FILE, "utf-8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

async function saveForms(data: any) {
  await writeFile(DATA_FILE, JSON.stringify(data, null, 2), "utf-8");
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  "Pragma": "no-cache",
  "Expires": "0",
};

export async function GET() {
  const forms = await getForms();
  return NextResponse.json({ forms }, { headers: NO_CACHE_HEADERS });
}

export async function POST(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminSession();
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const forms = await getForms();

    const newForm = {
      id: body.id || `f-${Date.now()}`,
      title: body.title || "Untitled Form",
      category: body.category || "Application",
      description: body.description || "",
      fileUrl: body.fileUrl || null,
      fileName: body.fileName || null,
      fileSize: body.fileSize || "100 KB",
      format: body.format || "PDF",
      updatedAt: new Date().toISOString()
    };

    const existingIndex = forms.findIndex((f: any) => f.id === newForm.id);
    if (existingIndex >= 0) {
      forms[existingIndex] = { ...forms[existingIndex], ...newForm };
    } else {
      forms.unshift(newForm);
    }

    await saveForms(forms);
    return NextResponse.json({ success: true, form: newForm });
  } catch (err) {
    console.error("Failed to save form:", err);
    return NextResponse.json({ error: "Failed to save form" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminSession();
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing ID" }, { status: 400 });

    const forms = await getForms();
    const filtered = forms.filter((f: any) => f.id !== id);
    await saveForms(filtered);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Failed to delete form:", err);
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 });
  }
}
