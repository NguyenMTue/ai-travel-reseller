export const BLOCKED_EMAIL_DOMAINS = new Set<string>([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "test.local",
  "invalid",
  "localhost",
  "mailinator.com",
  "yopmail.com",
  "guerrillamail.com",
  "10minutemail.com",
  "tempmail.com",
  "trashmail.com",
  "demo.com",
  "demo.vn",
  "fake.com",
  "none.com",
  "noemail.com",
]);

const EMAIL_SYNTAX_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

export function isValidEmailSyntax(email: string): boolean {
  if (typeof email !== "string") return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (/[\s\r\n]/.test(trimmed)) return false;

  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 0 || atIdx !== trimmed.lastIndexOf("@")) return false;

  const localPart = trimmed.slice(0, atIdx);
  if (
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    localPart.includes("..")
  ) {
    return false;
  }

  return EMAIL_SYNTAX_REGEX.test(trimmed);
}
