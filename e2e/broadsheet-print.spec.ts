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

async function expectBroadsheetPagesFitWithoutClipping(page: Page, contextLabel: string) {
  const pageMetrics = await page.evaluate(() => {
    const pages = Array.from(
      document.querySelectorAll<HTMLElement>('[data-pdf-broadsheet-page="true"]'),
    );
    return pages.map((el, idx) => ({
      pageNumber: idx + 1,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
  });

  expect(pageMetrics.length).toBeGreaterThan(0);
  for (const m of pageMetrics) {
    expect(
      m.scrollWidth,
      `${contextLabel} page ${m.pageNumber}: scrollWidth (${m.scrollWidth}) > clientWidth (${m.clientWidth})`,
    ).toBeLessThanOrEqual(m.clientWidth + 2);
    expect(
      m.scrollHeight,
      `${contextLabel} page ${m.pageNumber}: scrollHeight (${m.scrollHeight}) > clientHeight (${m.clientHeight})`,
    ).toBeLessThanOrEqual(m.clientHeight + 2);
  }
}

const JHS_NINE_SUBJECTS = [
  "English Language",
  "Mathematics",
  "Integrated Science",
  "Social Studies",
  "Religious & Moral Education",
  "Computing",
  "Career Technology",
  "Creative Arts & Design",
  "Ghanaian Language",
];

function buildJhsBackupPayload(
  className: string,
  studentCount: number,
  options: { includePartialStudent?: boolean; baseScore?: number; idPrefix?: string } = {},
) {
  const prefix = options.idPrefix ?? className.toLowerCase().replace(/[^a-z0-9]/g, "");
  const baseScore = options.baseScore ?? 78;

  const students = Array.from({ length: studentCount }, (_, idx) => {
    const num = idx + 1;
    const target = Math.max(38, Math.min(96, baseScore - (idx % 18) + (idx % 3) * 4));
    const cls = Math.min(30, Math.round(target * 0.3));
    const exm = Math.max(1, target - cls);
    const isLastPartial = Boolean(options.includePartialStudent && idx === studentCount - 1);

    return {
      id: `${prefix}-stu-${num}`,
      name: `Student ${className} ${String(num).padStart(2, "0")}`,
      className,
      gender: idx % 2 === 0 ? "Female" : "Male",
      subjects: JHS_NINE_SUBJECTS.map((subName, subIdx) => ({
        id: `${prefix}-stu-${num}-sub-${subIdx}`,
        name: subName,
        classScore: isLastPartial && subIdx === JHS_NINE_SUBJECTS.length - 1 ? 18 : cls,
        examScore: isLastPartial && subIdx === JHS_NINE_SUBJECTS.length - 1 ? 0 : exm,
      })),
    };
  });

  return {
    version: "2.0",
    timestamp: new Date().toISOString(),
    settings: {
      schoolName: "Tema Model JHS",
      className,
      academicYear: "2025/2026",
      term: "First Term",
      level: "JHS",
      schoolType: "STANDARD",
      examType: "TERMLY",
      classScoreMax: 30,
      examScoreMax: 70,
      classTeacherName: "Mr. Boateng",
      headTeacherName: "Mrs. Mensah",
      defaultSubjects: JHS_NINE_SUBJECTS,
    },
    students,
  };
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    localStorage.setItem("repota_welcome_tour_v2", "true");
  });
});

