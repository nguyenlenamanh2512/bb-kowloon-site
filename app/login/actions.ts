"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";

import { createSession, destroySession, safeReturnTo } from "@/lib/auth";
import { authenticateUser } from "@/lib/cms-store";

export async function loginAction(formData: FormData) {
  const username = String(formData.get("username") || "").trim();
  const password = String(formData.get("password") || "");
  const returnTo = safeReturnTo(formData.get("returnTo"));
  const requestHeaders = await headers();
  const forwardedFor = requestHeaders.get("x-forwarded-for")
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  // CF-Connecting-IP is set by Cloudflare's edge and cannot be supplied by the client; X-Real-IP can, so it is not used.
  const ipAddress = requestHeaders.get("cf-connecting-ip")
    || forwardedFor?.at(-1)
    || "unknown";
  const authentication = await authenticateUser(username, password, {
    ipAddress,
    userAgent: requestHeaders.get("user-agent") || "unknown",
  });

  if (authentication.status === "locked") {
    redirect(`/login?error=locked&returnTo=${encodeURIComponent(returnTo)}`);
  }
  if (authentication.status === "invalid") {
    redirect(`/login?error=invalid&returnTo=${encodeURIComponent(returnTo)}`);
  }

  await createSession(authentication.user, authentication.passwordVersion);
  redirect(returnTo);
}

export async function logoutAction() {
  await destroySession();
  redirect("/login?message=signed-out");
}
