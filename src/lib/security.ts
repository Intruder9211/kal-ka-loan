import { auth } from "@/auth";
import { NextResponse } from "next/server";

export * from "./security-utils";

export async function requireAdminSession() {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user) {
    return {
      session: null,
      errorResponse: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      ),
    };
  }
  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    return {
      session: null,
      errorResponse: NextResponse.json(
        { error: "Forbidden. Admin privileges required." },
        { status: 403 }
      ),
    };
  }
  return { session, errorResponse: null };
}

export async function assertAdminRole() {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || (role !== "ADMIN" && role !== "SUPER_ADMIN")) {
    throw new Error("Unauthorized");
  }
  return session;
}