test.describe("Print-Ready A4 Landscape Broadsheet (Batch 1C E2E)", () => {
  test("1. 22-student 9-subject class paginates cleanly with zero overflow in Screen, Dark, Mobile, @media print, and Desktop PDF download", async ({
    page,
  }, testInfo) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    const backupPath = testInfo.outputPath("jhs1a_22students.json");
    await fs.writeFile(
      backupPath,
      JSON.stringify(buildJhsBackupPayload("JHS 1A", 22, { includePartialStudent: true })),
      "utf-8",
    );

    await page.goto("/settings/security");
    await expect(page.getByRole("heading", { name: "Security & Privacy" })).toBeVisible({
      timeout: 10000,
    });

    const fileInput = page.locator('input[type="file"][accept*=".repota"]');
    await fileInput.setInputFiles(backupPath);
    const confirmImportBtn = page.getByRole("button", { name: /^Replace Current Class$/i });
    await expect(confirmImportBtn).toBeVisible({ timeout: 10000 });
    await confirmImportBtn.click();
    await expect(page.getByRole("heading", { name: "Import Class Backup" })).toBeHidden({
      timeout: 10000,
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Student Records" })).toBeVisible({
      timeout: 10000,
    });

    await page.getByRole("button", { name: /Class Tools/i }).click();
    await page.getByRole("menuitem", { name: /Print Broadsheet/i }).click();

    await expect(page).toHaveURL(/\/print-broadsheet/);
    await expect(page.getByRole("heading", { name: "Broadsheet Preview" })).toBeVisible({
      timeout: 10000,
    });

    // 22 students in compact density (9 subjects) MUST split onto 2 pages so signature block never clips
    const pages = page.locator('[data-pdf-broadsheet-page="true"]');
    await expect(pages).toHaveCount(2);

    await expectNoHorizontalOverflow(page, "Desktop Light /print-broadsheet");
    await expectBroadsheetPagesFitWithoutClipping(page, "Desktop Light Screen");

    // Check Dark Mode still keeps paper surface light and zero overflow
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expectNoHorizontalOverflow(page, "Desktop Dark /print-broadsheet");
    await expectBroadsheetPagesFitWithoutClipping(page, "Desktop Dark Screen");
    await page.evaluate(() => document.documentElement.classList.remove("dark"));

    // Toggle Rank by Aggregate and B&W Ink Mode
    await page.getByLabel(/Rank by Aggregate/i).click();
    await expect(page.getByText(/Ranked by Aggregate \(lowest first\)/i).first()).toBeVisible();
    await page.getByRole("button", { name: /B&W/i }).click();
    await expect(page.getByRole("button", { name: /B&W/i })).toHaveAttribute("aria-pressed", "true");

    // Real Chromium @media print layout verification
    await page.emulateMedia({ media: "print" });
    await expect(page.getByTestId("broadsheet-sticky-toolbar")).toBeHidden();
    const hasLandscapeClass = await page.evaluate(() =>
      document.documentElement.classList.contains("broadsheet-landscape-print"),
    );
    expect(hasLandscapeClass).toBe(true);
    await expectBroadsheetPagesFitWithoutClipping(page, "Chromium @media print");

    await page.emulateMedia({ media: "screen" });

    // Mobile viewport check
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalOverflow(page, "Mobile Light /print-broadsheet");

    // Back to Desktop viewport and verify Save PDF downloads directly
    await page.setViewportSize({ width: 1280, height: 800 });
    const pdfDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /^Save PDF$/i }).click();
    const pdfDownload = await pdfDownloadPromise;
    expect(pdfDownload.suggestedFilename()).toMatch(/-broadsheet\.pdf$/i);

    expect(errors).toEqual([]);
  });

  test("2. /combine -> Print Combined Broadsheet -> Back to Combine Classes preserves uploaded streams in memory", async ({
    page,
  }, testInfo) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    const streamAPath = testInfo.outputPath("jhs1a.json");
    const streamBPath = testInfo.outputPath("jhs1b.json");
    await fs.writeFile(
      streamAPath,
      JSON.stringify(buildJhsBackupPayload("JHS 1A", 5, { baseScore: 84, idPrefix: "1a" })),
      "utf-8",
    );
    await fs.writeFile(
      streamBPath,
      JSON.stringify(buildJhsBackupPayload("JHS 1B", 5, { baseScore: 88, idPrefix: "1b" })),
      "utf-8",
    );

    await page.goto("/combine");
    await expect(page.getByRole("heading", { name: "Combine Parallel Classes" })).toBeVisible({
      timeout: 10000,
    });

    await page
      .getByLabel("Upload .repota or JSON backup files")
      .setInputFiles([streamAPath, streamBPath]);

    await expect(page.getByText("Student JHS 1B 01").first()).toBeVisible({ timeout: 10000 });

    await page.getByRole("button", { name: /Print Combined Broadsheet/i }).click();
    await expect(page).toHaveURL(/\/print-broadsheet/);
    await expect(page.getByText("COMBINED LEVEL BROADSHEET")).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Examination Officer")).toBeVisible();
    await expectBroadsheetPagesFitWithoutClipping(page, "Combined Broadsheet");

    // Return via Back to Combine Classes -> streams must still be loaded
    await page.getByRole("link", { name: /Back to Combine Classes/i }).click();
    await expect(page).toHaveURL(/\/combine/);
    await expect(page.getByText("Student JHS 1A 01").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Student JHS 1B 01").first()).toBeVisible({ timeout: 10000 });

    expect(errors).toEqual([]);
  });
});
