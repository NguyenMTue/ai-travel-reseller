import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = process.cwd();

test("AdminSignoutButton uses logout server action with visible label, loading, and error feedback", () => {
  const source = readFileSync(
    resolve(ROOT, "src/components/admin/admin-signout-button.tsx"),
    "utf8",
  );

  assert.match(source, /"use client"/);
  assert.match(source, /useActionState\(\s*logout\s*,\s*undefined\s*\)/);
  assert.match(source, /type="submit"/);
  assert.match(source, /Đăng xuất/);
  assert.match(source, /Đang đăng xuất…/);
  assert.match(source, /role="alert"/);
});

test("AdminNavbar displays visible Đăng xuất button without single-row desktop overflow and preserves test invariants", () => {
  const source = readFileSync(
    resolve(ROOT, "src/components/admin/admin-navbar.tsx"),
    "utf8",
  );

  assert.match(source, /import\s+\{\s*AdminSignoutButton\s*\}\s+from\s+"\.\/admin-signout-button"/);
  assert.match(source, /<AdminSignoutButton\s+variant="navbar"\s*\/>/);
  assert.match(source, /href="\/login\?next=\/admin"[\s\S]*Đăng nhập/);
  assert.doesNotMatch(source, /<nav[^>]*hidden\s+lg:flex/);
  assert.match(source, /<nav[\s\S]*aria-label="Điều hướng Back-Office"/);
  assert.match(source, /max-w-\[260px\]/);
  assert.match(source, /\/tiktok-test/);
  assert.match(source, /preview \? "\/preview\/merchant" : "\/merchant"/);
  assert.match(source, /preview \? "\/preview\/reseller" : "\/reseller"/);
});

test("AdminAccessNotice renders AdminSignoutButton when access is forbidden", () => {
  const source = readFileSync(
    resolve(ROOT, "src/components/admin/admin-access-notice.tsx"),
    "utf8",
  );

  assert.match(source, /import\s+\{\s*AdminSignoutButton\s*\}\s+from\s+"\.\/admin-signout-button"/);
  assert.match(source, /isForbidden\s*&&[\s\S]*<AdminSignoutButton\s+variant="full"/);
});
