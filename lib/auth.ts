import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/cms-store";
import type { PublicUser } from "@/lib/cms-types";

const SESSION_COOKIE = "bbk_session";
const SESSION_DURATION_SECONDS = 60 * 60 * 12;
const localDevelopmentSecret = "bb-kowloon-local-development-session-secret";

type SessionPayload = {
  sub: string;
  exp: number;
  // Password version: changing the password invalidates sessions issued before.
  pv: string;
};

// Known placeholders would let anyone forge an admin session cookie.
const insecureSecrets = new Set(["", "change-this-before-production", localDevelopmentSecret]);

function sessionSecret() {
  const configured = process.env.AUTH_SECRET?.trim() || "";
  if (!insecureSecrets.has(configured) && configured.length >= 32) return configured;
  if (process.env.NODE_ENV !== "production") return localDevelopmentSecret;
  throw new Error("AUTH_SECRET must be a random value of at least 32 characters in production.");
}

function signature(payload: string) {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

function parseSession(value: string | undefined): SessionPayload | null {
  if (!value) return null;
  const [payload, suppliedSignature] = value.split(".");
  if (!payload || !suppliedSignature) return null;
  const expected = Buffer.from(signature(payload));
  const supplied = Buffer.from(suppliedSignature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionPayload;
    if (!session.sub || !session.pv || session.exp <= Date.now()) return null;
    return session;
  } catch {
    return null;
  }
}

export async function createSession(user: PublicUser, passwordVersion: string) {
  const payload = Buffer.from(
    JSON.stringify({ sub: user.id, exp: Date.now() + SESSION_DURATION_SECONDS * 1000, pv: passwordVersion }),
  ).toString("base64url");
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, `${payload}.${signature(payload)}`, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  });
}

export async function destroySession() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export async function getCurrentUser() {
  const cookieStore = await cookies();
  const session = parseSession(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  return getSessionUser(session.sub, session.pv);
}

export async function requireUser(): Promise<PublicUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login?returnTo=/admin");
  return user;
}

export async function requireAdmin(): Promise<PublicUser> {
  const user = await requireUser();
  if (user.group !== "Admin") redirect("/admin?error=read-only");
  return user;
}

export function safeReturnTo(value: FormDataEntryValue | null) {
  const returnTo = typeof value === "string" ? value : "/admin";
  // Parse the way a browser would, so "/\evil.example" or "/<tab>/evil.example" cannot leave the site.
  const base = "http://same-origin.invalid";
  let url: URL;
  try {
    url = new URL(returnTo, base);
  } catch {
    return "/admin";
  }
  if (!returnTo.startsWith("/") || url.origin !== base || url.pathname.startsWith("/login")) return "/admin";
  return url.pathname + url.search + url.hash;
}
