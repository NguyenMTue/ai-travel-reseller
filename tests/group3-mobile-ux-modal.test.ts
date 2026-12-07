import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { shouldCloseOnBackdropClick } from "../src/lib/reseller/tracking-dialog.ts";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

test("BUG-07: auth layout and globals.css prevent 390px horizontal overflow and enforce >= 40px OAuth controls", () => {
  const authLayout = readRepoFile("app/(auth)/layout.tsx");
  const authForm = readRepoFile("src/components/auth/auth-form.tsx");
  const globalsCss = readRepoFile("app/globals.css");

  assert.match(authLayout, /auth-shell overflow-x-hidden/);
  assert.match(authLayout, /auth-main overflow-x-hidden/);

  assert.match(authForm, /gridTemplateColumns:\s*"repeat\(2, minmax\(0, 1fr\)\)"/);
  assert.match(authForm, /auth-google-btn min-h-\[44px\]/);
  assert.match(authForm, /auth-social-secondary-btn min-h-\[44px\]/);
  assert.match(authForm, /auth-quick-demo-toggle min-h-\[44px\]/);

  assert.match(globalsCss, /\.auth-shell\s*\{[^}]*overflow-x:\s*hidden;/);
  assert.match(globalsCss, /\.auth-main\s*\{[^}]*min-width:\s*0;[\s\S]*?overflow-x:\s*hidden;/);
  assert.match(globalsCss, /\.auth-bottom\s*\{[^}]*width:\s*100%;[\s\S]*?min-width:\s*0;/);
  assert.match(globalsCss, /\.legal-links\s*\{[^}]*max-width:\s*100%;[\s\S]*?min-width:\s*0;/);
  assert.match(globalsCss, /\.auth-role-pill\s*\{[^}]*min-height:\s*40px;/);
  assert.match(globalsCss, /\.auth-google-btn\s*\{[^}]*min-height:\s*44px;/);
  assert.match(globalsCss, /\.auth-social-grid\s*\{[^}]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(globalsCss, /\.auth-social-secondary-btn\s*\{[^}]*min-height:\s*44px;/);
  assert.match(globalsCss, /\.auth-quick-demo-toggle\s*\{[^}]*min-height:\s*44px;/);
  assert.match(
    globalsCss,
    /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.auth-shell\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/,
  );
  assert.match(
    globalsCss,
    /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*\.auth-social-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);[\s\S]*\.legal-links\s*\{/,
  );
});

test("BUG-08: global CSS, shared primitives, and CSS modules enforce 16px mobile form inputs and >= 36px secondary buttons", () => {
  const globalsCss = readRepoFile("app/globals.css");
  const uiInput = readRepoFile("src/components/ui/input.tsx");
  const uiButton = readRepoFile("src/components/ui/button.tsx");

  assert.match(
    globalsCss,
    /@media\s*\(max-width:\s*767px\)\s*\{[^}]*font-size:\s*16px;/,
  );
  assert.match(
    globalsCss,
    /@media\s*\(max-width:\s*767px\)\s*\{[\s\S]*:where\([\s\S]*button:not\(\[data-compact-touch\]\)[\s\S]*min-height:\s*36px;/,
  );

  assert.match(uiInput, /text-base md:text-sm/);
  assert.match(uiButton, /min-h-\[36px\]/);

  const formCssModules = [
    "src/components/merchant/campaign-create.module.css",
    "src/components/merchant/campaign-list.module.css",
    "src/components/merchant/content-approval-list.module.css",
    "src/components/merchant/library.module.css",
    "src/components/merchant/product-create.module.css",
    "src/components/merchant/product-list.module.css",
    "src/components/merchant/video-generate-modal.module.css",
    "src/components/reseller/payout-modal.module.css",
    "src/components/reseller/tracking-link.module.css",
  ];

  for (const modPath of formCssModules) {
    const content = readRepoFile(modPath);
    assert.match(
      content,
      /@media\s*\(\s*max-width:\s*767px\s*\)\s*\{[^}]*font-size:\s*16px/,
      `Expected 16px mobile override in ${modPath}`,
    );
  }

  const buttonCssModules = [
    "src/components/merchant/campaign-list.module.css",
    "src/components/merchant/content-approval-list.module.css",
    "src/components/merchant/product-list.module.css",
    "src/components/reseller/payout-modal.module.css",
    "src/components/reseller/tracking-link.module.css",
    "src/components/reseller/wallet.module.css",
  ];

  for (const modPath of buttonCssModules) {
    const content = readRepoFile(modPath);
    assert.match(
      content,
      /min-height:\s*36px/,
      `Expected min-height: 36px on secondary button controls in ${modPath}`,
    );
  }

  const tailwindFormFiles = [
    "src/components/reseller/campaign-feed.tsx",
    "src/components/reseller/library-view.tsx",
    "src/components/reseller/tiktok-submission-form.tsx",
    "src/components/reseller/content-kit.tsx",
    "src/components/admin/admin-fraud-management.tsx",
    "src/components/admin/admin-partners-management.tsx",
    "src/components/admin/admin-payouts-management.tsx",
    "src/components/admin/admin-tiktok-test-links.tsx",
    "src/components/merchant/reseller-leaderboard-modal.tsx",
  ];

  for (const tsxPath of tailwindFormFiles) {
    const content = readRepoFile(tsxPath);
    assert.match(
      content,
      /text-base md:text-sm/,
      `Expected responsive text-base md:text-sm in ${tsxPath}`,
    );
  }
});

test("BUG-09: TrackingLinkModal closes only on direct backdrop click, never on interior click or drag-out", () => {
  const dialogTarget = {} as EventTarget;
  const childTarget = {} as EventTarget;

  assert.equal(
    shouldCloseOnBackdropClick({
      target: dialogTarget,
      currentTarget: dialogTarget,
      startedInsideBody: false,
    }),
    true,
  );
  assert.equal(
    shouldCloseOnBackdropClick({
      target: childTarget,
      currentTarget: dialogTarget,
      startedInsideBody: false,
    }),
    false,
  );
  assert.equal(
    shouldCloseOnBackdropClick({
      target: dialogTarget,
      currentTarget: dialogTarget,
      startedInsideBody: true,
    }),
    false,
  );
  assert.equal(
    shouldCloseOnBackdropClick({
      target: null,
      currentTarget: dialogTarget,
      startedInsideBody: false,
    }),
    false,
  );

  const trackingLinkTsx = readRepoFile("src/components/reseller/tracking-link.tsx");
  assert.match(trackingLinkTsx, /shouldCloseOnBackdropClick/);
  assert.match(trackingLinkTsx, /dialog\.current\?\.close\(\)/);
  assert.match(trackingLinkTsx, /onPointerDown=/);
  assert.match(trackingLinkTsx, /event\.stopPropagation\(\)/);
});
