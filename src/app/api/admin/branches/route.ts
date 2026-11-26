import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { requireAdminSession } from "@/lib/security";

const dataFilePath = path.join(process.cwd(), "src/data/branches-data.json");

function getBranchesData() {
  try {
    if (!fs.existsSync(dataFilePath)) {
      return { branches: [] };
    }
    const fileContent = fs.readFileSync(dataFilePath, "utf8");
    return JSON.parse(fileContent);
  } catch (error) {
    console.error("Error reading branches data:", error);
    return { branches: [] };
  }
}

function saveBranchesData(data: any) {
  try {
    fs.writeFileSync(dataFilePath, JSON.stringify(data, null, 2), "utf8");
    return true;
  } catch (error) {
    console.error("Error writing branches data:", error);
    return false;
  }
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  "Pragma": "no-cache",
  "Expires": "0",
};

export async function GET() {
  const data = getBranchesData();
  return NextResponse.json(data, { headers: NO_CACHE_HEADERS });
}

export async function POST(req: Request) {
  try {
    const { errorResponse } = await requireAdminSession();
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const data = getBranchesData();

    if (!body.city || !body.address || !body.pincode) {
      return NextResponse.json({ error: "City, address, and pincode are required" }, { status: 400 });
    }

    const sanitizedBranch = {
      id: typeof body.id === "string" && body.id.trim() ? body.id.trim() : `br-${Date.now()}`,
      city: String(body.city).trim().slice(0, 100),
      state: body.state ? String(body.state).trim().slice(0, 100) : "",
      name: body.name ? String(body.name).trim().slice(0, 150) : "",
      address: String(body.address).trim().slice(0, 500),
      pincode: String(body.pincode).trim().slice(0, 20),
      phone: body.phone ? String(body.phone).trim().slice(0, 30) : "",
      email: body.email ? String(body.email).trim().slice(0, 120) : "",
      timings: body.timings ? String(body.timings).trim().slice(0, 120) : "",
      mapUrl: body.mapUrl ? String(body.mapUrl).trim().slice(0, 500) : "",
    };

    if (body.id) {
      // Update
      const index = data.branches.findIndex((b: any) => b.id === body.id);
      if (index >= 0) {
        data.branches[index] = { ...data.branches[index], ...sanitizedBranch };
      } else {
        data.branches.push(sanitizedBranch);
      }
    } else {
      // Create new
      data.branches.push(sanitizedBranch);
    }

    saveBranchesData(data);
    return NextResponse.json({ success: true, branches: data.branches });
  } catch (error) {
    console.error("Error updating branch:", error);
    return NextResponse.json({ error: "Failed to update branch" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { errorResponse } = await requireAdminSession();
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Branch ID is required" }, { status: 400 });
    }

    const data = getBranchesData();
    data.branches = data.branches.filter((b: any) => b.id !== id);
    saveBranchesData(data);

    return NextResponse.json({ success: true, branches: data.branches });
  } catch (error) {
    console.error("Error deleting branch:", error);
    return NextResponse.json({ error: "Failed to delete branch" }, { status: 500 });
  }
}
