// src/pages/Analytics.tsx
import React, { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { BarChart3, Download, FileText, Filter, Layers, X } from "lucide-react";
import { useSchoolSettings, useSchoolStudents } from "../hooks/useSchoolData";
import { AnalyticsCompareTab, type LoadedBaselineDataset } from "../components/analytics/AnalyticsCompareTab";
import { AnalyticsDemographicsTab } from "../components/analytics/AnalyticsDemographicsTab";
import { AnalyticsInsightsTab } from "../components/analytics/AnalyticsInsightsTab";
import { AnalyticsOverviewTab } from "../components/analytics/AnalyticsOverviewTab";
import { AnalyticsSubjectsTab } from "../components/analytics/AnalyticsSubjectsTab";
import { ANALYTICS_VIEWS, type AnalyticsViewId } from "../components/analytics/analyticsShared";
import type { ComparisonMode, ManualStudentPair } from "../utils/termComparison";
import { FilterPanel } from "../components/analytics/FilterPanel";
import type { AnalyticsFilters } from "../components/analytics/FilterPanel";
import { Card } from "../components/ui/Card";
import { ScrollButton } from "../components/ScrollButton";
import { PdfExportModal } from "../components/PdfExportModal";
import { PageHeader } from "../components/ui/PageHeader";
import { usePdfShareFlow } from "../hooks/usePdfShareFlow";
import {
  calculateClassMetrics,
  calculateSubjectPerformance,
  calculateScoreDistribution,
  calculateGenderAnalysis,
  getTopPerformers,
  calculateAgeDistribution,
  calculateSubjectGenderComparison,
  calculateSubjectInsights,
  calculatePerformanceQuartiles,
  calculateGradeDistribution,
  calculateAttendanceInsights,
  calculateAtRiskStudents,
  calculatePerformanceByAge,
  calculateSubjectVariance,
  calculateAttendanceByGender,
  partitionGradedStudents,
  calculateSbaVsExamAnalysis,
  calculateSbaCategoryMastery,
  calculateBorderlineStudents,
  calculateCoreVsElectiveStats,
  calculatePrivateFeeSummary,
} from "../utils/analyticsCalculator";
import {
  generateClassPulseHeadline,
  generateClassStory,
} from "../utils/classStoryGenerator";
import type { ProcessedStudent } from "../types";
import { processStudent } from "../utils/gradeCalculator";
import { stripDerivedStudentFields } from "../utils/studentSanitizer";
import { exportAnalyticsAsPDF, exportAnalyticsData } from "../utils/analyticsExport";
import { buildAnalyticsPdfFilename, generateBlocksPdfFile } from "../utils/pdfPrint";
import { captureEvent } from "../utils/analytics";
import { markPrintStarted } from "../utils/printHandler";
import { useToast } from "../hooks/useToast";

export const Analytics: React.FC = () => {
  const navigate = useNavigate();
  const students = useSchoolStudents();
  const settings = useSchoolSettings();
  const { showToast } = useToast();
  const [filters, setFilters] = useState<AnalyticsFilters>({
    gender: "All",
    performanceLevel: "All",
    subjectFilter: "All",
    scoreRange: { min: 0, max: 100 },
  });
  const [activeView, setActiveView] = useState<AnalyticsViewId>("overview");
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [compareBaseline, setCompareBaseline] = useState<LoadedBaselineDataset | null>(null);
  const [compareManualPairs, setCompareManualPairs] = useState<ManualStudentPair[]>([]);
  const [compareModeOverride, setCompareModeOverride] = useState<ComparisonMode>("auto");
  const [compareExcludeDemo, setCompareExcludeDemo] = useState(false);
  const [compareIncludePending, setCompareIncludePending] = useState(false);
  const analyticsHeaderRef = useRef<HTMLDivElement>(null);
  const analyticsContentRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<AnalyticsViewId, HTMLButtonElement | null>>>({});
  const tabsIdPrefix = useId();

  const handleViewTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      let nextIdx: number;
      if (e.key === "ArrowRight") {
        nextIdx = (index + 1) % ANALYTICS_VIEWS.length;
      } else if (e.key === "ArrowLeft") {
        nextIdx = (index - 1 + ANALYTICS_VIEWS.length) % ANALYTICS_VIEWS.length;
      } else if (e.key === "Home") {
        nextIdx = 0;
      } else {
        nextIdx = ANALYTICS_VIEWS.length - 1;
      }
      const nextView = ANALYTICS_VIEWS[nextIdx].id;
      setActiveView(nextView);
      tabRefs.current[nextView]?.focus();
    }
  };

  const activeFilterCount = [
    filters.gender !== "All",
    filters.performanceLevel !== "All",
    filters.subjectFilter !== "All",
    Boolean(filters.scoreRange && (filters.scoreRange.min > 0 || filters.scoreRange.max < 100)),
  ].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;

  const handleResetFilters = () => {
    setFilters({
      gender: "All",
      performanceLevel: "All",
      subjectFilter: "All",
      scoreRange: { min: 0, max: 100 },
    });
  };

  // Filter students based on selected filters, scoping subjects when subjectFilter is active
  const filteredStudents = useMemo<ProcessedStudent[]>(() => {
    const subjectFilterActive = Boolean(filters.subjectFilter && filters.subjectFilter !== "All");
    return students
      .map((student): ProcessedStudent | null => {
        if (filters.gender && filters.gender !== "All" && student.gender !== filters.gender) {
          return null;
        }

        let scoped: ProcessedStudent = student;
        if (subjectFilterActive) {
          const matchingSubjects = student.subjects.filter(
            (s) => s.name === filters.subjectFilter,
          );
          if (matchingSubjects.length === 0) return null;
          const base = stripDerivedStudentFields(student);
          scoped = processStudent({ ...base, subjects: matchingSubjects }, settings.level);
        }

        const needsScoreCheck =
          (filters.performanceLevel && filters.performanceLevel !== "All") ||
          Boolean(filters.scoreRange);

        const avgScore = needsScoreCheck ? scoped.averageScore : 0;

        if (filters.performanceLevel && filters.performanceLevel !== "All") {
          if (filters.performanceLevel === "Excellence" && avgScore < 80) return null;
          if (filters.performanceLevel === "Pass" && (avgScore < 50 || avgScore >= 80)) return null;
          if (filters.performanceLevel === "Fail" && avgScore >= 50) return null;
        }

        if (filters.scoreRange) {
          if (avgScore < filters.scoreRange.min || avgScore > filters.scoreRange.max) return null;
        }

        return scoped;
      })
      .filter((s): s is ProcessedStudent => s !== null);
  }, [students, filters, settings]);

  const { graded: gradedStudents, ungraded: ungradedStudents } = useMemo(
    () => partitionGradedStudents(filteredStudents),
    [filteredStudents],
  );
  const analysisStudents = gradedStudents;

  const { passingCount, excellenceCount } = useMemo(() => {
    if (activeView !== "overview" || analysisStudents.length === 0) {
      return { passingCount: 0, excellenceCount: 0 };
    }
    let passing = 0;
    let excellence = 0;
    for (const student of analysisStudents) {
      if (student.averageScore >= 50) passing++;
      if (student.averageScore >= 80) excellence++;
    }
    return { passingCount: passing, excellenceCount: excellence };
  }, [activeView, analysisStudents]);

  // Calculate analytics data only for the active sub-tab
  const classMetrics = useMemo(
    () =>
      activeView === "overview" || activeView === "insights"
        ? calculateClassMetrics(analysisStudents, settings)
        : {
            totalStudents: 0,
            averageScore: 0,
            medianScore: 0,
            highestScore: 0,
            lowestScore: 0,
            passRate: 0,
            excellenceRate: 0,
            averageAttendance: 0,
          },
    [activeView, analysisStudents, settings],
  );

  const subjectPerformance = useMemo(
    () =>
      activeView === "subjects" ? calculateSubjectPerformance(analysisStudents, settings) : [],
    [activeView, analysisStudents, settings],
  );

  const scoreDistribution = useMemo(
    () => (activeView === "overview" ? calculateScoreDistribution(analysisStudents, settings) : []),
    [activeView, analysisStudents, settings],
  );

  const genderAnalysis = useMemo(
    () =>
      activeView === "overview" || activeView === "demographics" || activeView === "insights"
        ? calculateGenderAnalysis(analysisStudents, settings)
        : { maleCount: 0, femaleCount: 0, maleAverage: 0, femaleAverage: 0, totalCount: 0 },
    [activeView, analysisStudents, settings],
  );

  const topPerformers = useMemo(
    () => (activeView === "overview" ? getTopPerformers(analysisStudents, settings, 5) : []),
    [activeView, analysisStudents, settings],
  );

  const ageDistribution = useMemo(
    () => (activeView === "demographics" ? calculateAgeDistribution(filteredStudents) : []),
    [activeView, filteredStudents],
  );

  const subjectGenderComparison = useMemo(
    () =>
      activeView === "subjects" ? calculateSubjectGenderComparison(analysisStudents, settings) : [],
    [activeView, analysisStudents, settings],
  );

  const subjectInsights = useMemo(
    () =>
      activeView === "subjects" || activeView === "insights"
        ? calculateSubjectInsights(analysisStudents, settings)
        : { strongest: [], weakest: [], needsAttention: [] },
    [activeView, analysisStudents, settings],
  );

  const performanceQuartiles = useMemo(
    () =>
      activeView === "insights"
        ? calculatePerformanceQuartiles(analysisStudents, settings)
        : { q1: 0, q2: 0, q3: 0, q4Count: 0, strugglingStudents: [] },
    [activeView, analysisStudents, settings],
  );

  const gradeDistribution = useMemo(
    () => (activeView === "overview" ? calculateGradeDistribution(analysisStudents, settings) : []),
    [activeView, analysisStudents, settings],
  );

  const attendanceInsights = useMemo(
    () =>
      activeView === "demographics" || activeView === "insights"
        ? calculateAttendanceInsights(analysisStudents, settings)
        : {
            averageAttendance: 0,
            perfectAttendance: 0,
            poorAttendance: 0,
            correlationWithPerformance: "neutral" as const,
            correlationCoefficient: 0,
          },
    [activeView, analysisStudents, settings],
  );

  const atRiskStudents = useMemo(
    () => (activeView === "insights" ? calculateAtRiskStudents(analysisStudents, settings) : []),
    [activeView, analysisStudents, settings],
  );

  const performanceByAge = useMemo(
    () => (activeView === "demographics" ? calculatePerformanceByAge(analysisStudents, settings) : []),
    [activeView, analysisStudents, settings],
  );

  const subjectVariance = useMemo(
    () => (activeView === "subjects" ? calculateSubjectVariance(analysisStudents, settings) : []),
    [activeView, analysisStudents, settings],
  );

  const attendanceByGender = useMemo(
    () =>
      activeView === "demographics"
        ? calculateAttendanceByGender(filteredStudents, settings)
        : { maleAttendanceRate: 0, femaleAttendanceRate: 0, attendanceRanges: [] },
    [activeView, filteredStudents, settings],
  );

  const sbaVsExam = useMemo(
    () =>
      activeView === "subjects" || activeView === "insights"
        ? calculateSbaVsExamAnalysis(analysisStudents, settings)
        : {
            available: false,
            classSbaAvgPercent: 0,
            classExamAvgPercent: 0,
            examUnderperformers: [],
            lowClassworkStudents: [],
            subjectBreakdown: [],
          },
    [activeView, analysisStudents, settings],
  );

  const sbaCategoryMastery = useMemo(
    () => (activeView === "subjects" ? calculateSbaCategoryMastery(analysisStudents) : []),
    [activeView, analysisStudents],
  );

  const borderlineStudents = useMemo(
    () => (activeView === "insights" ? calculateBorderlineStudents(analysisStudents, settings) : []),
    [activeView, analysisStudents, settings],
  );

  const coreVsElective = useMemo(
    () =>
      activeView === "overview"
        ? calculateCoreVsElectiveStats(analysisStudents, settings)
        : { coreAverage: 0, corePassRate: 0, electiveAverage: 0, electivePassRate: 0, aggregateBands: [] },
    [activeView, analysisStudents, settings],
  );

  const privateFeeSummary = useMemo(
    () =>
      activeView === "overview" && settings.schoolType === "PRIVATE"
        ? calculatePrivateFeeSummary(filteredStudents)
        : null,
    [activeView, filteredStudents, settings.schoolType],
  );

  const classPulseHeadline = useMemo(
    () =>
      activeView === "overview"
        ? generateClassPulseHeadline(filteredStudents, settings, classMetrics)
        : null,
    [activeView, filteredStudents, settings, classMetrics],
  );

  const classStory = useMemo(
    () => (activeView === "insights" ? generateClassStory(filteredStudents, settings) : null),
    [activeView, filteredStudents, settings],
  );

  const handleCopyStaffBrief = async () => {
    if (!classStory) return;
    try {
      await navigator.clipboard.writeText(classStory.plainTextBrief);
      setCopiedBrief(true);
      showToast("Staff meeting brief copied to clipboard!", "success");
      captureEvent("Class_Tool_Used", {
        tool: "class_story_copied",
        students_count: filteredStudents.length,
        school_level: settings.level || "unknown",
      });
      setTimeout(() => setCopiedBrief(false), 2000);
    } catch {
      showToast("Could not copy automatically. Please select and copy the text.", "info");
    }
  };

  const analyticsPdfKey = useMemo(
    () =>
      `${activeView}|${settings.className || ""}|${JSON.stringify(filters)}|${filteredStudents
        .map((s) => `${s.id}:${s.totalScore ?? 0}`)
        .join(",")}|${compareBaseline?.loadId ?? ""}|${compareBaseline?.students.length ?? 0}|${compareModeOverride}|${compareExcludeDemo}|${compareIncludePending}|${compareManualPairs
        .map((p) => `${p.baselineStudentId}:${p.currentStudentId}`)
        .join(",")}`,
    [
      activeView,
      settings.className,
      filters,
      filteredStudents,
      compareBaseline,
      compareModeOverride,
      compareExcludeDemo,
      compareIncludePending,
      compareManualPairs,
    ],
  );

  const buildAnalyticsPdf = useCallback(
    ({
      onProgress,
      signal,
    }: {
      onProgress: (p: { current: number; total: number }) => void;
      signal: AbortSignal;
    }) => {
      const blocks: HTMLElement[] = [];
      if (analyticsHeaderRef.current) {
        blocks.push(analyticsHeaderRef.current);
      }
      if (analyticsContentRef.current) {
        Array.from(analyticsContentRef.current.children).forEach((child) => {
          if (child instanceof HTMLElement) blocks.push(child);
        });
      }
      return generateBlocksPdfFile(blocks, {
        filename: buildAnalyticsPdfFilename(settings.className, activeView),
        onProgress,
        signal,
      });
    },
    [settings.className, activeView],
  );

  const { modalProps: pdfModalProps, runPrintOrPdfFallback } = usePdfShareFlow({
    cacheKey: analyticsPdfKey,
    totalCount: 4,
    itemLabel: "analytics section",
    buildPdf: buildAnalyticsPdf,
    analyticsSource: "analytics",
  });

  const handleExportPDF = () => {
    try {
      markPrintStarted();
      runPrintOrPdfFallback(() => {
        exportAnalyticsAsPDF();
        showToast("Analytics exported as PDF", "success");
      });
      captureEvent("Class_Tool_Used", {
        tool: "analytics_pdf_export",
        students_count: filteredStudents.length,
        school_level: settings.level || "unknown",
      });
    } catch (err) {
      console.error("Export PDF failed:", err);
      showToast("Failed to export PDF", "error");
    }
  };

  const handleExportData = () => {
    try {
      const exportData = filteredStudents.map((student) => {
        const processed = processStudent(student, settings.level);
        return {
          Name: student.name,
          Class: student.className,
          Gender: student.gender || "N/A",
          Average: processed.averageScore.toFixed(1),
          "Total Subjects": student.subjects.length,
          Attendance: student.attendancePresent || 0,
        };
      });

      const filename = `Analytics_${settings.className || "Class"}_${new Date().toISOString().split("T")[0]}.csv`;
      exportAnalyticsData(exportData, filename);
      showToast(`Exported data for ${exportData.length} students`, "success");
      captureEvent("Class_Tool_Used", {
        tool: "analytics_csv_export",
        students_count: exportData.length,
        school_level: settings.level || "unknown",
      });
    } catch (err) {
      console.error("Export data failed:", err);
      showToast("Failed to export data", "error");
    }
  };

  const availableSubjects = useMemo(() => {
    const subjects = new Set<string>();
    students.forEach((student) => {
      student.subjects.forEach((subject) => subjects.add(subject.name));
    });
    return Array.from(subjects).sort();
  }, [students]);

  if (students.length === 0) {
    return (
      <div className="bg-background flex min-h-dvh flex-col font-sans">
        <PageHeader schoolName={settings.schoolName} />

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 focus:outline-none sm:px-6 sm:py-8 lg:px-8"
        >
          <h1 className="sr-only">Advanced Analytics</h1>
          <Card padding="lg" className="text-center">
            <BarChart3 size={48} className="text-muted mx-auto mb-4" />
            <h2 data-record="true" className="text-main mb-2 text-lg font-bold sm:text-xl">
              No Data Available
            </h2>
            <p data-record="true" className="text-muted text-sm sm:text-base">
              Add students and their scores to view advanced analytics
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => navigate({ to: "/" })}
                className="bg-primary hover:bg-primary/90 inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all active:scale-95"
                data-record="true"
              >
                Go to Home
              </button>
              <button
                type="button"
                onClick={() => navigate({ to: "/combine" })}
                className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold shadow-xs transition-all active:scale-95"
                data-record="true"
              >
                <Layers className="text-primary-text h-4 w-4" />
                <span>Combine Classes</span>
              </button>
            </div>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="bg-background flex min-h-dvh flex-col font-sans">
      <PageHeader schoolName={settings.schoolName} />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 focus:outline-none sm:px-6 sm:py-8 lg:px-8"
      >
        {/* Header */}
        <div ref={analyticsHeaderRef} className="mb-4 sm:mb-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-blue-100 p-2.5 dark:bg-blue-950/60">
                <BarChart3 className="text-primary-text h-5 w-5" />
              </div>
              <div>
                <h1
                  data-record="true"
                  className="text-main text-2xl font-black tracking-tight sm:text-3xl"
                >
                  Advanced Analytics
                </h1>
                <p className="text-muted mt-0.5 text-sm">
                  {activeView === "compare"
                    ? `Deep insights for ${settings.className || "your class"} • ${students.length} ${students.length === 1 ? "student" : "students"} (full class comparison)`
                    : `Deep insights for ${settings.className || "your class"} • ${filteredStudents.length} of ${students.length} students`}
                </p>
              </div>
            </div>

            {/* Export & Combine Buttons */}
            <div className="flex flex-wrap items-center gap-2" data-no-print="true">
              <button
                type="button"
                onClick={() => navigate({ to: "/combine" })}
                data-record="true"
                className="border-border-strong bg-surface text-secondary hover:bg-subtle flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold shadow-sm transition-all active:scale-95 sm:gap-2 sm:text-sm sm:font-medium"
                title="Combine multiple .repota class backups"
              >
                <Layers size={16} className="text-primary-text" />
                <span>Combine Classes</span>
              </button>
              {activeView !== "compare" && (
                <button
                  type="button"
                  onClick={handleExportData}
                  data-record="true"
                  className="border-border-strong bg-surface text-secondary hover:bg-subtle flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold shadow-sm transition-all active:scale-95 sm:gap-2 sm:text-sm sm:font-medium"
                  title="Export analytics data as CSV"
                >
                  <FileText size={16} />
                  <span className="sm:hidden">CSV</span>
                  <span className="hidden sm:inline">Export CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportPDF}
                data-record="true"
                className="bg-primary hover:bg-primary/90 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white shadow-sm transition-all active:scale-95 sm:gap-2 sm:text-sm sm:font-medium"
                title="Export analytics as PDF"
              >
                <Download size={16} />
                <span className="sm:hidden">PDF</span>
                <span className="hidden sm:inline">Export PDF</span>
              </button>
            </div>
          </div>
        </div>

        {/* View Toggle & Mobile Filter Button */}
        <div className="mb-4 flex flex-col gap-3 sm:mb-6 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Analytics views"
            className="no-scrollbar flex gap-2 overflow-x-auto pb-1"
          >
            {ANALYTICS_VIEWS.map((view, idx) => {
              const Icon = view.icon;
              const isSelected = activeView === view.id;
              return (
                <button
                  key={view.id}
                  ref={(el) => {
                    tabRefs.current[view.id] = el;
                  }}
                  id={`${tabsIdPrefix}-tab-${view.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`${tabsIdPrefix}-panel-${view.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  data-record="true"
                  onClick={() => setActiveView(view.id)}
                  onKeyDown={(e) => handleViewTabKeyDown(e, idx)}
                  className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold whitespace-nowrap transition-all active:scale-95 ${
                    isSelected
                      ? "bg-primary text-white shadow-md"
                      : "border-border bg-surface text-secondary hover:bg-subtle border"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {view.label}
                </button>
              );
            })}
          </div>

          {activeView !== "compare" && (
            <div className="flex items-center gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => setShowMobileFilters((prev) => !prev)}
                aria-expanded={showMobileFilters}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-bold transition-all active:scale-95 ${
                  showMobileFilters || hasActiveFilters
                    ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                    : "border-border bg-surface text-secondary hover:bg-subtle"
                }`}
                data-record="true"
              >
                <Filter className="h-4 w-4" />
                <span>{showMobileFilters ? "Hide Filters" : "Filters"}</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </button>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  aria-label="Clear active filters"
                  className="border-border bg-surface text-secondary hover:bg-subtle inline-flex shrink-0 items-center gap-1 rounded-lg border px-3 py-2.5 text-xs font-bold transition-colors"
                  data-record="true"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-4">
          {/* Filters Sidebar */}
          {activeView !== "compare" && (
            <div className={`${showMobileFilters ? "block" : "hidden"} lg:col-span-1 lg:block`}>
              <FilterPanel
                filters={filters}
                onFilterChange={setFilters}
                availableSubjects={availableSubjects}
              />
            </div>
          )}

          {/* Main Content */}
          <div
            ref={analyticsContentRef}
            id={`${tabsIdPrefix}-panel-${activeView}`}
            role="tabpanel"
            aria-labelledby={`${tabsIdPrefix}-tab-${activeView}`}
            className={`space-y-4 sm:space-y-6 ${
              activeView === "compare" ? "lg:col-span-4" : "lg:col-span-3"
            }`}
          >
            {activeView !== "compare" && filteredStudents.length > 0 && gradedStudents.length === 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                <span>
                  No recorded scores yet for the current selection ({filteredStudents.length}{" "}
                  ungraded student{filteredStudents.length === 1 ? "" : "s"}). Enter scores to
                  unlock performance metrics.
                </span>
              </div>
            )}

            {activeView !== "compare" && ungradedStudents.length > 0 && gradedStudents.length > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                <span>
                  Analyzing <strong>{gradedStudents.length}</strong> graded student
                  {gradedStudents.length === 1 ? "" : "s"} ({ungradedStudents.length} ungraded
                  excluded from averages).
                </span>
              </div>
            )}

            {activeView === "overview" && (
              <AnalyticsOverviewTab
                classPulseHeadline={classPulseHeadline}
                classMetrics={classMetrics}
                passingCount={passingCount}
                excellenceCount={excellenceCount}
                scoreDistribution={scoreDistribution}
                gradeDistribution={gradeDistribution}
                genderAnalysis={genderAnalysis}
                topPerformers={topPerformers}
                coreVsElective={coreVsElective}
                privateFeeSummary={privateFeeSummary}
                onOpenInsights={() => setActiveView("insights")}
              />
            )}

            {activeView === "subjects" && (
              <AnalyticsSubjectsTab
                subjectPerformance={subjectPerformance}
                subjectGenderComparison={subjectGenderComparison}
                sbaVsExam={sbaVsExam}
                sbaCategoryMastery={sbaCategoryMastery}
                subjectInsights={subjectInsights}
                subjectVariance={subjectVariance}
              />
            )}

            {activeView === "demographics" && (
              <AnalyticsDemographicsTab
                genderAnalysis={genderAnalysis}
                attendanceInsights={attendanceInsights}
                totalAttendanceDays={settings.totalAttendanceDays}
                attendanceByGender={attendanceByGender}
                performanceByAge={performanceByAge}
                ageDistribution={ageDistribution}
              />
            )}

            {activeView === "insights" && (
              <AnalyticsInsightsTab
                classStory={classStory}
                copiedBrief={copiedBrief}
                onCopyStaffBrief={handleCopyStaffBrief}
                onInspectSubject={(subjectName) => {
                  setFilters((prev) => ({ ...prev, subjectFilter: subjectName }));
                  setActiveView("subjects");
                }}
                borderlineStudents={borderlineStudents}
                sbaVsExam={sbaVsExam}
                atRiskStudents={atRiskStudents}
                onReviewStudents={() => navigate({ to: "/" })}
                performanceQuartiles={performanceQuartiles}
                attendanceInsights={attendanceInsights}
                classMetrics={classMetrics}
                subjectInsights={subjectInsights}
                genderAnalysis={genderAnalysis}
              />
            )}

            {activeView === "compare" && (
              <AnalyticsCompareTab
                students={students}
                settings={settings}
                baseline={compareBaseline}
                onSetBaseline={setCompareBaseline}
                onClearBaseline={() => {
                  setCompareBaseline(null);
                  setCompareManualPairs([]);
                  setCompareModeOverride("auto");
                  setCompareExcludeDemo(false);
                  setCompareIncludePending(false);
                }}
                manualPairs={compareManualPairs}
                onManualPairsChange={setCompareManualPairs}
                modeOverride={compareModeOverride}
                onModeOverrideChange={setCompareModeOverride}
                excludeDemoStudents={compareExcludeDemo}
                onExcludeDemoChange={setCompareExcludeDemo}
                includePendingStudents={compareIncludePending}
                onIncludePendingChange={setCompareIncludePending}
                showToast={showToast}
              />
            )}
          </div>
        </div>
      </main>

      {(activeView === "compare" || filteredStudents.length > 0) && <ScrollButton />}

      <PdfExportModal {...pdfModalProps} />
    </div>
  );
};

export default Analytics;
