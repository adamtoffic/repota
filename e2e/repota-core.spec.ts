import { expect, test, type Page } from "@playwright/test";

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

function visibleStudentLocator(page: Page, fullName: string, isMobile = false) {
  return isMobile
    ? page.getByText(fullName).first()
    : page.getByRole("table").getByText(fullName).first();
}

async function addStudentOnDashboard(page: Page, fullName: string, isMobile = false) {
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
  await expect(visibleStudentLocator(page, fullName, isMobile)).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    localStorage.setItem("repota_welcome_tour_v2", "true");
  });
});

test.describe("Repota Real-Browser Core Flows", () => {
  test("1. cold start -> real IndexedDB persistence -> lossless raw exam score survives reload", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.goto("/");

    await addStudentOnDashboard(page, "Kwame Persist");

    // Open ScoreEntryModal and enter class score + odd raw exam score (73)
    await visibleStudentLocator(page, "Kwame Persist").click();
    const classInput = page.locator('input[aria-label$="Class Score"]').first();
    const examInput = page.locator('input[aria-label$="Exam Score"]').first();
    await expect(classInput).toBeVisible();

    await classInput.fill("31");
    await examInput.fill("73");
    await page.getByRole("button", { name: "Close modal" }).click();

    // Wait for debounced IndexedDB persistence to complete before reloading
    await expect(page.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });

    await page.reload();
    await expect(visibleStudentLocator(page, "Kwame Persist")).toBeVisible();

    await visibleStudentLocator(page, "Kwame Persist").click();
    await expect(page.locator('input[aria-label$="Class Score"]').first()).toHaveValue("31");
    await expect(page.locator('input[aria-label$="Exam Score"]').first()).toHaveValue("73");

    expect(errors).toEqual([]);
  });

  test("2. mobile viewport SBA markbook mounts only mobile inputs and persists across reload", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    await addStudentOnDashboard(page, "Ama Mobile", true);
    await expect(page.locator("header").getByTitle(/Saved just now/i)).toBeVisible({
      timeout: 5000,
    });

    await page.goto("/sba");

    // Wait for lazy SbaPage/SettingsFormLayout chunks, then apply GES preset if not yet initialized
    const presetBtn = page.getByRole("button", { name: /Use Preset/i }).first();
    const mobileInput = page
      .locator('input[aria-label*="Ama Mobile"][aria-label$="Score (Mobile)"]')
      .first();
    await expect(presetBtn.or(mobileInput)).toBeVisible({ timeout: 10000 });
    if (await presetBtn.isVisible()) {
      await presetBtn.click();
    }

    await expect(mobileInput).toBeVisible({ timeout: 10000 });
    await expect(page.locator('input[aria-label^="Ama Mobile "][aria-label$=" Score"]')).toHaveCount(
      0,
    );

    await mobileInput.fill("14");
    await mobileInput.blur();
    await page.waitForTimeout(900);

    await page.reload();
    const reloadedMobileInput = page
      .locator('input[aria-label*="Ama Mobile"][aria-label$="Score (Mobile)"]')
      .first();
    await expect(reloadedMobileInput).toBeVisible({ timeout: 10000 });
    await expect(reloadedMobileInput).toHaveValue("14");
    await expect(page.locator('input[aria-label^="Ama Mobile "][aria-label$=" Score"]')).toHaveCount(
      0,
    );

    expect(errors).toEqual([]);
  });

  test("3. immediate .repota export flushes edits -> clear students -> re-import restores data", async ({
    page,
  }, testInfo) => {
    const errors = attachErrorCollector(page);
    await page.goto("/");

    await addStudentOnDashboard(page, "Esi Backup");
    await visibleStudentLocator(page, "Esi Backup").click();
    const examInput = page.locator('input[aria-label$="Exam Score"]').first();
    await expect(examInput).toBeVisible();
    await examInput.fill("81");
    await page.getByRole("button", { name: "Close modal" }).click();

    // Navigate via SPA link within <500ms debounce and immediately trigger export
    await page.getByLabel("Sidebar navigation").getByRole("link", { name: /Settings/i }).click();
    await page.getByRole("link", { name: /Security & Backup/i }).first().click();
    await expect(page.getByRole("button", { name: "Save Class File" })).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save Class File" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.repota$/i);

    const backupPath = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(backupPath);

    // Clear all students, then restore from the downloaded .repota file
    await page.getByRole("button", { name: /Remove All Students \(1\)/i }).click();
    await page.getByRole("button", { name: "Yes, Remove All Students" }).click();
    await expect(page.getByRole("button", { name: "Remove All Students" })).toBeDisabled();

    const fileInput = page.locator('input[type="file"][accept*=".repota"]');
    await fileInput.setInputFiles(backupPath);

    const confirmImportBtn = page.getByRole("button", { name: /^Replace Current Class$/i });
    await expect(confirmImportBtn).toBeVisible({ timeout: 10000 });
    await confirmImportBtn.click();
    await expect(page.getByRole("heading", { name: "Import Class Backup" })).toBeHidden({
      timeout: 10000,
    });

    await page.goto("/");
    await expect(visibleStudentLocator(page, "Esi Backup")).toBeVisible();
    await visibleStudentLocator(page, "Esi Backup").click();
    await expect(page.locator('input[aria-label$="Exam Score"]').first()).toHaveValue("81");

    expect(errors).toEqual([]);
  });

  test("4. two-tab real BroadcastChannel sync propagates new student to second tab without reload", async ({
    context,
  }) => {
    const page1 = await context.newPage();
    const page2 = await context.newPage();
    const errors1 = attachErrorCollector(page1);
    const errors2 = attachErrorCollector(page2);

    await page1.goto("/");
    await page2.goto("/");
    await expect(page2.getByRole("button", { name: "Add your first student" })).toBeVisible();

    await addStudentOnDashboard(page1, "Kofi MultiTab");
    await expect(page1.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });

    await expect(visibleStudentLocator(page2, "Kofi MultiTab")).toBeVisible({ timeout: 5000 });

    expect(errors1).toEqual([]);
    expect(errors2).toEqual([]);
  });

  test("5. /print renders report card cleanly outside AppShell navigation chrome", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.goto("/");

    await addStudentOnDashboard(page, "Yaw Print");
    await expect(page.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });

    await page.goto("/print");
    await expect(page.getByText("Yaw Print").first()).toBeVisible();
    await expect(page.getByLabel("Mobile bottom navigation")).toHaveCount(0);
    await expect(page.getByLabel("Sidebar navigation")).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test("6. lazy /analytics route loads cleanly and switches across all four tabs", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.goto("/");

    await addStudentOnDashboard(page, "Abena Analytics");
    await visibleStudentLocator(page, "Abena Analytics").click();
    await page.locator('input[aria-label$="Class Score"]').first().fill("35");
    await page.locator('input[aria-label$="Exam Score"]').first().fill("78");
    await page.getByRole("button", { name: "Close modal" }).click();
    await expect(page.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });

    await page.getByLabel("Sidebar navigation").getByRole("link", { name: /Analytics/i }).click();
    await expect(page.getByRole("tab", { name: /^Overview$/i })).toBeVisible({ timeout: 10000 });

    await page.getByRole("tab", { name: /^Subjects$/i }).click();
    await page.getByRole("tab", { name: /^Demographics$/i }).click();
    await page.getByRole("tab", { name: /^AI Insights$/i }).click();
    await expect(page.getByRole("tab", { name: /^AI Insights$/i })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("7. full-workspace .repota v2 export -> delete class -> atomic workspace restore restores all classes", async ({
    page,
  }, testInfo) => {
    const errors = attachErrorCollector(page);
    await page.goto("/");

    // Seed Default Class
    await addStudentOnDashboard(page, "Ama StreamA");
    await expect(page.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });

    // Create a second class ("JHS 1B") via ClassSwitcher -> New Class
    await page.getByRole("button", { name: /Switch class, current class/i }).click();
    await page.getByRole("button", { name: "New Class" }).click();
    await page.getByLabel("Class Name").fill("JHS 1B");
    await page.getByRole("button", { name: "Create Class" }).click();
    await expect(
      page.getByRole("button", { name: /Switch class, current class JHS 1B/i }),
    ).toBeVisible({ timeout: 10000 });

    await addStudentOnDashboard(page, "Kofi StreamB");
    await expect(page.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });

    // Export Entire Workspace (.repota)
    await page.getByLabel("Sidebar navigation").getByRole("link", { name: /Settings/i }).click();
    await page.getByRole("link", { name: /Security & Backup/i }).first().click();
    await page.getByRole("radio", { name: /Entire Workspace/i }).click();
    await expect(
      page.getByRole("checkbox", { name: /Include student photos \(est\./i }),
    ).toBeVisible({ timeout: 5000 });

    const saveWorkspaceBtn = page.getByRole("button", { name: "Save Workspace File" });
    await expect(saveWorkspaceBtn).toBeEnabled({ timeout: 5000 });
    const downloadPromise = page.waitForEvent("download");
    await saveWorkspaceBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/Workspace_2Classes_.*\.repota$/i);

    const wsBackupPath = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(wsBackupPath);

    // Delete JHS 1B so only 1 class remains
    await page.getByRole("button", { name: /Switch class, current class JHS 1B/i }).click();
    await page.getByRole("button", { name: "Manage Classes" }).click();
    await page.getByRole("button", { name: "Delete JHS 1B" }).click();
    await page.getByRole("button", { name: "Delete Class" }).click();
    await expect(page.getByText(/1 class in this workspace/i)).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Done" }).click();

    // Restore Entire Workspace from the downloaded .repota v2 file
    const fileInput = page.locator('input[type="file"][accept*=".repota"]');
    await fileInput.setInputFiles(wsBackupPath);
    await expect(page.getByRole("heading", { name: "Restore Entire Workspace?" })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText(/2 classes · 2 students/i)).toBeVisible();
    await page.getByRole("button", { name: "Replace Entire Workspace" }).click();

    // Post-restore reload brings back JHS 1B (active) and Default Class
    await expect(
      page.getByRole("button", { name: /Switch class, current class JHS 1B/i }),
    ).toBeVisible({ timeout: 15000 });

    await page.getByLabel("Sidebar navigation").getByRole("link", { name: /^Home$/i }).click();
    await expect(visibleStudentLocator(page, "Kofi StreamB")).toBeVisible({ timeout: 10000 });

    await page.getByRole("button", { name: /Switch class, current class JHS 1B/i }).click();
    await page.getByRole("option", { name: /Default Class/i }).click();
    await expect(visibleStudentLocator(page, "Ama StreamA")).toBeVisible({ timeout: 10000 });

    expect(errors).toEqual([]);
  });

  test("8. Batch 3A Multi-Class Demo -> Level Group Analytics -> Combined Broadsheet -> Clear Demo", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.goto("/");

    const multiDemoBtn = page.getByRole("button", {
      name: /Try Multi-Class Demo JHS 1A to 1C/i,
    });
    await expect(multiDemoBtn).toBeVisible({ timeout: 10000 });
    await multiDemoBtn.click();

    await expect(page.getByRole("button", { name: /JHS 1 · 3 streams/i })).toBeVisible({
      timeout: 10000,
    });
    await expect(visibleStudentLocator(page, "Kwame Mensah")).toBeVisible({ timeout: 10000 });

    // One-click Combined CSV export from Dashboard Level Group bar
    const csvDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Combined CSV" }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toMatch(/^JHS_1_Combined_Broadsheet_.*\.csv$/);

    // Navigate to Analytics and switch to Level Group scope
    await page.getByLabel("Sidebar navigation").getByRole("link", { name: /^Analytics$/i }).click();
    const levelScopeBtn = page.getByRole("button", {
      name: /Level Group: All JHS 1 \(A, B, C\)/i,
    });
    await expect(levelScopeBtn).toBeVisible({ timeout: 10000 });
    await levelScopeBtn.click();

    await expect(page.getByText("Stream-vs-Stream Breakdown")).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Subject Comparison Table")).toBeVisible();
    await expect(page.getByText("Overall Top 10")).toBeVisible();

    const aggregateToggle = page.getByLabel(/Rank by Aggregate \(lowest first\)/i);
    await aggregateToggle.click();
    await expect(page.getByText("Ranked by Aggregate")).toBeVisible();

    // Open Combined Landscape Broadsheet and verify Back to Analytics link
    await page.getByRole("button", { name: "Print Combined Broadsheet" }).click();
    await expect(page).toHaveURL(/\/print-broadsheet\?source=combined/);
    const backToAnalyticsLink = page.getByRole("link", { name: "Back to Analytics" });
    await expect(backToAnalyticsLink).toBeVisible({ timeout: 10000 });
    await backToAnalyticsLink.click();

    // Return to Home and clear all demo data cleanly
    await page.getByLabel("Sidebar navigation").getByRole("link", { name: /^Home$/i }).click();
    await page.getByRole("button", { name: "Clear all demo data" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Clear All Demo Data" }).click();

    await expect(page.getByRole("button", { name: "Add your first student" })).toBeVisible({
      timeout: 10000,
    });
    expect(errors).toEqual([]);
  });

  test("9. Batch 3B Multi-Class Demo -> PrintPreview Rank Display (Class / Both / Level + subject Pos.) -> single-A4 & mobile wrap", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.goto("/");

    const multiDemoBtn = page.getByRole("button", {
      name: /Try Multi-Class Demo JHS 1A to 1C/i,
    });
    await expect(multiDemoBtn).toBeVisible({ timeout: 10000 });
    await multiDemoBtn.click();

    await expect(page.getByRole("button", { name: /JHS 1 · 3 streams/i })).toBeVisible({
      timeout: 10000,
    });

    await page.getByRole("link", { name: /Print Reports/i }).click();
    await expect(page).toHaveURL(/\/print/);

    const rankGroup = page.getByRole("group", { name: "Rank display" });
    await expect(rankGroup).toBeVisible({ timeout: 10000 });
    await expect(rankGroup.getByRole("button", { name: "Class" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Default Class scope: no (JHS 1) label, Roll is 10
    await expect(page.locator(".report-page").first()).not.toContainText("in JHS 1");

    // Switch to Both: verifies Roll "10 (30 in JHS 1)", Position "(... in JHS 1)", and single-A4 fit
    await rankGroup.getByRole("button", { name: "Both" }).click();
    await expect(page.locator(".report-page").first()).toContainText("10 (30 in JHS 1)", {
      timeout: 10000,
    });
    await expect(page.locator(".report-page").first()).toContainText(/in JHS 1/);

    const subjectPosCheckbox = page.getByRole("checkbox", {
      name: /Use level-wide rank in subject Pos\. column/i,
    });
    await expect(subjectPosCheckbox).toBeVisible();
    await subjectPosCheckbox.click();

    const bothMaxHeight = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".report-page")).reduce(
        (max, el) => Math.max(max, el.scrollHeight),
        0,
      ),
    );
    expect(bothMaxHeight).toBeLessThanOrEqual(1126);

    // Switch to Level + B&W mode
    await rankGroup.getByRole("button", { name: "Level" }).click();
    await expect(page.locator(".report-page").first()).toContainText("30 (JHS 1)", {
      timeout: 10000,
    });
    await page.getByRole("group", { name: "Ink mode" }).getByRole("button", { name: "B&W" }).click();

    const levelMaxHeight = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".report-page")).reduce(
        (max, el) => Math.max(max, el.scrollHeight),
        0,
      ),
    );
    expect(levelMaxHeight).toBeLessThanOrEqual(1126);

    // Mobile 390x844 viewport: toolbar must wrap cleanly with zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);

    expect(errors).toEqual([]);
  });

  test("10. Batch 3C Collect & Merge -> Score Pack ZIP download -> multi-subject CSV merge with guardrails & mobile 390px check", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await page.goto("/");

    const multiDemoBtn = page.getByRole("button", {
      name: /Try Multi-Class Demo JHS 1A to 1C/i,
    });
    await expect(multiDemoBtn).toBeVisible({ timeout: 10000 });
    await multiDemoBtn.click();

    await expect(page.getByRole("button", { name: "Import Scores" })).toBeVisible({
      timeout: 10000,
    });
    await page.getByRole("button", { name: "Import Scores" }).click();

    await expect(page.getByRole("dialog", { name: /Import & Export Subject Scores/i })).toBeVisible(
      { timeout: 10000 },
    );
    await page.getByRole("button", { name: /Collect & Merge \(Multi-Subject\)/i }).click();

    // 1. Export Subject Score Pack (.zip)
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /^Export Subject Score Pack \(\.zip\)$/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/_Subject_Score_Pack_\d{4}-\d{2}-\d{2}\.zip$/);

    // 2. Upload 2 subject CSVs simultaneously (alias filename + renamed header + unmatched footer row)
    const fileInput = page.locator('input[type="file"][multiple]');
    await fileInput.setInputFiles([
      {
        name: "Maths_JHS1A.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          [
            "Name,Class Test 1 (/15),Exam (/100)",
            "Kwame Mensah,14,88",
            "Ama Asante,15,94",
          ].join("\n"),
        ),
      },
      {
        name: "R.M.E._JHS1A.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          [
            "Name,Exam (/100)",
            "Kwame Mensah,82",
            "Class Average,999",
          ].join("\n"),
        ),
      },
    ]);

    await expect(page.getByLabel("Target subject for Maths_JHS1A.csv")).toHaveValue("Mathematics");
    await expect(page.getByLabel("Target subject for R.M.E._JHS1A.csv")).toHaveValue("RME");
    await expect(
      page.getByText(/unrecognized\/renamed column ignored \(no new SBA tasks auto-created\)/i),
    ).toBeVisible();

    // Unmatched "Class Average, 999" row must NOT falsely trigger a blocking over-max error
    const applyBtn = page.getByRole("button", { name: /Apply All Matched Scores/i });
    await expect(applyBtn).toBeEnabled();

    // Verify 390x844 mobile viewport has zero horizontal overflow inside the modal
    await page.setViewportSize({ width: 390, height: 844 });
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflow).toBe(false);

    await applyBtn.click();
    await expect(
      page.getByRole("dialog", { name: /Import & Export Subject Scores/i }),
    ).toBeHidden();
    await expect(page.getByText(/Merged 2 subjects for 2 students!/i)).toBeVisible({
      timeout: 5000,
    });

    expect(errors).toEqual([]);
  });
});
