// src/pages/Analytics.tsx
import React, { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  Download,
  FileText,
  Filter,
  Info,
  Layers,
  X,
} from "lucide-react";
import {
  useOptionalSchoolWorkspace,
  useSchoolSettings,
  useSchoolStudents,
} from "../hooks/useSchoolData";
import {
  AnalyticsCompareTab,
  type CompareViewMode,
  type LoadedBaselineDataset,
} from "../components/analytics/AnalyticsCompareTab";
import {
  DEFAULT_MULTI_TERM_STATE,
  type MultiTermCompareState,
} from "../components/analytics/compare/compareShared";
import { AnalyticsDemographicsTab } from "../components/analytics/AnalyticsDemographicsTab";
import { AnalyticsInsightsTab } from "../components/analytics/AnalyticsInsightsTab";
import { AnalyticsOverviewTab } from "../components/analytics/AnalyticsOverviewTab";
import { AnalyticsStreamsTab } from "../components/analytics/AnalyticsStreamsTab";
import { AnalyticsSubjectsTab } from "../components/analytics/AnalyticsSubjectsTab";
import {
  ANALYTICS_VIEWS,
  LEVEL_ANALYTICS_VIEWS,
  type AnalyticsViewId,
} from "../components/analytics/analyticsShared";
import { LevelGroupModal } from "../components/workspace/LevelGroupModal";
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
import type { ProcessedStudent, SchoolSettings } from "../types";
import { processStudent } from "../utils/gradeCalculator";
import { stripDerivedStudentFields } from "../utils/studentSanitizer";
import { exportAnalyticsAsPDF, exportAnalyticsData } from "../utils/analyticsExport";
import { exportCombinedLevelCSV } from "../utils/export";
import { setPendingCombinedBroadsheet } from "../utils/broadsheetSession";
import {
  findLevelGroupForClass,
  formatLevelGroupStreamShortLabel,
  loadWorkspaceStreamsReadOnly,
} from "../utils/levelGroupData";
import {
  combineClassDatasets,
  type CombinedRankCriterion,
  type CombineStreamInput,
} from "../utils/levelRanking";
import { buildAnalyticsPdfFilename, generateBlocksPdfFile } from "../utils/pdfPrint";
import { captureEvent } from "../utils/analytics";
import { markPrintStarted } from "../utils/printHandler";
import { useToast } from "../hooks/useToast";

