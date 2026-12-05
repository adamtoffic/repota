import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearch } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, FileDown, Printer, Share2, X } from "lucide-react";
import {
  A4_LANDSCAPE_WIDTH_PX,
  BroadsheetPrintView,
} from "../components/BroadsheetPrintView";
import { PdfExportModal } from "../components/PdfExportModal";
import { ScrollButton } from "../components/ScrollButton";
import { usePdfShareFlow } from "../hooks/usePdfShareFlow";
import { useSchoolSettings, useSchoolStudents } from "../hooks/useSchoolData";
import { useToast } from "../hooks/useToast";
import type { PrintMode } from "../types";
import { captureEvent } from "../utils/analytics";
import {
  buildCombinedBroadsheetModel,
  buildSingleClassBroadsheetModel,
} from "../utils/broadsheetData";
import { getPendingCombinedBroadsheet } from "../utils/broadsheetSession";
import { isMobileDevice } from "../utils/iosInteraction";
import type { CombinedRankCriterion } from "../utils/levelRanking";
import {
  buildBroadsheetPdfFilename,
  generateLandscapeBroadsheetPdfFile,
} from "../utils/pdfPrint";
import { markPrintStarted } from "../utils/printHandler";
import { isStudentPending } from "../utils/studentValidation";

const PRINT_TRIGGER_COOLDOWN_MS = 1500;

