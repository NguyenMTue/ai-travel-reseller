import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeAdminDisplayName } from "../src/lib/admin/admin-display-name.ts";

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
