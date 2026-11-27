const encoder = new TextEncoder();
const THIRTY_DAYS_MS = 30 * 24 * 3_600_000;

export const SESSION_COOKIE = "daybook_session";
export const SESSION_TTL_SECONDS = THIRTY_DAYS_MS / 1000;

const toHex = (buffer: ArrayBuffer): string =>
  [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

const hmac = async (secret: string, data: string): Promise<string> => {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
};

const constantTimeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

export const createSessionToken = async (secret: string, now: number): Promise<string> => {
  const expires = now + THIRTY_DAYS_MS;
  return `${expires}.${await hmac(secret, `session:${expires}`)}`;
};

export const verifySessionToken = async (token: string | undefined, secret: string, now: number): Promise<boolean> => {
  if (!token) return false;
  const [expiresText, signature, ...rest] = token.split(".");
  if (!expiresText || !signature || rest.length > 0) return false;
  const expires = Number(expiresText);
  if (!Number.isFinite(expires) || expires < now) return false;
  return constantTimeEqual(signature, await hmac(secret, `session:${expires}`));
};

export const passwordMatches = async (input: string, expected: string, secret: string): Promise<boolean> =>
  constantTimeEqual(await hmac(secret, `password:${input}`), await hmac(secret, `password:${expected}`));