export function BroadsheetPrintPreview() {
  const workspaceStudents = useSchoolStudents();
  const workspaceSettings = useSchoolSettings();
  const { showToast } = useToast();
  const isMobile = isMobileDevice();
  const { source } = useSearch({ from: "/print-broadsheet" });
  const effectiveSource: "class" | "combined" = source === "combined" ? "combined" : "class";
  const combinedPayload =
    effectiveSource === "combined" ? getPendingCombinedBroadsheet() : null;

  const [printMode, setPrintMode] = useState<PrintMode>("color");
  const [printFilter, setPrintFilter] = useState<"all" | "ready">("all");
  const [rankBy, setRankBy] = useState<CombinedRankCriterion>(() =>
    effectiveSource === "combined"
      ? (combinedPayload?.initialRankBy ?? "average")
      : "average",
  );
  const [previewZoom, setPreviewZoom] = useState<"fit" | "full">("fit");
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280,
  );
  const [activePageIndex, setActivePageIndex] = useState(1);

  const printAreaRef = useRef<HTMLElement>(null);
  const lastButtonClickAtRef = useRef<number>(-Infinity);
  const lastNativePrintTrackedAtRef = useRef<number>(-Infinity);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("broadsheet-landscape-print");
    const styleEl = document.createElement("style");
    styleEl.setAttribute("data-broadsheet-page-orientation", "landscape");
    styleEl.textContent = "@media print { @page { size: A4 landscape; margin: 0mm; } }";
    document.head.appendChild(styleEl);

    return () => {
      html.classList.remove("broadsheet-landscape-print");
      styleEl.remove();
    };
  }, []);

  const headerSettings =
    effectiveSource === "combined" && combinedPayload
      ? combinedPayload.headerSettings
      : workspaceSettings;

  const totalPoolCount =
    effectiveSource === "combined"
      ? (combinedPayload?.result.rankedStudents.length ?? 0)
      : workspaceStudents.length;

  const readyPoolCount = useMemo(() => {
    if (effectiveSource === "combined") {
      if (!combinedPayload) return 0;
      return combinedPayload.result.rankedStudents.filter((s) => !s.isPending).length;
    }
    return workspaceStudents.filter((s) => !isStudentPending(s, workspaceSettings)).length;
  }, [effectiveSource, combinedPayload, workspaceStudents, workspaceSettings]);

  const model = useMemo(() => {
    if (effectiveSource === "combined") {
      if (!combinedPayload) return null;
      return buildCombinedBroadsheetModel(combinedPayload.result, {
        groupLabel: combinedPayload.groupLabel,
        rankBy,
        filter: printFilter,
      });
    }
    if (workspaceStudents.length === 0) return null;
    return buildSingleClassBroadsheetModel(workspaceStudents, workspaceSettings, {
      rankBy,
      filter: printFilter,
    });
  }, [
    effectiveSource,
    combinedPayload,
    rankBy,
    printFilter,
    workspaceStudents,
    workspaceSettings,
  ]);

  const pageCount = model?.pages.length ?? 0;
  const fitScale = Math.min(1, Math.max(0.26, (containerWidth - 24) / A4_LANDSCAPE_WIDTH_PX));
  const effectiveScale = previewZoom === "full" ? 1 : fitScale;
  const isCompactPreview = fitScale < 0.98;

  useEffect(() => {
    const el = printAreaRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateWidth = () => {
      if (el.clientWidth > 0) {
        setContainerWidth(el.clientWidth);
      }
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageCount]);

  useEffect(() => {
    if (pageCount < 2) return;
    let rafId: number | null = null;

    const updateActivePage = () => {
      rafId = null;
      const container = printAreaRef.current;
      if (!container) return;

      const pages = container.querySelectorAll<HTMLElement>(".broadsheet-wrapper");
      if (pages.length === 0) return;

      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll > 0 && window.scrollY >= maxScroll - 32) {
        setActivePageIndex((prev) => (prev === pages.length ? prev : pages.length));
        return;
      }

      const anchorY = window.innerHeight * 0.35;
      let current = 1;
      for (let i = 0; i < pages.length; i++) {
        if (pages[i].getBoundingClientRect().top <= anchorY) {
          current = i + 1;
        } else {
          break;
        }
      }
      setActivePageIndex((prev) => (prev === current ? prev : current));
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateActivePage);
    };

    updateActivePage();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    return () => {
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [pageCount]);

  const contentKey = useMemo(
    () =>
      JSON.stringify({
        source: effectiveSource,
        title: model?.title ?? "",
        printMode,
        printFilter,
        rankBy: model?.effectiveRankBy ?? rankBy,
        rowsCount: model?.rows.length ?? 0,
        pagesCount: pageCount,
        schoolName: headerSettings.schoolName ?? "",
        academicYear: headerSettings.academicYear ?? "",
        term: headerSettings.term ?? "",
        logoUrl: headerSettings.logoUrl ?? "",
        useCustomTemplateColor: headerSettings.useCustomTemplateColor ?? false,
        primaryColor: headerSettings.primaryColor ?? "",
        classTeacherName: headerSettings.classTeacherName ?? "",
        headTeacherName: headerSettings.headTeacherName ?? "",
      }),
    [effectiveSource, model, printMode, printFilter, rankBy, pageCount, headerSettings],
  );

  const buildBroadsheetPdf = useCallback(
    ({
      onProgress,
      signal,
    }: {
      onProgress: (p: { current: number; total: number }) => void;
      signal: AbortSignal;
    }) => {
      const container = printAreaRef.current;
      if (!container || !model) {
        return Promise.reject(new Error("Broadsheet preview is not ready."));
      }
      return generateLandscapeBroadsheetPdfFile(container, {
        filename: buildBroadsheetPdfFilename(model.title, effectiveSource === "combined"),
        onProgress,
        signal,
      });
    },
    [effectiveSource, model],
  );

  const latestTelemetryPayloadRef = useRef({
    source: effectiveSource,
    printMode,
    model,
  });

  useEffect(() => {
    latestTelemetryPayloadRef.current = {
      source: effectiveSource,
      printMode,
      model,
    };
  }, [effectiveSource, printMode, model]);

  const emitBroadsheetAnalytics = useCallback((tool: "broadsheet_print" | "broadsheet_pdf_export") => {
    const current = latestTelemetryPayloadRef.current;
    if (!current.model) return;
    captureEvent("Class_Tool_Used", {
      tool,
      broadsheet_scope: current.source,
      print_mode: current.printMode,
      rank_by: current.model.effectiveRankBy,
      students_count: current.model.rows.length,
      pages_count: current.model.pages.length,
      ...(current.source === "combined"
        ? { streams_count: current.model.streamNames.length }
        : {}),
      school_level: current.model.schoolLevel || "unknown",
    });
  }, []);

  const handlePdfCompleted = useCallback(
    (method: "share" | "download") => {
      emitBroadsheetAnalytics("broadsheet_pdf_export");
      if (method === "download") {
        showToast("Broadsheet PDF downloaded!", "success");
      }
    },
    [emitBroadsheetAnalytics, showToast],
  );

  const {
    modalProps: pdfModalProps,
    startPdfFlow,
    runPrintOrPdfFallback,
    isGenerating,
    showFallbackNotice,
    dismissFallbackNotice,
    openPdfFallback,
  } = usePdfShareFlow({
    cacheKey: contentKey,
    totalCount: pageCount,
    itemLabel: "broadsheet page",
    buildPdf: buildBroadsheetPdf,
    onPdfCompleted: handlePdfCompleted,
    analyticsSource: "broadsheet",
  });

  const handlePrint = () => {
    const now = Date.now();
    if (isGenerating || now - lastButtonClickAtRef.current < PRINT_TRIGGER_COOLDOWN_MS) {
      return;
    }
    lastButtonClickAtRef.current = now;
    markPrintStarted();
    const channel = runPrintOrPdfFallback(() => {
      window.print();
    });
    if (channel === "native") {
      lastNativePrintTrackedAtRef.current = now;
      emitBroadsheetAnalytics("broadsheet_print");
    }
  };

  useEffect(() => {
    const onBeforePrint = () => {
      markPrintStarted();
      const now = Date.now();
      if (now - lastNativePrintTrackedAtRef.current < PRINT_TRIGGER_COOLDOWN_MS) {
        return;
      }
      lastNativePrintTrackedAtRef.current = now;
      emitBroadsheetAnalytics("broadsheet_print");
    };

    window.addEventListener("beforeprint", onBeforePrint);
    return () => {
      window.removeEventListener("beforeprint", onBeforePrint);
    };
  }, [emitBroadsheetAnalytics]);

  const backTarget =
    effectiveSource === "combined" ? (combinedPayload?.returnTo ?? "/combine") : "/";
  const backLabel =
    backTarget === "/analytics"
      ? "Back to Analytics"
      : backTarget === "/combine"
        ? "Back to Combine Classes"
        : "Back to Home";

  if (!model || model.rows.length === 0) {
    const isMissingCombinedSession = effectiveSource === "combined" && !combinedPayload;
    const isFilteredToReady = !isMissingCombinedSession && printFilter === "ready" && totalPoolCount > 0;

    return (
      <main
        id="main-content"
        tabIndex={-1}
        className="bg-background flex min-h-dvh flex-col items-center justify-center p-8 text-center focus:outline-none"
      >
        <h1 className="sr-only">Broadsheet Print Preview</h1>
        <div className="border-border bg-surface max-w-md rounded-xl border p-8 shadow-sm">
          <AlertCircle className="mx-auto mb-4 h-12 w-12 text-orange-500" />
          <h2 className="text-main mb-2 text-xl font-bold">
            {isMissingCombinedSession
              ? "Combined Broadsheet Not Loaded"
              : isFilteredToReady
                ? "No Complete Students Ready"
                : "No Students Found"}
          </h2>
          <p className="text-secondary mb-6 text-sm">
            {isMissingCombinedSession
              ? "Combine parallel streams on the Combine Classes page first, then click Print Combined Broadsheet."
              : isFilteredToReady
                ? `All ${totalPoolCount} students still have missing subjects or zero scores.`
                : "Add students and enter scores before printing a Master Broadsheet."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {isFilteredToReady && (
              <button
                type="button"
                onClick={() => setPrintFilter("all")}
                className="bg-primary hover:bg-primary/90 inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold text-white"
              >
                Show All Students ({totalPoolCount})
              </button>
            )}
            <Link
              to={backTarget}
              className="bg-primary hover:bg-primary/90 inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{backLabel}</span>
            </Link>
            {isMissingCombinedSession && workspaceStudents.length > 0 && (
              <Link
                to="/print-broadsheet"
                search={{ source: "class" }}
                className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-2 rounded-lg border px-5 py-2 text-sm font-bold"
              >
                Print Current Class Broadsheet
              </Link>
            )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="bg-subtle dark:bg-background min-h-dvh font-sans print:m-0 print:h-auto print:min-h-0 print:bg-white print:p-0">
      {/* TOOLBAR (Hidden when printing) */}
      <header
        data-testid="broadsheet-sticky-toolbar"
        className="border-border bg-surface/85 sticky top-0 z-50 border-b p-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] backdrop-blur-md sm:p-4 sm:pt-[calc(1rem+env(safe-area-inset-top,0px))] print:hidden"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          {/* LEFT: Back + Title */}
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <Link
              to={backTarget}
              aria-label={backLabel}
              className="text-secondary hover:bg-subtle shrink-0 rounded-full p-2 transition-colors"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 data-record="true" className="text-main truncate text-base font-bold sm:text-lg">
                Broadsheet Preview
              </h1>
              <p className="text-muted truncate text-[11px] sm:text-xs">
                {model.rows.length} student{model.rows.length !== 1 ? "s" : ""} &bull;{" "}
                {model.pages.length} A4 landscape page{model.pages.length !== 1 ? "s" : ""} &mdash;{" "}
                {model.title}
              </p>
            </div>
          </div>

          {/* RIGHT ACTIONS: Zoom + Save PDF + Print */}
          <div className="flex shrink-0 items-center gap-2 sm:order-3">
            {isCompactPreview && (
              <div
                role="group"
                aria-label="Preview zoom"
                className="border-border bg-subtle flex min-h-10 items-center rounded-xl border p-0.5 shadow-inner sm:h-9 sm:min-h-0"
              >
                <button
                  type="button"
                  onClick={() => setPreviewZoom("fit")}
                  aria-pressed={previewZoom === "fit"}
                  data-record="true"
                  className={`rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    previewZoom === "fit"
                      ? "bg-elevated text-primary-text shadow-sm"
                      : "text-muted hover:text-main"
                  }`}
                >
                  Fit
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewZoom("full")}
                  aria-pressed={previewZoom === "full"}
                  data-record="true"
                  className={`rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    previewZoom === "full"
                      ? "bg-elevated text-main shadow-sm"
                      : "text-muted hover:text-main"
                  }`}
                >
                  100%
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                void startPdfFlow({
                  delivery: isMobile ? "share" : "download",
                  triggerReason: "direct_export",
                })
              }
              disabled={isGenerating}
              data-record="true"
              className="border-border bg-surface text-secondary hover:bg-subtle inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold shadow-2xs transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:min-h-0"
            >
              {isMobile ? (
                <>
                  <Share2 className="text-primary-text h-4 w-4 shrink-0" />
                  <span>Share / Save PDF</span>
                </>
              ) : (
                <>
                  <FileDown className="text-primary-text h-4 w-4 shrink-0" />
                  <span>Save PDF</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={isGenerating}
              data-record="true"
              className="bg-primary hover:bg-primary/90 flex min-h-10 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold text-white shadow-sm transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:min-h-0 sm:gap-2 sm:px-5 sm:text-sm"
            >
              <Printer className="h-4 w-4 shrink-0" />
              <span>Print</span>
            </button>
          </div>

          {/* FILTER, RANKING & INK MODE STRIP */}
          <div className="border-border-subtle flex w-full flex-wrap items-center justify-between gap-2 border-t pt-2 sm:order-2 sm:w-auto sm:justify-start sm:gap-3 sm:border-t-0 sm:pt-0">
            <div className="flex flex-wrap items-center gap-2">
              {totalPoolCount > 0 && (
                <div
                  role="group"
                  aria-label="Broadsheet student readiness filter"
                  className="border-border bg-subtle flex min-h-10 items-center rounded-xl border p-0.5 shadow-inner sm:h-9 sm:min-h-0"
                >
                  <button
                    type="button"
                    onClick={() => setPrintFilter("all")}
                    aria-pressed={printFilter === "all"}
                    data-record="true"
                    className={`rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors ${
                      printFilter === "all"
                        ? "bg-elevated text-main shadow-sm"
                        : "text-muted hover:text-main"
                    }`}
                  >
                    All ({totalPoolCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintFilter("ready")}
                    aria-pressed={printFilter === "ready"}
                    data-record="true"
                    className={`rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors ${
                      printFilter === "ready"
                        ? "bg-elevated text-emerald-700 shadow-sm dark:text-emerald-400"
                        : "text-muted hover:text-main"
                    }`}
                  >
                    Ready ({readyPoolCount})
                  </button>
                </div>
              )}

              {model.supportsAggregateRanking && (
                <label
                  htmlFor="broadsheet-rank-by-aggregate"
                  className="border-border bg-subtle text-main inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold sm:h-9 sm:min-h-0"
                >
                  <input
                    id="broadsheet-rank-by-aggregate"
                    type="checkbox"
                    checked={model.effectiveRankBy === "aggregate"}
                    onChange={(e) => setRankBy(e.target.checked ? "aggregate" : "average")}
                    className="accent-primary h-4 w-4 rounded"
                  />
                  <span data-record="true">Rank by Aggregate</span>
                </label>
              )}
            </div>

            {/* INK MODE TOGGLE */}
            <div
              role="group"
              aria-label="Ink mode"
              className="border-border bg-subtle relative grid min-h-10 grid-cols-2 items-center rounded-xl border p-0.5 shadow-inner sm:h-9 sm:min-h-0"
            >
              <div
                aria-hidden="true"
                className={`bg-elevated pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-[10px] shadow-sm ring-1 ring-black/6 transition-transform duration-200 ease-in-out dark:ring-white/10 ${
                  printMode === "bw" ? "translate-x-full" : "translate-x-0"
                }`}
              />
              <button
                type="button"
                onClick={() => setPrintMode("color")}
                aria-pressed={printMode === "color"}
                data-record="true"
                className={`relative z-10 flex items-center justify-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors duration-150 sm:px-3 ${
                  printMode === "color" ? "text-primary-text" : "text-muted hover:text-main"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-linear-to-br from-blue-500 via-amber-400 to-rose-500 transition-opacity ${
                    printMode === "color" ? "opacity-100" : "opacity-40"
                  }`}
                />
                <span>Color</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintMode("bw")}
                aria-pressed={printMode === "bw"}
                data-record="true"
                className={`relative z-10 flex items-center justify-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors duration-150 sm:px-3 ${
                  printMode === "bw" ? "text-main" : "text-muted hover:text-main"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-linear-to-br from-gray-300 to-gray-700 transition-opacity ${
                    printMode === "bw" ? "opacity-100" : "opacity-40"
                  }`}
                />
                <span>B&amp;W</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {showFallbackNotice && (
        <div className="mx-auto max-w-6xl px-3 pt-3 sm:px-4 print:hidden">
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3.5 shadow-xs dark:border-blue-800/70 dark:bg-blue-950/50"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-blue-950 dark:text-blue-100">
                Print dialog did not appear in this web app
              </p>
              <p className="text-muted mt-0.5 text-xs">
                Export a multi-page A4 Landscape PDF instead to share, save, or AirPrint cleanly.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={openPdfFallback}
                className="bg-primary hover:bg-primary/90 rounded-lg px-3.5 py-2 text-xs font-bold text-white shadow-2xs"
              >
                Print / Save PDF
              </button>
              <button
                type="button"
                onClick={dismissFallbackNotice}
                aria-label="Dismiss PDF fallback banner"
                className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {model.pages.length >= 5 && (
        <div className="mx-auto max-w-6xl px-3 pt-3 sm:px-4 print:hidden">
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950 dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200">
            <strong>Large broadsheet ({model.pages.length} pages):</strong> Native{" "}
            <strong>Print</strong> is instant;{" "}
            <strong>{isMobile ? "Share / Save PDF" : "Save PDF"}</strong> automatically adjusts
            capture resolution on mobile devices for memory safety.
          </div>
        </div>
      )}

      {/* PREVIEW AREA */}
      <main
        id="main-content"
        tabIndex={-1}
        ref={printAreaRef}
        className={`py-4 focus:outline-none print:m-0 print:w-full print:overflow-visible print:p-0 ${
          previewZoom === "full" && isCompactPreview ? "overflow-x-auto px-3" : "overflow-hidden"
        }`}
      >
        <BroadsheetPrintView
          model={model}
          settings={headerSettings}
          printMode={printMode}
          effectiveScale={effectiveScale}
          isCompactPreview={isCompactPreview}
          previewZoom={previewZoom}
        />
      </main>

      {model.pages.length >= 2 && (
        <ScrollButton
          hasBottomNav={false}
          statusLabel={`${Math.min(activePageIndex, model.pages.length)} / ${model.pages.length}`}
        />
      )}

      <PdfExportModal {...pdfModalProps} />
    </div>
  );
}

export default BroadsheetPrintPreview;
