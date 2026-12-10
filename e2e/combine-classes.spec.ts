import fs from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

async function expectNoHorizontalOverflow(page: Page, contextLabel: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    dims.scrollWidth,
    `${contextLabel}: scrollWidth (${dims.scrollWidth}) exceeded clientWidth (${dims.clientWidth})`,
  ).toBeLessThanOrEqual(dims.clientWidth + 1);
}

async function addStudentAndScore(page: Page, fullName: string, isMobile = false) {
  const firstAddBtn = page.getByRole("button", { name: "Add your first student" });
  const addNewBtn = page.getByRole("button", { name: "Add new student" });
  await expect(firstAddBtn.or(addNewBtn)).toBeVisible({ timeout: 10000 });

  if (await firstAddBtn.isVisible()) {
    await firstAddBtn.click();
  } else {
    await addNewBtn.click();
  }

  await page.getByLabel("Full Name").fill(fullName);
  await page.getByRole("button", { name: "Save Student" }).click();

  const studentTrigger = isMobile
    ? page.getByText(fullName).first()
    : page.getByRole("table").getByText(fullName).first();
  await expect(studentTrigger).toBeVisible({ timeout: 5000 });

  await studentTrigger.click();
  const mathClassInput = page.getByLabel("Mathematics Class Score");
  const mathExamInput = page.getByLabel("Mathematics Exam Score");
  await expect(mathClassInput).toBeVisible();
  await mathClassInput.fill("25");
  await mathExamInput.fill("60");
  await page.getByRole("button", { name: "Close modal" }).click();
  await expect(page.getByText(/Saved just now/i).first()).toBeVisible({ timeout: 5000 });
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    localStorage.setItem("repota_welcome_tour_v2", "true");
  });
});

