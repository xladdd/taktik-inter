// Shared editor password (prototype). Readers need no login.
// EDITOR_PASSWORD unset: the editor is open outside production and locked in production.

import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "ti_editor";
const MAX_AGE = 60 * 60 * 24 * 30;

export const passwordSet = () => !!process.env.EDITOR_PASSWORD;
const isProduction = () => process.env.VERCEL_ENV === "production";

function token(password: string) {
  return createHmac("sha256", password).update("taktik-inter-editor-v1").digest("base64url");
}

function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return "";
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function isEditor(request: Request): boolean {
  const pw = process.env.EDITOR_PASSWORD;
  if (!pw) return !isProduction();
  return same(readCookie(request, COOKIE), token(pw));
}

export function checkPassword(password: string): boolean {
  const pw = process.env.EDITOR_PASSWORD;
  return !!pw && same(token(password), token(pw));
}

export function loginCookie(request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${token(process.env.EDITOR_PASSWORD || "")}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure}`;
}

export const logoutCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

export function editorState() {
  return { passwordSet: passwordSet(), lockedWithoutPassword: !passwordSet() && isProduction() };
}