export const Analytics: React.FC = () => {
  const navigate = useNavigate();
  const students = useSchoolStudents();
  const settings = useSchoolSettings();
  const workspace = useOptionalSchoolWorkspace();
  const { showToast } = useToast();
  const [filters, setFilters] = useState<AnalyticsFilters>({
    gender: "All",
    performanceLevel: "All",
    subjectFilter: "All",
    scoreRange: { min: 0, max: 100 },
  });
  const [activeView, setActiveView] = useState<AnalyticsViewId>("overview");
  const [analyticsScope, setAnalyticsScope] = useState<"class" | "level">("class");
  const [levelRankBy, setLevelRankBy] = useState<CombinedRankCriterion>("average");
  const [levelProceedWithWarnings, setLevelProceedWithWarnings] = useState(false);
  const [showLevelGroupModal, setShowLevelGroupModal] = useState(false);
  const [levelLoadResult, setLevelLoadResult] = useState<{
    key: string | null;
    streams: CombineStreamInput[];
    failedClassNames: string[];
  }>({ key: null, streams: [], failedClassNames: [] });
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [compareViewMode, setCompareViewMode] = useState<CompareViewMode>("head_to_head");
  const [multiTermState, setMultiTermState] = useState<MultiTermCompareState>(
    DEFAULT_MULTI_TERM_STATE,
  );
  const [compareBaseline, setCompareBaseline] = useState<LoadedBaselineDataset | null>(null);
  const [compareManualPairs, setCompareManualPairs] = useState<ManualStudentPair[]>([]);
  const [compareModeOverride, setCompareModeOverride] = useState<ComparisonMode>("auto");
  const [compareExcludeDemo, setCompareExcludeDemo] = useState(false);
  const [compareIncludePending, setCompareIncludePending] = useState(false);
  const analyticsHeaderRef = useRef<HTMLDivElement>(null);
  const analyticsContentRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<AnalyticsViewId, HTMLButtonElement | null>>>({});
  const tabsIdPrefix = useId();

  const activeLevelGroup = findLevelGroupForClass(
    workspace?.workspaceIndex,
    workspace?.activeClassId,
  );
  const hasLevelGroup = Boolean(activeLevelGroup && activeLevelGroup.classIds.length >= 2);
  const activeGroupKey = hasLevelGroup && activeLevelGroup ? activeLevelGroup.id : null;

  const [prevGroupKey, setPrevGroupKey] = useState<string | null>(activeGroupKey);
  if (activeGroupKey !== prevGroupKey) {
    setPrevGroupKey(activeGroupKey);
    setLevelProceedWithWarnings(false);
    if (!activeGroupKey) {
      setAnalyticsScope("class");
      if (activeView === "streams") {
        setActiveView("overview");
      }
    }
  }

  const activeWorkspaceClassId = workspace?.activeClassId;
  const [prevWorkspaceClassId, setPrevWorkspaceClassId] = useState<string | undefined>(
    activeWorkspaceClassId,
  );
  if (activeWorkspaceClassId !== prevWorkspaceClassId) {
    setPrevWorkspaceClassId(activeWorkspaceClassId);
    setMultiTermState(DEFAULT_MULTI_TERM_STATE);
  }

  const isLevelScope = analyticsScope === "level" && hasLevelGroup && Boolean(activeLevelGroup);
  const expectedLevelKey =
    isLevelScope && activeLevelGroup && workspace
      ? `${activeLevelGroup.id}:${activeLevelGroup.updatedAt}:${activeLevelGroup.classIds.join(",")}:${workspace.activeClassId}`
      : null;

  useEffect(() => {
    if (!isLevelScope || !activeLevelGroup || !workspace || !expectedLevelKey) return;
    let cancelled = false;

    void loadWorkspaceStreamsReadOnly({
      classIds: activeLevelGroup.classIds,
      activeClassId: workspace.activeClassId,
      activeStudents: students,
      activeSettings: settings,
      classesMeta: workspace.workspaceIndex.classes,
    })
      .then((res) => {
        if (!cancelled) {
          setLevelLoadResult({
            key: expectedLevelKey,
            streams: res.streams,
            failedClassNames: res.failedClassNames,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLevelLoadResult({
            key: expectedLevelKey,
            streams: [],
            failedClassNames: [activeLevelGroup.name],
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeLevelGroup, expectedLevelKey, isLevelScope, settings, students, workspace]);

  const isLoadingLevelStreams = Boolean(
    expectedLevelKey && levelLoadResult.key !== expectedLevelKey,
  );
  const levelLoadFailed =
    !isLoadingLevelStreams &&
    expectedLevelKey !== null &&
    levelLoadResult.failedClassNames.length > 0;

  const levelCombinedResult = useMemo(() => {
    if (!isLevelScope || !activeLevelGroup || isLoadingLevelStreams || levelLoadFailed) {
      return null;
    }
    return combineClassDatasets(levelLoadResult.streams, {
      rankBy: levelRankBy,
      proceedWithWarnings: levelProceedWithWarnings,
      subjectOverrides: activeLevelGroup.subjectOverrides,
      autoExcludeDemoWhenMixed: true,
    });
  }, [
    activeLevelGroup,
    isLevelScope,
    isLoadingLevelStreams,
    levelLoadFailed,
    levelLoadResult.streams,
    levelProceedWithWarnings,
    levelRankBy,
  ]);

  const isLevelBlockedOrLoading = Boolean(
    isLevelScope &&
      (isLoadingLevelStreams ||
        levelLoadFailed ||
        !levelCombinedResult ||
        levelCombinedResult.isBlocked),
  );

  const activeGroupMemberNames = useMemo(() => {
    if (!activeLevelGroup || !workspace) return [];
    const byId = new Map(workspace.workspaceIndex.classes.map((cls) => [cls.id, cls.name]));
    return activeLevelGroup.classIds.map((id) => byId.get(id) ?? id);
  }, [activeLevelGroup, workspace]);

  const levelStreamsShortLabel = useMemo(
    () =>
      activeLevelGroup
        ? formatLevelGroupStreamShortLabel(activeLevelGroup.name, activeGroupMemberNames)
        : "",
    [activeGroupMemberNames, activeLevelGroup],
  );

  const visibleViews = isLevelScope ? LEVEL_ANALYTICS_VIEWS : ANALYTICS_VIEWS;

  const handleScopeSwitch = (nextScope: "class" | "level") => {
    if (nextScope === analyticsScope) return;
    setAnalyticsScope(nextScope);
    setFilters((prev) => ({ ...prev, subjectFilter: "All" }));
    if (nextScope === "level") {
      setActiveView("streams");
    } else if (activeView === "streams") {
      setActiveView("overview");
    }
  };

  const handleViewTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      let nextIdx: number;
      if (e.key === "ArrowRight") {
        nextIdx = (index + 1) % visibleViews.length;
      } else if (e.key === "ArrowLeft") {
        nextIdx = (index - 1 + visibleViews.length) % visibleViews.length;
      } else if (e.key === "Home") {
        nextIdx = 0;
      } else {
        nextIdx = visibleViews.length - 1;
      }
      const nextView = visibleViews[nextIdx].id;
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

  const sourceStudents = useMemo<ProcessedStudent[]>(() => {
    if (isLevelScope) {
      if (!levelCombinedResult || levelCombinedResult.isBlocked) return [];
      return levelCombinedResult.rankedStudents;
    }
    return students;
  }, [isLevelScope, levelCombinedResult, students]);

  const effectiveSettings = useMemo<SchoolSettings>(
    () =>
      isLevelScope && activeLevelGroup
        ? {
            ...settings,
            className: activeLevelGroup.name,
            level: activeLevelGroup.level,
          }
        : settings,
    [activeLevelGroup, isLevelScope, settings],
  );

  // Filter students based on selected filters, scoping subjects when subjectFilter is active
  const filteredStudents = useMemo<ProcessedStudent[]>(() => {
    const subjectFilterActive = Boolean(filters.subjectFilter && filters.subjectFilter !== "All");
    return sourceStudents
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
          scoped = processStudent(
            { ...base, subjects: matchingSubjects },
            effectiveSettings.level,
          );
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
  }, [sourceStudents, filters, effectiveSettings]);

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
        ? calculateClassMetrics(analysisStudents, effectiveSettings)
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
    [activeView, analysisStudents, effectiveSettings],
  );

  const subjectPerformance = useMemo(
    () =>
      activeView === "subjects"
        ? calculateSubjectPerformance(analysisStudents, effectiveSettings)
        : [],
    [activeView, analysisStudents, effectiveSettings],
  );

  const scoreDistribution = useMemo(
    () =>
      activeView === "overview"
        ? calculateScoreDistribution(analysisStudents, effectiveSettings)
        : [],
    [activeView, analysisStudents, effectiveSettings],
  );

  const genderAnalysis = useMemo(
    () =>
      activeView === "overview" || activeView === "demographics" || activeView === "insights"
        ? calculateGenderAnalysis(analysisStudents, effectiveSettings)
        : { maleCount: 0, femaleCount: 0, maleAverage: 0, femaleAverage: 0, totalCount: 0 },
    [activeView, analysisStudents, effectiveSettings],
  );

  const topPerformers = useMemo(
    () => (activeView === "overview" ? getTopPerformers(analysisStudents, effectiveSettings, 5) : []),
    [activeView, analysisStudents, effectiveSettings],
  );

  const ageDistribution = useMemo(
    () => (activeView === "demographics" ? calculateAgeDistribution(filteredStudents) : []),
    [activeView, filteredStudents],
  );

  const subjectGenderComparison = useMemo(
    () =>
      activeView === "subjects"
        ? calculateSubjectGenderComparison(analysisStudents, effectiveSettings)
        : [],
    [activeView, analysisStudents, effectiveSettings],
  );

  const subjectInsights = useMemo(
    () =>
      activeView === "subjects" || activeView === "insights"
        ? calculateSubjectInsights(analysisStudents, effectiveSettings)
        : { strongest: [], weakest: [], needsAttention: [] },
    [activeView, analysisStudents, effectiveSettings],
  );

  const performanceQuartiles = useMemo(
    () =>
      activeView === "insights"
        ? calculatePerformanceQuartiles(analysisStudents, effectiveSettings)
        : { q1: 0, q2: 0, q3: 0, q4Count: 0, strugglingStudents: [] },
    [activeView, analysisStudents, effectiveSettings],
  );

  const gradeDistribution = useMemo(
    () =>
      activeView === "overview"
        ? calculateGradeDistribution(analysisStudents, effectiveSettings)
        : [],
    [activeView, analysisStudents, effectiveSettings],
  );

  const attendanceInsights = useMemo(
    () =>
      activeView === "demographics" || activeView === "insights"
        ? calculateAttendanceInsights(analysisStudents, effectiveSettings)
        : {
            averageAttendance: 0,
            perfectAttendance: 0,
            poorAttendance: 0,
            correlationWithPerformance: "neutral" as const,
            correlationCoefficient: 0,
          },
    [activeView, analysisStudents, effectiveSettings],
  );

  const atRiskStudents = useMemo(
    () => (activeView === "insights" ? calculateAtRiskStudents(analysisStudents, effectiveSettings) : []),
    [activeView, analysisStudents, effectiveSettings],
  );

  const performanceByAge = useMemo(
    () =>
      activeView === "demographics"
        ? calculatePerformanceByAge(analysisStudents, effectiveSettings)
        : [],
    [activeView, analysisStudents, effectiveSettings],
  );

  const subjectVariance = useMemo(
    () =>
      activeView === "subjects"
        ? calculateSubjectVariance(analysisStudents, effectiveSettings)
        : [],
    [activeView, analysisStudents, effectiveSettings],
  );

  const attendanceByGender = useMemo(
    () =>
      activeView === "demographics"
        ? calculateAttendanceByGender(filteredStudents, effectiveSettings)
        : { maleAttendanceRate: 0, femaleAttendanceRate: 0, attendanceRanges: [] },
    [activeView, filteredStudents, effectiveSettings],
  );

  const sbaVsExam = useMemo(
    () =>
      activeView === "subjects" || activeView === "insights"
        ? calculateSbaVsExamAnalysis(analysisStudents, effectiveSettings)
        : {
            available: false,
            classSbaAvgPercent: 0,
            classExamAvgPercent: 0,
            examUnderperformers: [],
            lowClassworkStudents: [],
            subjectBreakdown: [],
          },
    [activeView, analysisStudents, effectiveSettings],
  );

  const sbaCategoryMastery = useMemo(
    () => (activeView === "subjects" ? calculateSbaCategoryMastery(analysisStudents) : []),
    [activeView, analysisStudents],
  );

  const borderlineStudents = useMemo(
    () =>
      activeView === "insights"
        ? calculateBorderlineStudents(analysisStudents, effectiveSettings)
        : [],
    [activeView, analysisStudents, effectiveSettings],
  );

  const coreVsElective = useMemo(
    () =>
      activeView === "overview"
        ? calculateCoreVsElectiveStats(analysisStudents, effectiveSettings)
        : { coreAverage: 0, corePassRate: 0, electiveAverage: 0, electivePassRate: 0, aggregateBands: [] },
    [activeView, analysisStudents, effectiveSettings],
  );

  const privateFeeSummary = useMemo(
    () =>
      activeView === "overview" && effectiveSettings.schoolType === "PRIVATE"
        ? calculatePrivateFeeSummary(filteredStudents)
        : null,
    [activeView, filteredStudents, effectiveSettings.schoolType],
  );

  const classPulseHeadline = useMemo(
    () =>
      activeView === "overview"
        ? generateClassPulseHeadline(filteredStudents, effectiveSettings, classMetrics)
        : null,
    [activeView, filteredStudents, effectiveSettings, classMetrics],
  );

  const classStory = useMemo(
    () => (activeView === "insights" ? generateClassStory(filteredStudents, effectiveSettings) : null),
    [activeView, filteredStudents, effectiveSettings],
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
      `${analyticsScope}|${activeView}|${compareViewMode}|${levelRankBy}|${levelProceedWithWarnings}|${levelCombinedResult?.rankedStudents.length ?? 0}|${effectiveSettings.className || ""}|${JSON.stringify(filters)}|${filteredStudents
        .map((s) => `${s.id}:${s.totalScore ?? 0}`)
        .join(",")}|${compareBaseline?.loadId ?? ""}|${compareBaseline?.students.length ?? 0}|${compareModeOverride}|${compareExcludeDemo}|${compareIncludePending}|${compareManualPairs
        .map((p) => `${p.baselineStudentId}:${p.currentStudentId}`)
        .join(",")}|${multiTermState.selectedSnapshotIds?.join(",") ?? "auto"}|${multiTermState.includeCurrentTerm}|${multiTermState.modeOverride}|${multiTermState.excludeDemoStudents}|${multiTermState.includePendingStudents}|${multiTermState.manualLinks
        .map((l) => `${l.sourceCheckpointId}:${l.sourceStudentId}-${l.targetCheckpointId}:${l.targetStudentId}`)
        .join(",")}`,
    [
      analyticsScope,
      activeView,
      compareViewMode,
      levelRankBy,
      levelProceedWithWarnings,
      levelCombinedResult?.rankedStudents.length,
      effectiveSettings.className,
      filters,
      filteredStudents,
      compareBaseline,
      compareModeOverride,
      compareExcludeDemo,
      compareIncludePending,
      compareManualPairs,
      multiTermState,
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
        filename: buildAnalyticsPdfFilename(effectiveSettings.className, activeView),
        onProgress,
        signal,
      });
    },
    [effectiveSettings.className, activeView],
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
        students_count: activeView === "streams" ? sourceStudents.length : filteredStudents.length,
        school_level: settings.level || "unknown",
      });
    } catch (err) {
      console.error("Export PDF failed:", err);
      showToast("Failed to export PDF", "error");
    }
  };

  const handleExportCombinedCsv = useCallback(() => {
    if (!levelCombinedResult || !activeLevelGroup || levelCombinedResult.rankedStudents.length === 0) {
      return;
    }
    try {
      const safeLabel =
        activeLevelGroup.name
          .trim()
          .replace(/[^a-zA-Z0-9_-]+/g, "_")
          .replace(/^_+|_+$/g, "") || "Combined_Level";
      const fileName = `${safeLabel}_Combined_Broadsheet_${new Date().toISOString().split("T")[0]}`;
      exportCombinedLevelCSV(levelCombinedResult.rankedStudents, {
        mode: "summary",
        fileName,
        subjectNames: levelCombinedResult.subjectColumns,
        examType: levelCombinedResult.examType ?? "TERMLY",
        level: levelCombinedResult.schoolLevel ?? activeLevelGroup.level,
      });
      showToast(
        `Exported ${activeLevelGroup.name} combined CSV (${levelCombinedResult.rankedStudents.length} students)`,
        "success",
      );
      captureEvent("Class_Tool_Used", {
        tool: "combined_broadsheet_csv_export",
        students_count: levelCombinedResult.rankedStudents.length,
        streams_count: levelCombinedResult.includedStreamCount,
        school_level: levelCombinedResult.schoolLevel || "unknown",
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to export combined CSV", "error");
    }
  }, [activeLevelGroup, levelCombinedResult, showToast]);

  const handlePrintCombinedBroadsheet = useCallback(() => {
    if (!levelCombinedResult || !activeLevelGroup || levelCombinedResult.rankedStudents.length === 0) {
      return;
    }
    const headerSettings = settings.schoolName?.trim()
      ? settings
      : (levelLoadResult.streams[0]?.settings ?? settings);
    setPendingCombinedBroadsheet({
      groupLabel: activeLevelGroup.name,
      result: levelCombinedResult,
      headerSettings,
      initialRankBy: levelCombinedResult.effectiveRankBy,
      returnTo: "/analytics",
    });
    void navigate({ to: "/print-broadsheet", search: { source: "combined" } });
  }, [activeLevelGroup, levelCombinedResult, levelLoadResult.streams, navigate, settings]);

  const handleExportData = () => {
    if (isLevelScope) {
      handleExportCombinedCsv();
      return;
    }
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
    sourceStudents.forEach((student) => {
      student.subjects.forEach((subject) => subjects.add(subject.name));
    });
    return Array.from(subjects).sort();
  }, [sourceStudents]);

  const isEmptyClassWithLevelGroup =
    !isLevelScope && hasLevelGroup && Boolean(activeLevelGroup) && students.length === 0;

  if (students.length === 0 && !hasLevelGroup) {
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
                  {isLevelScope && activeLevelGroup
                    ? activeView === "streams"
                      ? `Level insights for ${activeLevelGroup.name} • ${sourceStudents.length} ${sourceStudents.length === 1 ? "student" : "students"} across ${levelCombinedResult?.includedStreamCount ?? activeLevelGroup.classIds.length} streams`
                      : `Level insights for ${activeLevelGroup.name} • ${filteredStudents.length} of ${sourceStudents.length} students`
                    : activeView === "compare"
                      ? `Deep insights for ${settings.className || "your class"} • ${students.length} ${students.length === 1 ? "student" : "students"} (full class comparison)`
                      : `Deep insights for ${settings.className || "your class"} • ${filteredStudents.length} of ${students.length} students`}
                </p>
              </div>
            </div>

            {/* Export & Combine Buttons */}
            <div className="flex flex-wrap items-center gap-2" data-no-print="true">
              {!hasLevelGroup && workspace && workspace.workspaceIndex.classes.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setShowLevelGroupModal(true)}
                  data-record="true"
                  className="border-border-strong bg-surface text-secondary hover:bg-subtle flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold shadow-sm transition-all active:scale-95 sm:gap-2 sm:text-sm sm:font-medium"
                >
                  <Layers size={16} className="text-primary-text" />
                  <span>Group Parallel Classes</span>
                </button>
              )}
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
                  disabled={isLevelScope && (!levelCombinedResult || levelCombinedResult.rankedStudents.length === 0)}
                  data-record="true"
                  className="border-border-strong bg-surface text-secondary hover:bg-subtle flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold shadow-sm transition-all active:scale-95 disabled:opacity-50 sm:gap-2 sm:text-sm sm:font-medium"
                  title="Export analytics data as CSV"
                >
                  <FileText size={16} />
                  <span className="sm:hidden">CSV</span>
                  <span className="hidden sm:inline">
                    {isLevelScope ? "Export Combined CSV" : "Export CSV"}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportPDF}
                disabled={
                  isEmptyClassWithLevelGroup ||
                  (isLevelScope &&
                    (isLevelBlockedOrLoading ||
                      (levelCombinedResult?.rankedStudents.length ?? 0) === 0))
                }
                data-record="true"
                className="bg-primary hover:bg-primary/90 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white shadow-sm transition-all active:scale-95 disabled:opacity-50 sm:gap-2 sm:text-sm sm:font-medium"
                title="Export analytics as PDF"
              >
                <Download size={16} />
                <span className="sm:hidden">PDF</span>
                <span className="hidden sm:inline">Export PDF</span>
              </button>
            </div>
          </div>

          {/* Scope Switcher (Active Class vs Level Group) */}
          {hasLevelGroup && activeLevelGroup && (
            <div
              className="border-border bg-surface mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2 shadow-2xs"
              data-no-print="true"
            >
              <div
                role="group"
                aria-label="Analytics scope"
                className="flex flex-wrap items-center gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => handleScopeSwitch("class")}
                  aria-pressed={!isLevelScope}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    !isLevelScope
                      ? "bg-primary text-white shadow-xs"
                      : "text-secondary hover:bg-subtle hover:text-main"
                  }`}
                >
                  This Class: {settings.className || workspace?.activeClassMeta.name || "Current Class"}
                </button>
                <button
                  type="button"
                  onClick={() => handleScopeSwitch("level")}
                  aria-pressed={isLevelScope}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    isLevelScope
                      ? "bg-primary text-white shadow-xs"
                      : "text-secondary hover:bg-subtle hover:text-main"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>
                    Level Group: All {activeLevelGroup.name} ({levelStreamsShortLabel})
                  </span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowLevelGroupModal(true)}
                data-record="true"
                className="text-primary-text px-2 py-1 text-xs font-bold hover:underline"
              >
                Manage Group
              </button>
            </div>
          )}
        </div>

        {/* View Toggle & Mobile Filter Button */}
        <div className="mb-4 flex flex-col gap-3 sm:mb-6 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Analytics views"
            className="no-scrollbar flex gap-2 overflow-x-auto pb-1"
          >
            {visibleViews.map((view, idx) => {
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

          {activeView !== "compare" &&
            activeView !== "streams" &&
            !isEmptyClassWithLevelGroup &&
            !isLevelBlockedOrLoading && (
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
          {activeView !== "compare" &&
            activeView !== "streams" &&
            !isEmptyClassWithLevelGroup &&
            !isLevelBlockedOrLoading && (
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
              activeView === "compare" ||
              activeView === "streams" ||
              isEmptyClassWithLevelGroup ||
              isLevelBlockedOrLoading
                ? "lg:col-span-4"
                : "lg:col-span-3"
            }`}
          >
            {isLevelScope && isLoadingLevelStreams && (
              <Card padding="lg" className="text-center">
                <p className="text-muted text-sm font-semibold">
                  Loading grouped streams for {activeLevelGroup?.name}...
                </p>
              </Card>
            )}

            {isLevelScope && levelLoadFailed && (
              <Card padding="md" className="border-red-200 bg-red-50 dark:border-red-800/70 dark:bg-red-950/50">
                <div className="flex items-start gap-2.5 text-xs text-red-900 dark:text-red-200">
                  <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    Could not read all classes in this level group (
                    {levelLoadResult.failedClassNames.join(", ")}).
                  </p>
                </div>
              </Card>
            )}

            {isLevelScope && levelCombinedResult && levelCombinedResult.hardBlocks.length > 0 && (
              <Card padding="md" className="space-y-2 border-red-200 bg-red-50 dark:border-red-800/70 dark:bg-red-950/50">
                {levelCombinedResult.hardBlocks.map((block) => (
                  <div
                    key={block.code}
                    className="flex items-start gap-2 text-xs text-red-900 dark:text-red-200"
                  >
                    <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-bold">{block.message}</p>
                      <p className="mt-0.5 opacity-90">{block.affectedStreams.join(" • ")}</p>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setShowLevelGroupModal(true)}
                  className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800"
                >
                  Edit Level Group
                </button>
              </Card>
            )}

            {isLevelScope &&
              levelCombinedResult &&
              levelCombinedResult.hardBlocks.length === 0 &&
              levelCombinedResult.requiresConfirmation &&
              !levelProceedWithWarnings && (
                <Card
                  padding="md"
                  className="space-y-2.5 border-amber-200 bg-amber-50 dark:border-amber-800/70 dark:bg-amber-950/50"
                >
                  {levelCombinedResult.warnings.map((warning) => (
                    <div
                      key={warning.code}
                      className="flex items-start gap-2 text-xs text-amber-950 dark:text-amber-200"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-bold">{warning.message}</p>
                        <p className="mt-0.5 opacity-90">{warning.affectedStreams.join(" • ")}</p>
                      </div>
                    </div>
                  ))}
                  <label className="flex cursor-pointer items-center gap-2 border-t border-amber-300/60 pt-2 text-xs font-bold text-amber-950 dark:border-amber-700/60 dark:text-amber-200">
                    <input
                      type="checkbox"
                      checked={levelProceedWithWarnings}
                      onChange={(e) => setLevelProceedWithWarnings(e.target.checked)}
                      className="accent-primary h-4 w-4 rounded"
                    />
                    <span data-record="true">
                      Proceed anyway — show combined level analytics despite differences
                    </span>
                  </label>
                </Card>
              )}

            {isLevelScope &&
              levelCombinedResult &&
              !levelCombinedResult.isBlocked &&
              levelCombinedResult.autoExcludedDemoCount > 0 && (
                <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-200">
                  <Info className="h-4 w-4 shrink-0" />
                  <span>
                    Excluded <strong>{levelCombinedResult.autoExcludedDemoCount}</strong> sample{" "}
                    <code>demo-</code> student
                    {levelCombinedResult.autoExcludedDemoCount === 1 ? "" : "s"} because real
                    students are present in this Level Group.
                  </span>
                </div>
              )}

            {activeView !== "compare" &&
              activeView !== "streams" &&
              !isLevelBlockedOrLoading &&
              filteredStudents.length > 0 &&
              gradedStudents.length === 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                <span>
                  No recorded scores yet for the current selection ({filteredStudents.length}{" "}
                  ungraded student{filteredStudents.length === 1 ? "" : "s"}). Enter scores to
                  unlock performance metrics.
                </span>
              </div>
            )}

            {activeView !== "compare" &&
              activeView !== "streams" &&
              !isLevelBlockedOrLoading &&
              ungradedStudents.length > 0 &&
              gradedStudents.length > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                <span>
                  Analyzing <strong>{gradedStudents.length}</strong> graded student
                  {gradedStudents.length === 1 ? "" : "s"} ({ungradedStudents.length} ungraded
                  excluded from averages).
                </span>
              </div>
            )}

            {activeView === "streams" &&
              isLevelScope &&
              activeLevelGroup &&
              levelCombinedResult &&
              !levelCombinedResult.isBlocked && (
                <AnalyticsStreamsTab
                  groupName={activeLevelGroup.name}
                  result={levelCombinedResult}
                  onRankByChange={setLevelRankBy}
                  onExportCsv={handleExportCombinedCsv}
                  onPrintBroadsheet={handlePrintCombinedBroadsheet}
                  onEditGroup={() => setShowLevelGroupModal(true)}
                />
              )}

            {isLevelBlockedOrLoading ? null : isEmptyClassWithLevelGroup &&
              activeLevelGroup &&
              activeView !== "compare" ? (
              <Card padding="lg" className="text-center">
                <Layers size={44} className="text-primary-text mx-auto mb-3" />
                <h2 className="text-main mb-2 text-lg font-bold sm:text-xl">
                  No Students in {settings.className || workspace?.activeClassMeta.name || "This Class"} Yet
                </h2>
                <p className="text-muted mx-auto max-w-md text-sm">
                  Add students on Home or switch to your grouped {activeLevelGroup.name} analytics
                  to inspect parallel streams.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleScopeSwitch("level")}
                    className="bg-primary hover:bg-primary/90 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all active:scale-95"
                  >
                    <Layers className="h-4 w-4" />
                    <span>
                      Switch to Level Group: All {activeLevelGroup.name} ({levelStreamsShortLabel})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate({ to: "/" })}
                    data-record="true"
                    className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-bold shadow-xs transition-all active:scale-95"
                  >
                    Go to Home
                  </button>
                </div>
              </Card>
            ) : (
              <>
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
                totalAttendanceDays={effectiveSettings.totalAttendanceDays}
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
              </>
            )}

            {activeView === "compare" && (
              <AnalyticsCompareTab
                students={students}
                settings={settings}
                compareViewMode={compareViewMode}
                onCompareViewModeChange={setCompareViewMode}
                multiTermState={multiTermState}
                onMultiTermStateChange={setMultiTermState}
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

      {workspace && (
        <LevelGroupModal
          isOpen={showLevelGroupModal}
          onClose={() => setShowLevelGroupModal(false)}
          initialGroupId={activeLevelGroup?.id}
        />
      )}
    </div>
  );
};

export default Analytics;