test.describe("Combine Parallel Classes & Level Subject Cleanup (E2E)", () => {
  test("1. renders /combine on Desktop & Mobile (Light & Dark) with zero overflow, 4-tab bottom dock, and Back to Home link", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await addStudentAndScore(page, "Ama Layout");

    await page.goto("/combine");
    await expect(page.getByRole("heading", { name: "Combine Parallel Classes" })).toBeVisible({
      timeout: 10000,
    });
    await expectNoHorizontalOverflow(page, "Desktop Light /combine");

    // Mobile viewport Light & Dark check
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalOverflow(page, "Mobile Light /combine");

    const mobileBar = page.getByLabel("Mobile bottom navigation");
    await expect(mobileBar).toBeVisible();
    await expect(mobileBar.getByRole("link")).toHaveCount(4);

    // Switch to dark mode via mobile PageHeader theme button
    await page.getByRole("button", { name: /Switch to dark theme/i }).click();
    await expectNoHorizontalOverflow(page, "Mobile Dark /combine");

    // Back to Home navigates cleanly to /
    await page.getByRole("link", { name: /Back to Home/i }).click();
    await expect(page.getByRole("heading", { name: "Student Records" })).toBeVisible({
      timeout: 5000,
    });

    expect(errors).toEqual([]);
  });

  test("2. switching PRIMARY -> JHS removes old Primary subjects from students and /combine while keeping shared scores", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await addStudentAndScore(page, "Kofi LevelUp");

    await page.goto("/settings/academic");
    await expect(page.getByRole("heading", { name: "Academic Session" })).toBeVisible({
      timeout: 10000,
    });

    await page.getByRole("button", { name: "JHS", exact: true }).click();
    await expect(page.getByText(/sets the class name to "JHS 1"/i)).toBeVisible();
    await expect(page.getByText(/updates all 1 existing student/i)).toBeVisible();
    await page.getByRole("button", { name: "Yes, Change Level" }).click();

    await expect(page.getByText("Update Class Name Everywhere?")).toHaveCount(0);
    await expect(page.getByLabel("Class Name")).toHaveValue("JHS 1");

    // Wait for debounced settings save, then verify /combine shows JHS subjects and no History/Creative Arts
    await expect(page.getByText(/Saved just now/i).first()).toBeVisible({ timeout: 5000 });

    await page.goto("/combine");
    await expect(page.getByRole("heading", { name: "Combine Parallel Classes" })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText("Social Studies").first()).toBeVisible();
    await expect(page.getByText("Career Technology").first()).toBeVisible();
    await expect(page.getByText(/^History$/)).toHaveCount(0);
    await expect(page.getByText(/^Creative Arts$/)).toHaveCount(0);

    // Return to Home and verify className updated to JHS 1 while Mathematics score stayed intact
    await page.getByRole("link", { name: /Back to Home/i }).click();
    const kofiRow = page.getByRole("table").locator("tr", { hasText: "Kofi LevelUp" }).first();
    await expect(kofiRow).toContainText("JHS 1");
    await kofiRow.getByText("Kofi LevelUp").click();
    await expect(page.getByLabel("Mathematics Class Score")).toHaveValue("25");
    await expect(page.getByLabel("Mathematics Exam Score")).toHaveValue("60");

    expect(errors).toEqual([]);
  });

  test("3. real .repota export -> upload in /combine -> duplicate check -> Summary CSV download", async ({
    page,
  }, testInfo) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await addStudentAndScore(page, "Abena Backup");

    await page.goto("/settings/security");
    await expect(page.getByRole("heading", { name: "Security & Privacy" })).toBeVisible({
      timeout: 10000,
    });

    const repotaDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save Class File" }).click();
    const repotaDownload = await repotaDownloadPromise;
    const repotaPath = testInfo.outputPath(repotaDownload.suggestedFilename());
    await repotaDownload.saveAs(repotaPath);

    // Build a second modified backup (different student + stream name) by copying? No, upload the exported .repota
    // alongside the workspace stream to test real app-sealed .repota decryption + Tier-1 duplicate check + CSV export
    await page.goto("/combine");
    await expect(page.getByRole("heading", { name: "Combine Parallel Classes" })).toBeVisible({
      timeout: 10000,
    });

    const rawBytes = await fs.readFile(repotaPath);
    expect(rawBytes.length).toBeGreaterThan(20);

    await page.getByLabel("Upload .repota or JSON backup files").setInputFiles(repotaPath);

    // Tier-1 exact duplicate detected between workspace and uploaded backup
    await expect(page.getByText(/Duplicate Check \(1\)/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Exact Duplicate")).toBeVisible();

    // Summary CSV download succeeds cleanly
    const csvDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export Summary CSV/i }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/);
    const csvPath = testInfo.outputPath(csvDownload.suggestedFilename());
    await csvDownload.saveAs(csvPath);
    const csvText = await fs.readFile(csvPath, "utf-8");
    expect(csvText).toContain('"Overall Pos","Class","Class Pos","Name"');
    expect(csvText).toContain("Abena Backup");

    expect(errors).toEqual([]);
  });

  test("4. editing Class Name in Settings auto-syncs students without modal, supports Undo, and persists across reload", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await addStudentAndScore(page, "Kwame Rename");

    await page.goto("/settings/academic");
    await expect(page.getByRole("heading", { name: "Academic Session" })).toBeVisible({
      timeout: 10000,
    });

    const classNameInput = page.getByLabel("Class Name");
    await classNameInput.fill("Class 1A");
    await classNameInput.press("Enter");

    await expect(page.getByText("Update Class Name Everywhere?")).toHaveCount(0);
    await expect(page.getByText('Renamed class to "Class 1A" for 1 student')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByText(/Saved just now/i).first()).toBeVisible({ timeout: 5000 });

    // Empty class name on blur reverts and warns
    await classNameInput.fill("   ");
    await classNameInput.blur();
    await expect(classNameInput).toHaveValue("Class 1A");
    await expect(page.getByText("Class name cannot be empty")).toBeVisible({ timeout: 5000 });

    // Rename Class 1A -> Class 1B then click Undo on toast -> restores Class 1A
    await classNameInput.fill("Class 1B");
    await classNameInput.press("Enter");
    await expect(page.getByText('Renamed class to "Class 1B" for 1 student')).toBeVisible({
      timeout: 5000,
    });
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(classNameInput).toHaveValue("Class 1A");
    await expect(page.getByText('Restored class name to "Class 1A"')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByText(/Saved just now/i).first()).toBeVisible({ timeout: 5000 });

    // Reload and verify Class 1A persisted for both Settings and student table
    await page.reload();
    await expect(page.getByLabel("Class Name")).toHaveValue("Class 1A", { timeout: 10000 });
    await page.goto("/");
    await expect(
      page.getByRole("table").locator("tr", { hasText: "Kwame Rename" }).first(),
    ).toContainText("Class 1A", { timeout: 10000 });

    expect(errors).toEqual([]);
  });
});
