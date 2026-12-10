import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sanitizeAdminDisplayName } from "../src/lib/admin/admin-display-name.ts";
import { isRecognizedAdminIdentity } from "../src/lib/portal-access.ts";

const ROOT = process.cwd();

test("BUG-05: sanitizeAdminDisplayName rejects corrupted UTF-8 strings and preserves clean Vietnamese names", () => {
  assert.equal(
    sanitizeAdminDisplayName("Qu?n tr? vin TravelLink (Super Admin)"),
    "Quản trị viên TravelLink (Super Admin)",
  );
  assert.equal(
    sanitizeAdminDisplayName("Qu\uFFFDn tr\uFFFD vi\uFFFDn"),
    "Quản trị viên TravelLink (Super Admin)",
  );
  assert.equal(
    sanitizeAdminDisplayName("", "Quản trị viên"),
    "Quản trị viên",
  );
  assert.equal(
    sanitizeAdminDisplayName(null, "Super Admin"),
    "Super Admin",
  );
  assert.equal(
    sanitizeAdminDisplayName("  Thái Thanh Tú (Super Admin)  "),
    "Thái Thanh Tú (Super Admin)",
  );
});

test("BUG-05: SQL migration scopes auth.users update to admins and AdminNavbar avoids early truncation", () => {
  const migrationSql = readFileSync(
    resolve(ROOT, "supabase/migrations/20261207101500_fix_admin_utf8_display_name.sql"),
    "utf8",
  );
  assert.match(migrationSql, /UPDATE\s+auth\.users[\s\S]*id\s+IN\s*\(\s*SELECT\s+id\s+FROM\s+public\.admins\s*\)/i);

  const navbarTsx = readFileSync(
    resolve(ROOT, "src/components/admin/admin-navbar.tsx"),
    "utf8",
  );
  assert.match(navbarTsx, /max-w-\[260px\]/);

  const adminAccessTs = readFileSync(
    resolve(ROOT, "src/lib/admin/admin-access.ts"),
    "utf8",
  );
  assert.doesNotMatch(
    adminAccessTs,
    /const\s+isRecognizedAdmin\s*=[^;]*process\.env\.NODE_ENV\s*!==\s*"production"/,
  );
  assert.match(
    adminAccessTs,
    /sanitizeAdminDisplayName\(\s*adminRecord\.name,\s*adminRecord\.email\?\.toLowerCase\(\)\s*===\s*"admin@travellink\.ai"/,
  );
});

test("Demo merchant/reseller @travellink.ai accounts are not treated as Super Admin", () => {
  assert.equal(isRecognizedAdminIdentity("merchant", "demo.merchant.oauth@travellink.ai"), false);
  assert.equal(isRecognizedAdminIdentity("reseller", "demo.reseller.oauth@travellink.ai"), false);
  assert.equal(isRecognizedAdminIdentity(undefined, "demo.merchant.oauth@travellink.ai"), false);
  assert.equal(isRecognizedAdminIdentity(undefined, "demo.reseller.oauth@travellink.ai"), false);
  assert.equal(isRecognizedAdminIdentity("admin", "admin@travellink.ai"), true);
  assert.equal(isRecognizedAdminIdentity(undefined, "luonnghiveem212@gmail.com"), true);
});
