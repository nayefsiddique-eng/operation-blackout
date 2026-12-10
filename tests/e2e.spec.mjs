import { test, expect } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:8888";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "test-admin-password-123";
const ALL_CORRECT = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2];

test.describe("Operation Blackout Team Registration & Assessment E2E", () => {
  test("Full 3-member team registration, assessment, and admin portal on desktop & mobile", async ({
    browser,
  }) => {
    const uid = Date.now().toString(36);
    const teamName = `Cyber Phantoms ${uid}`;

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    // 1. Desktop & Mobile Landing Page
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await expect(page.locator("#landing-title")).toContainText("OPERATION");
    await expect(page.locator("#landing-title")).toContainText("BLACKOUT");
    await page.screenshot({
      path: "deliverables/screenshots/01-desktop-landing.png",
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    ).toBe(false);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({
      path: "deliverables/screenshots/02-mobile-landing.png",
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    ).toBe(false);

    // 2. Open Team Registration & verify mandatory notice + incomplete rejection
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.click("#btn-open-team-reg");
    await expect(page.locator("#view-register")).toBeVisible();
    await expect(page.locator("#team-mandatory-notice")).toContainText(
      "Each team must consist of exactly three members."
    );

    // Incomplete form rejected
    await page.fill("#reg-team-name", teamName);
    await page.click("#btn-check-team");
    await expect(page.locator("#team-availability-status")).toContainText("available");
    await page.click("#btn-register-team");
    await expect(page.locator("#team-reg-error")).toContainText(
      "Please provide the details of all three team members."
    );

    // Fill all 3 distinct members
    await page.fill("#m1-name", "Agent One");
    await page.fill("#m1-roll", `T-${uid}-1`);
    await page.fill("#m1-branch", "CSE");
    await page.selectOption("#m1-year", "3rd Year");

    await page.fill("#m2-name", "Agent Two");
    await page.fill("#m2-roll", `T-${uid}-2`);
    await page.fill("#m2-branch", "IT");
    await page.selectOption("#m2-year", "3rd Year");

    await page.fill("#m3-name", "Agent Three");
    await page.fill("#m3-roll", `T-${uid}-3`);
    await page.fill("#m3-branch", "ECE");
    await page.selectOption("#m3-year", "3rd Year");

    await page.screenshot({
      path: "deliverables/screenshots/03-registration.png",
      fullPage: true,
    });

    await page.click("#btn-register-team");

    // 3. Verify Team Registration Closed Confirmation
    await expect(page.locator("#view-team-success")).toBeVisible();
    await expect(page.locator("#team-success-message")).toContainText(
      "Your team has been successfully registered! Your registration is complete, and no further submissions are required."
    );
    const teamRegText = await page.locator("#team-success-reg-id").textContent();
    expect(teamRegText).toMatch(/OB-TEAM-[A-F0-9]{8}/);
    const teamRegId = teamRegText.match(/OB-TEAM-[A-F0-9]{8}/)[0];

    // Refreshing stays on closed confirmation (prevents accidental resubmission)
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("#view-team-success")).toBeVisible();

    // 4. Proceed to 15-Question Assessment
    await page.click("#btn-team-to-quiz");
    await expect(page.locator("#view-quiz")).toBeVisible();

    for (let i = 0; i < 15; i += 1) {
      await expect(page.locator("#quiz-q-label")).toContainText(
        `QUESTION ${String(i + 1).padStart(2, "0")}`
      );
      await page.locator(".option-card").nth(ALL_CORRECT[i]).click();
      await page.click("#btn-next-q");
    }

    await expect(page.locator("#view-review")).toBeVisible();
    await page.check("#confirm-final-checkbox");
    await page.click("#btn-submit-final");

    await expect(page.locator("#view-success")).toBeVisible();
    const refText = await page.locator("#success-ref-id").textContent();
    const subRefId = refText.match(/OB-[A-F0-9]{8}/)[0];

    // 5. Admin Dashboard shows Registered Team + Submission
    await page.goto(`${BASE_URL}/admin`, { waitUntil: "networkidle" });
    await page.fill("#admin-password", ADMIN_PASSWORD);
    await page.click("#btn-login");
    await expect(page.locator("#admin-dashboard-view")).toBeVisible();
    await expect(page.locator("#teams-tbody")).toContainText(teamRegId);
    await expect(page.locator("#teams-tbody")).toContainText(teamName);
    await expect(page.locator("#submissions-tbody")).toContainText(subRefId);

    await page.screenshot({
      path: "deliverables/screenshots/08-admin-dashboard.png",
      fullPage: true,
    });

    // Clean up E2E test records
    await page.evaluate(
      async ({ tId, sId }) => {
        await fetch("/api/admin/teams", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "delete", registrationId: tId }),
        });
        await fetch("/api/admin/submissions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "delete", referenceId: sId }),
        });
      },
      { tId: teamRegId, sId: subRefId }
    );

    await context.close();
  });
});
