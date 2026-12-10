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

const PRIMARY_SUBJECTS = [
  "English Language",
  "Mathematics",
  "Science",
  "Our World Our People",
  "History",
  "RME",
  "Creative Arts",
  "Computing",
  "Ghanaian Language",
];

async function addStudentAndScore(
  page: Page,
  fullName: string,
  gender: "Male" | "Female",
  classScore: string,
  examScore: string,
) {
  const firstAddBtn = page.getByRole("button", { name: "Add your first student" });
  const addNewBtn = page.getByRole("button", { name: "Add new student" });
  await expect(firstAddBtn.or(addNewBtn)).toBeVisible({ timeout: 10000 });

  if (await firstAddBtn.isVisible()) {
    await firstAddBtn.click();
  } else {
    await addNewBtn.click();
  }

  await page.getByLabel("Full Name").fill(fullName);
  await page.getByRole("button", { name: gender, exact: true }).click();
  await page.getByRole("button", { name: "Save Student" }).click();

  const studentTrigger = page.getByRole("table").getByText(fullName).first();
  await expect(studentTrigger).toBeVisible({ timeout: 5000 });

  await studentTrigger.click();
  await expect(page.getByLabel("Mathematics Class Score")).toBeVisible();
  for (const subject of PRIMARY_SUBJECTS) {
    await page.getByLabel(`${subject} Class Score`).fill(classScore);
    await page.getByLabel(`${subject} Exam Score`).fill(examScore);
  }
  await page.getByRole("button", { name: "Close modal" }).click();
  await expect(page.getByText(/Saved just now/i).first()).toBeVisible({ timeout: 5000 });
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    localStorage.setItem("repota_welcome_tour_v2", "true");
  });
});

test.describe("Analytics Cross-Term Compare Tab (E2E)", () => {
  test("1. hides filters & single-class Export CSV on Compare, resets header subtitle, and renders cleanly on Desktop & Mobile (Light & Dark)", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    await addStudentAndScore(page, "Ama Compare", "Female", "24", "56");
    await addStudentAndScore(page, "Kofi Compare", "Male", "20", "45");

    await page.goto("/analytics");
    await expect(page.getByRole("heading", { name: "Advanced Analytics" })).toBeVisible({
      timeout: 10000,
    });

    // Apply Female filter on Overview -> "1 of 2 students"
    await page.getByLabel("Gender").selectOption("Female");
    await expect(page.getByText(/1 of 2 students/i)).toBeVisible();
    await expect(page.getByTitle("Export analytics data as CSV")).toBeVisible();

    // Switch to Compare tab -> full-class subtitle, FilterPanel & single-class Export CSV hidden
    await page.getByRole("tab", { name: /Compare/i }).click();
    await expect(page.getByText(/2 students \(full class comparison\)/i)).toBeVisible();
    await expect(page.getByLabel("Gender")).toHaveCount(0);
    await expect(page.getByTitle("Export analytics data as CSV")).toHaveCount(0);
    await expect(
      page.getByText(/Drop a baseline \.repota or JSON backup file here/i),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page, "Desktop Light /analytics Compare");

    // Mobile Light & Dark check + 4-item bottom dock
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalOverflow(page, "Mobile Light /analytics Compare");

    const mobileBar = page.getByLabel("Mobile bottom navigation");
    await expect(mobileBar).toBeVisible();
    await expect(mobileBar.getByRole("link")).toHaveCount(4);

    await page.getByRole("button", { name: /Switch to dark theme/i }).click();
    await expectNoHorizontalOverflow(page, "Mobile Dark /analytics Compare");

    expect(errors).toEqual([]);
  });

  test("2. real .repota export -> update scores & add student -> Compare upload -> Longitudinal/Aggregate & CSV download", async ({
    page,
  }, testInfo) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    await addStudentAndScore(page, "Ama Baseline", "Female", "25", "60");
    await addStudentAndScore(page, "Kofi Baseline", "Male", "20", "50");

    // Export real app-sealed .repota baseline
    await page.goto("/settings/security");
    await expect(page.getByRole("heading", { name: "Security & Privacy" })).toBeVisible({
      timeout: 10000,
    });

    const repotaDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save Class File" }).click();
    const repotaDownload = await repotaDownloadPromise;
    const repotaPath = testInfo.outputPath(repotaDownload.suggestedFilename());
    await repotaDownload.saveAs(repotaPath);

    // Mutate current class: boost Ama Baseline's Mathematics score and add a new student
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Student Records" })).toBeVisible({
      timeout: 10000,
    });
    await page.getByRole("table").getByText("Ama Baseline").first().click();
    await page.getByLabel("Mathematics Class Score").fill("42");
    await page.getByLabel("Mathematics Exam Score").fill("90");
    await page.getByRole("button", { name: "Close modal" }).click();
    await expect(page.getByText(/Saved just now/i).first()).toBeVisible({ timeout: 5000 });

    await addStudentAndScore(page, "Akua New", "Female", "30", "70");

    // Open Analytics -> Compare and upload the exported .repota baseline
    await page.goto("/analytics");
    await page.getByRole("tab", { name: /Compare/i }).click();
    await page
      .getByLabel("Upload baseline .repota or JSON backup file")
      .setInputFiles(repotaPath);

    await expect(page.getByText(/Longitudinal Cohort Tracking/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Subject Score Change/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /Most Improved \(1\)/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Declining \/ At-Risk \(1\)/i })).toBeVisible();
    await expect(page.getByRole("table").getByText("Ama Baseline")).toBeVisible();
    await expect(page.getByRole("table").getByText("Kofi Baseline")).toBeVisible();

    // Expand collapsible New / Left panel and verify Akua New is listed
    await page.getByRole("button", { name: /New \/ Left & Manual Pairing/i }).click();
    await expect(page.getByText("New in Current (1)", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Akua New/i })).toBeVisible();

    // Toggle Aggregate mode and back to Longitudinal
    await page.getByRole("button", { name: /Class \/ YoY Aggregate/i }).click();
    await expect(page.getByText(/Longitudinal Cohort Tracking/i)).toHaveCount(0);
    await page.getByRole("button", { name: /Longitudinal \(Same Cohort\)/i }).click();
    await expect(page.getByText(/Longitudinal Cohort Tracking/i)).toBeVisible();

    await expectNoHorizontalOverflow(page, "Desktop Compare loaded");
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalOverflow(page, "Mobile Compare loaded");

    // Export Comparison CSV and inspect downloaded file
    const csvDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export Comparison CSV/i }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toMatch(/^Comparison_.*\.csv$/);
    const csvPath = testInfo.outputPath(csvDownload.suggestedFilename());
    await csvDownload.saveAs(csvPath);

    const csvText = await fs.readFile(csvPath, "utf-8");
    expect(csvText).toContain("Summary Metrics");
    expect(csvText).toContain("Subject Performance");
    expect(csvText).toContain("Student Longitudinal Comparison");
    expect(csvText).toContain("Ama Baseline");

    expect(errors).toEqual([]);
  });
});
