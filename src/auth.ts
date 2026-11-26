import NextAuth from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import { compare } from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { authConfig } from "./auth.config"
import { checkRateLimit, timingSafeEqualStr } from "@/lib/security"

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null
        }

        const email = String(credentials.email).toLowerCase().trim()
        const password = String(credentials.password)

        // Rate limit per account email (10 attempts per 15 minutes)
        const rl = await checkRateLimit(`auth:email:${email}`, 10, 900)
        if (!rl.allowed) {
          console.warn(`[SECURITY] Login rate limit exceeded for account: ${email}`)
          return null
        }

        // 1. Check for Environment Variable Admin Override using timing-safe comparison
        if (
          process.env.ADMIN_EMAIL &&
          process.env.ADMIN_PASSWORD &&
          timingSafeEqualStr(email, process.env.ADMIN_EMAIL.toLowerCase().trim()) &&
          timingSafeEqualStr(password, process.env.ADMIN_PASSWORD)
        ) {
          return {
            id: "env-super-admin",
            email: process.env.ADMIN_EMAIL,
            name: "Super Admin",
            role: "SUPER_ADMIN",
          }
        }

        try {
          const user = await prisma.user.findUnique({
            where: {
              email: email
            }
          })

          if (!user || !user.password) {
            console.warn(`[SECURITY] Failed login attempt (unknown user or no password): ${email}`)
            return null
          }

          const isPasswordValid = await compare(
            password,
            user.password
          )

          if (!isPasswordValid) {
            console.warn(`[SECURITY] Failed login attempt (invalid password): ${email}`)
            return null
          }

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
          }
        } catch (e) {
          console.error("Prisma error in authorize:", e);
          return null;
        }
      }
    })
  ]
})
