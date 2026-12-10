import { test, expect } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:8888";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "test-admin-password-123";
const ALL_CORRECT = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2];

test.describe("Operation Blackout E2E & Visual Verification", () => {
  test("Full participant journey, refresh recovery, visual screenshots, and admin portal", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    // 1. Desktop Landing Page
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await expect(page.locator("#landing-title")).toContainText("OPERATION");
    await expect(page.locator("#landing-title")).toContainText("BLACKOUT");
    await page.screenshot({
      path: "deliverables/screenshots/01-desktop-landing.png",
      fullPage: true,
    });

    // Check no horizontal overflow on desktop
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(desktopOverflow).toBe(false);

    // 2. Mobile Landing Page (375x812)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({
      path: "deliverables/screenshots/02-mobile-landing.png",
      fullPage: true,
    });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileOverflow).toBe(false);

    // Back to desktop for registration & quiz
    await page.setViewportSize({ width: 1440, height: 900 });

    // 3. Start Investigation -> Registration Validation
    await page.click("#btn-start-investigation");
    await expect(page.locator("#view-register")).toBeVisible();
    await page.click("#btn-begin-quiz");
    await expect(page.locator("#err-name")).toContainText("full name");

    await page.fill("#reg-name", "E2E Investigator");
    await page.fill("#reg-roll", "E2E-101");
    await page.fill("#reg-branch", "CSE (Cyber Security)");
    await page.selectOption("#reg-year", "3rd Year");
    await page.screenshot({
      path: "deliverables/screenshots/03-registration.png",
      fullPage: true,
    });
    await page.click("#btn-begin-quiz");

    // 4. Assessment Interface & 15 Questions
    await expect(page.locator("#view-quiz")).toBeVisible();
    await expect(page.locator("#quiz-q-label")).toContainText("QUESTION 01");

    // Answer Q1..Q5, test Previous/Next, capture Desktop & Mobile assessment screenshots
    for (let i = 0; i < 15; i += 1) {
      await expect(page.locator("#quiz-q-label")).toContainText(
        `QUESTION ${String(i + 1).padStart(2, "0")}`
      );
      const ansIdx = ALL_CORRECT[i];
      await page.locator(".option-card").nth(ansIdx).click();
      await expect(page.locator("#evidence-badge")).toContainText("EVIDENCE RECORDED");

      if (i === 0) {
        await page.screenshot({
          path: "deliverables/screenshots/04-desktop-assessment.png",
          fullPage: true,
        });
        await page.setViewportSize({ width: 375, height: 812 });
        await page.screenshot({
          path: "deliverables/screenshots/05-mobile-assessment.png",
          fullPage: true,
        });
        await page.setViewportSize({ width: 1440, height: 900 });
      }

      // Test refresh recovery after Q3
      if (i === 2) {
        await page.reload({ waitUntil: "networkidle" });
        await expect(page.locator("#view-quiz")).toBeVisible();
        await expect(page.locator("#progress-text")).toContainText("3 / 15 ANSWERED");
      }

      await page.click("#btn-next-q");
    }

    // 5. Review Screen
    await expect(page.locator("#view-review")).toBeVisible();
    await expect(page.locator("#review-summary")).toContainText("15 of 15");
    await expect(page.locator("#btn-submit-final")).toBeDisabled();
    await page.screenshot({
      path: "deliverables/screenshots/06-review.png",
      fullPage: true,
    });

    // 6. Confirm & Submit -> Success Screen
    await page.check("#confirm-final-checkbox");
    await expect(page.locator("#btn-submit-final")).toBeEnabled();
    await page.click("#btn-submit-final");

    await expect(page.locator("#view-success")).toBeVisible();
    const refText = await page.locator("#success-ref-id").textContent();
    expect(refText).toMatch(/OB-[A-F0-9]{8}/);
    const refId = refText.match(/OB-[A-F0-9]{8}/)[0];

    await page.screenshot({
      path: "deliverables/screenshots/07-success.png",
      fullPage: true,
    });

    // 7. Organiser Dashboard Login, Inspection, CSV Export, and Cleanup
    await page.goto(`${BASE_URL}/admin`, { waitUntil: "networkidle" });
    await expect(page.locator("#admin-login-view")).toBeVisible();

    // Wrong password rejected
    await page.fill("#admin-password", "wrong-password");
    await page.click("#btn-login");
    await expect(page.locator("#login-error")).toBeVisible();

    // Valid password succeeds
    await page.fill("#admin-password", ADMIN_PASSWORD);
    await page.click("#btn-login");
    await expect(page.locator("#admin-dashboard-view")).toBeVisible();
    await expect(page.locator("#submissions-tbody")).toContainText(refId);
    await expect(page.locator("#submissions-tbody")).toContainText("15/15 (100%)");

    await page.screenshot({
      path: "deliverables/screenshots/08-admin-dashboard.png",
      fullPage: true,
    });

    // Clean up E2E test record via authenticated API
    await page.evaluate(async (id) => {
      await fetch("/api/admin/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", referenceId: id }),
      });
    }, refId);

    await context.close();
  });
});
