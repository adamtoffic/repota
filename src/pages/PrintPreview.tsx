import { Link, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Printer, AlertCircle, Image, Palette, X } from "lucide-react";
import {
  useOptionalSchoolWorkspace,
  useSchoolActions,
  useSchoolSettings,
  useSchoolStudents,
} from "../hooks/useSchoolData";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageLoader } from "../components/PageLoader";
import { PdfExportModal } from "../components/PdfExportModal";
import { ScrollButton } from "../components/ScrollButton";
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import {
  parseHydratedSettingsValue,
  parseHydratedStudentsValue,
  resolveClassSettingsStorageKey,
  resolveClassStudentsStorageKey,
} from "../context/school/schoolStorageHelpers";
import { usePdfShareFlow } from "../hooks/usePdfShareFlow";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import { getTemplateById } from "../templates/registry";
import type { PrintMode, ProcessedStudent, RankingScope, SchoolSettings } from "../types";
import { assignPositions, assignSubjectPositions, processStudent } from "../utils/gradeCalculator";
import { loadFromStorageResult } from "../utils/idbStorage";
import { findLevelGroupForClass, loadWorkspaceStreamsReadOnly } from "../utils/levelGroupData";
import { enrichStudentsWithLevelRanking, type CombineStreamInput } from "../utils/levelRanking";
import { buildPdfFilename, generateReportsPdfFile } from "../utils/pdfPrint";
import { captureEvent } from "../utils/analytics";
import { markPrintStarted } from "../utils/printHandler";
import { resolvePositionVisibility } from "../utils/privateSchoolFees";
import { assignClassHeadmasterRemarks } from "../utils/remarkGenerator";
import {
  isDemoStudent,
  trackReportPrint,
  type PrintChannel,
  type PrintScope,
} from "../utils/reportAnalytics";
import { stripDerivedStudentFields } from "../utils/studentSanitizer";
import { isStudentPending } from "../utils/studentValidation";

const PRINT_TRIGGER_COOLDOWN_MS = 1500;
const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
const EMPTY_STUDENTS: ProcessedStudent[] = [];

export function PrintPreview() {
  const activeStudents = useSchoolStudents();
  const activeSettings = useSchoolSettings();
  const workspace = useOptionalSchoolWorkspace();
  const { switchClass, setSettings } = useSchoolActions();
  const activeClassId = workspace?.activeClassId ?? DEFAULT_CLASS_ID;
  const { id, classId: searchClassId } = useSearch({ from: "/print" });

  // Pin this tab to the URL classId (or the class active when /print mounted) so switching
  // classes in another tab never flips an open print session mid-print (Locked Decision D19).
  const [mountedActiveClassId, setMountedActiveClassId] = useState(activeClassId);
  const effectivePinnedClassId = searchClassId ?? mountedActiveClassId;
  const isPinnedToSiblingClass = effectivePinnedClassId !== activeClassId;

  const [cachedActiveSnapshot, setCachedActiveSnapshot] = useState<{
    classId: string;
    students: ProcessedStudent[];
    settings: SchoolSettings;
  }>(() => ({
    classId: activeClassId,
    students: activeStudents,
    settings: activeSettings,
  }));

  if (
    !isPinnedToSiblingClass &&
    (cachedActiveSnapshot.classId !== activeClassId ||
      cachedActiveSnapshot.students !== activeStudents ||
      cachedActiveSnapshot.settings !== activeSettings)
  ) {
    setCachedActiveSnapshot({
      classId: activeClassId,
      students: activeStudents,
      settings: activeSettings,
    });
  }

  const [pinnedClassData, setPinnedClassData] = useState<{
    classId: string;
    students: ProcessedStudent[];
    settings: SchoolSettings;
    notFound?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isPinnedToSiblingClass) return;
    let cancelled = false;
    const targetClassId = effectivePinnedClassId;

    void (async () => {
      try {
        const [stuRes, cfgRes] = await Promise.all([
          loadFromStorageResult<unknown[]>(resolveClassStudentsStorageKey(targetClassId)),
          loadFromStorageResult<Record<string, unknown>>(
            resolveClassSettingsStorageKey(targetClassId),
          ),
        ]);
        if (cancelled) return;

        const existsInWorkspace = workspace?.workspaceIndex.classes.some(
          (cls) => cls.id === targetClassId,
        );
        if (stuRes.status === "empty" && cfgRes.status === "empty" && !existsInWorkspace) {
          setPinnedClassData({
            classId: targetClassId,
            students: [],
            settings: DEFAULT_FACTORY_SETTINGS,
            notFound: true,
          });
          return;
        }
        if (stuRes.status === "error" || cfgRes.status === "error") {
          setPinnedClassData({
            classId: targetClassId,
            students: [],
            settings: DEFAULT_FACTORY_SETTINGS,
            notFound: true,
          });
          return;
        }

        const rawStudents =
          stuRes.status === "found" ? (parseHydratedStudentsValue(stuRes.value, true) ?? []) : [];
        const parsedSettings =
          cfgRes.status === "found"
            ? (parseHydratedSettingsValue(cfgRes.value, "pinned print") ?? DEFAULT_FACTORY_SETTINGS)
            : DEFAULT_FACTORY_SETTINGS;

        const processed = assignPositions(
          assignSubjectPositions(rawStudents.map((s) => processStudent(s, parsedSettings.level))),
          parsedSettings,
        );
        setPinnedClassData({
          classId: targetClassId,
          students: processed,
          settings: parsedSettings,
          notFound: false,
        });
      } catch {
        if (!cancelled) {
          setPinnedClassData({
            classId: targetClassId,
            students: [],
            settings: DEFAULT_FACTORY_SETTINGS,
            notFound: true,
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [effectivePinnedClassId, isPinnedToSiblingClass, workspace?.workspaceIndex.classes]);

  const resolvedPinnedSnapshot = isPinnedToSiblingClass
    ? pinnedClassData?.classId === effectivePinnedClassId
      ? pinnedClassData
      : cachedActiveSnapshot.classId === effectivePinnedClassId
        ? { ...cachedActiveSnapshot, notFound: false }
        : null
    : { classId: activeClassId, students: activeStudents, settings: activeSettings, notFound: false };

  const students = resolvedPinnedSnapshot?.students ?? EMPTY_STUDENTS;
  const settings = resolvedPinnedSnapshot?.settings ?? activeSettings;
  const isPinnedLoading = isPinnedToSiblingClass && resolvedPinnedSnapshot === null;
  const isPinnedNotFound = Boolean(resolvedPinnedSnapshot?.notFound);

  const [printMode, setPrintMode] = useState<PrintMode>("color");
  const [printFilter, setPrintFilter] = useState<"all" | "ready">("all");
  const [previewZoom, setPreviewZoom] = useState<"fit" | "full">("fit");
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1024,
  );
  const [photoWarningDismissed, setPhotoWarningDismissed] = useState(false);
  const [activeCardIndex, setActiveCardIndex] = useState(1);
  const printAreaRef = useRef<HTMLElement>(null);

  const memberLevelGroup = useMemo(
    () => findLevelGroupForClass(workspace?.workspaceIndex, effectivePinnedClassId),
    [effectivePinnedClassId, workspace?.workspaceIndex],
  );
  const hasLevelGroup = Boolean(memberLevelGroup && memberLevelGroup.classIds.length >= 2);
  const { showClassPositionHeader, showClassPositionSummary, showSubjectPosition } =
    resolvePositionVisibility(settings);
  const hasAnyPositionVisible =
    showClassPositionHeader || showClassPositionSummary || showSubjectPosition;
  const showRankDisplayControl = hasLevelGroup && hasAnyPositionVisible;

  const [rankingScopeOverride, setRankingScopeOverride] = useState<{
    classId: string;
    value: RankingScope;
  } | null>(null);
  const [useLevelSubjectPosOverride, setUseLevelSubjectPosOverride] = useState<{
    classId: string;
    value: boolean;
  } | null>(null);

  const effectiveRankingScope: RankingScope = showRankDisplayControl
    ? (rankingScopeOverride?.classId === effectivePinnedClassId
        ? rankingScopeOverride.value
        : undefined) ??
      settings.rankingScope ??
      "class"
    : "class";
  const effectiveUseLevelSubjectPosition =
    (useLevelSubjectPosOverride?.classId === effectivePinnedClassId
      ? useLevelSubjectPosOverride.value
      : undefined) ?? Boolean(settings.useLevelSubjectPosition);

  const effectiveSettings = useMemo<SchoolSettings>(
    () => ({
      ...settings,
      rankingScope: effectiveRankingScope,
      useLevelSubjectPosition: effectiveUseLevelSubjectPosition,
    }),
    [effectiveRankingScope, effectiveUseLevelSubjectPosition, settings],
  );

  const handleRankingScopeChange = useCallback(
    (nextScope: RankingScope) => {
      setRankingScopeOverride({ classId: effectivePinnedClassId, value: nextScope });
      if (!isPinnedToSiblingClass) {
        setSettings((prev) =>
          prev.rankingScope === nextScope ? prev : { ...prev, rankingScope: nextScope },
        );
      }
    },
    [effectivePinnedClassId, isPinnedToSiblingClass, setSettings],
  );

  const handleUseLevelSubjectPosChange = useCallback(
    (nextVal: boolean) => {
      setUseLevelSubjectPosOverride({ classId: effectivePinnedClassId, value: nextVal });
      if (!isPinnedToSiblingClass) {
        setSettings((prev) =>
          Boolean(prev.useLevelSubjectPosition) === nextVal
            ? prev
            : { ...prev, useLevelSubjectPosition: nextVal },
        );
      }
    },
    [effectivePinnedClassId, isPinnedToSiblingClass, setSettings],
  );

  const [loadedLevelStreams, setLoadedLevelStreams] = useState<{
    key: string;
    streams: CombineStreamInput[];
    failedClassNames: string[];
  } | null>(null);
  const [proceedWithLevelWarnings, setProceedWithLevelWarnings] = useState<{
    key: string;
    confirmed: boolean;
  } | null>(null);

  const needsLevelStreams = showRankDisplayControl && effectiveRankingScope !== "class";
  const streamsCacheKey =
    memberLevelGroup && showRankDisplayControl
      ? `${memberLevelGroup.id}|${memberLevelGroup.updatedAt}|${effectivePinnedClassId}|${workspace?.workspaceIndex.updatedAt ?? ""}`
      : null;
  const isLevelWarningsConfirmed = Boolean(
    streamsCacheKey &&
      proceedWithLevelWarnings?.key === streamsCacheKey &&
      proceedWithLevelWarnings.confirmed,
  );

  useEffect(() => {
    if (!needsLevelStreams || !memberLevelGroup || !streamsCacheKey) return;
    if (loadedLevelStreams?.key === streamsCacheKey) return;
    let cancelled = false;

    void loadWorkspaceStreamsReadOnly({
      classIds: memberLevelGroup.classIds,
      activeClassId: effectivePinnedClassId,
      activeStudents: students,
      activeSettings: settings,
      classesMeta: workspace?.workspaceIndex.classes ?? [],
    })
      .then((res) => {
        if (!cancelled) {
          setLoadedLevelStreams({
            key: streamsCacheKey,
            streams: res.streams,
            failedClassNames: res.failedClassNames,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedLevelStreams({
            key: streamsCacheKey,
            streams: [],
            failedClassNames: [memberLevelGroup.name],
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    effectivePinnedClassId,
    loadedLevelStreams?.key,
    memberLevelGroup,
    needsLevelStreams,
    settings,
    streamsCacheKey,
    students,
    workspace?.workspaceIndex.classes,
  ]);

  const matchingLoadedStreams =
    streamsCacheKey && loadedLevelStreams?.key === streamsCacheKey ? loadedLevelStreams : null;
  const isLoadingLevelStreams = Boolean(needsLevelStreams && matchingLoadedStreams === null);

  const levelEnrichment = useMemo(() => {
    if (
      !needsLevelStreams ||
      !memberLevelGroup ||
      !matchingLoadedStreams ||
      matchingLoadedStreams.failedClassNames.length > 0
    ) {
      return null;
    }

    const freshClassStream: CombineStreamInput = {
      streamId: effectivePinnedClassId,
      streamName: settings.className?.trim() || effectivePinnedClassId,
      students: students.map(stripDerivedStudentFields),
      settings,
      source: "workspace",
      included: true,
    };
    const mergedStreams = matchingLoadedStreams.streams.some(
      (stream) => stream.streamId === effectivePinnedClassId,
    )
      ? matchingLoadedStreams.streams.map((stream) =>
          stream.streamId === effectivePinnedClassId ? freshClassStream : stream,
        )
      : [...matchingLoadedStreams.streams, freshClassStream];

    return enrichStudentsWithLevelRanking({
      classId: effectivePinnedClassId,
      classStudents: students,
      streams: mergedStreams,
      levelGroup: memberLevelGroup,
      proceedWithWarnings: isLevelWarningsConfirmed,
    });
  }, [
    effectivePinnedClassId,
    isLevelWarningsConfirmed,
    matchingLoadedStreams,
    memberLevelGroup,
    needsLevelStreams,
    settings,
    students,
  ]);

  const levelLoadFailedNames = matchingLoadedStreams?.failedClassNames ?? [];
  const hasLevelHardBlock = Boolean(
    levelLoadFailedNames.length > 0 || (levelEnrichment && levelEnrichment.hardBlocks.length > 0),
  );
  const needsLevelWarningConfirm = Boolean(
    levelEnrichment &&
      levelEnrichment.hardBlocks.length === 0 &&
      levelEnrichment.requiresConfirmation &&
      !isLevelWarningsConfirmed,
  );
  const hasLevelFallbackError =
    needsLevelStreams && !isLoadingLevelStreams && (hasLevelHardBlock || needsLevelWarningConfirm);

  const displayStudents =
    needsLevelStreams &&
    levelEnrichment &&
    !levelEnrichment.isBlocked &&
    levelLoadFailedNames.length === 0
      ? levelEnrichment.students
      : students;

  const fitScale = Math.min(1, Math.max(0.32, (containerWidth - 24) / A4_WIDTH_PX));
  const effectiveScale = previewZoom === "full" ? 1 : fitScale;
  const isCompactPreview = fitScale < 0.98;

  const displayStudentsWithHeadmaster = useMemo(
    () => assignClassHeadmasterRemarks(displayStudents, effectiveSettings),
    [displayStudents, effectiveSettings],
  );

  const readyStudents = useMemo(
    () => displayStudentsWithHeadmaster.filter((s) => !isStudentPending(s, effectiveSettings)),
    [displayStudentsWithHeadmaster, effectiveSettings],
  );
  const printableStudents = useMemo(
    () =>
      id
        ? displayStudentsWithHeadmaster.filter((s) => s.id === id)
        : printFilter === "ready"
          ? readyStudents
          : displayStudentsWithHeadmaster,
    [displayStudentsWithHeadmaster, id, printFilter, readyStudents],
  );
  const printScope: PrintScope = id ? "single" : printFilter === "ready" ? "ready_filter" : "all";
  const studentsWithMissingPhotos = printableStudents.filter((student) => !student.pictureUrl);

  const SelectedTemplate = getTemplateById(settings.templateId);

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
  }, [printableStudents.length]);

  const contentKey = useMemo(
    () =>
      JSON.stringify({
        printMode,
        printFilter,
        id: id ?? "",
        settings: {
          templateId: effectiveSettings.templateId ?? "",
          schoolName: effectiveSettings.schoolName,
          schoolMotto: effectiveSettings.schoolMotto ?? "",
          address: effectiveSettings.address ?? "",
          phoneNumber: effectiveSettings.phoneNumber ?? "",
          email: effectiveSettings.email ?? "",
          academicYear: effectiveSettings.academicYear,
          term: effectiveSettings.term,
          className: effectiveSettings.className,
          classSize: effectiveSettings.classSize,
          totalAttendanceDays: effectiveSettings.totalAttendanceDays,
          nextTermStarts: effectiveSettings.nextTermStarts ?? "",
          schoolType: effectiveSettings.schoolType,
          level: effectiveSettings.level,
          examType: effectiveSettings.examType,
          classScoreMax: effectiveSettings.classScoreMax,
          examScoreMax: effectiveSettings.examScoreMax,
          logoUrl: effectiveSettings.logoUrl ?? "",
          classTeacherName: effectiveSettings.classTeacherName ?? "",
          headTeacherName: effectiveSettings.headTeacherName ?? "",
          teacherSignature: effectiveSettings.teacherSignature ?? "",
          headTeacherSignature: effectiveSettings.headTeacherSignature ?? "",
          showClassPosition: effectiveSettings.showClassPosition ?? true,
          showSubjectPosition: effectiveSettings.showSubjectPosition ?? true,
          rankingScope: effectiveSettings.rankingScope ?? "class",
          useLevelSubjectPosition: Boolean(effectiveSettings.useLevelSubjectPosition),
          useCustomTemplateColor: effectiveSettings.useCustomTemplateColor ?? false,
          primaryColor: effectiveSettings.primaryColor ?? "",
          accentColor: effectiveSettings.accentColor ?? "",
          showFeeSchedule: effectiveSettings.showFeeSchedule ?? true,
          showStudentFeeArrearsOnReport: effectiveSettings.showStudentFeeArrearsOnReport ?? false,
          privateFeeItems: effectiveSettings.privateFeeItems ?? [],
          feePaymentNote: effectiveSettings.feePaymentNote ?? "",
        },
        students: printableStudents.map((s) => ({
          id: s.id,
          name: s.name,
          className: s.className,
          totalScore: s.totalScore,
          averageScore: s.averageScore,
          classPosition: s.classPosition,
          levelPosition: s.levelPosition ?? "",
          levelSize: s.levelSize ?? 0,
          levelGroupName: s.levelGroupName ?? "",
          levelSubjectPositions: s.subjects.map((sub) => sub.levelSubjectPosition ?? ""),
          aggregate: s.aggregate,
          attendancePresent: s.attendancePresent,
          conduct: s.conduct ?? "",
          interest: s.interest ?? "",
          teacherRemark: s.teacherRemark ?? "",
          headmasterRemark: s.headmasterRemark ?? "",
          promotionStatus: s.promotionStatus ?? "",
          pictureUrl: s.pictureUrl ?? "",
          feeArrears: s.feeArrears ?? 0,
        })),
      }),
    [printMode, printFilter, id, effectiveSettings, printableStudents],
  );

  const buildReportCardsPdf = useCallback(
    ({
      onProgress,
      signal,
    }: {
      onProgress: (p: { current: number; total: number }) => void;
      signal: AbortSignal;
    }) => {
      const container = printAreaRef.current;
      if (!container) {
        return Promise.reject(new Error("Report preview is not ready."));
      }
      return generateReportsPdfFile(container, {
        filename: buildPdfFilename(settings.className, printableStudents.length),
        onProgress,
        signal,
      });
    },
    [settings.className, printableStudents.length],
  );

  const latestPrintPayloadRef = useRef({
    students: printableStudents,
    settings,
    printMode,
    printScope,
  });
  const pendingButtonPrintRef = useRef<{ expiresAt: number } | null>(null);
  const lastButtonClickAtRef = useRef<number>(-Infinity);
  const lastNativePrintTrackedAtRef = useRef<number>(-Infinity);
  const hasTrackedPreviewRef = useRef(false);

  useEffect(() => {
    if (printableStudents.length < 3) return;

    let rafId: number | null = null;

    const updateActiveCard = () => {
      rafId = null;
      const container = printAreaRef.current;
      if (!container) return;

      const cards = container.querySelectorAll<HTMLElement>(".report-wrapper");
      if (cards.length === 0) return;

      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll > 0 && window.scrollY >= maxScroll - 32) {
        setActiveCardIndex((prev) => (prev === cards.length ? prev : cards.length));
        return;
      }

      const anchorY = window.innerHeight * 0.35;
      let current = 1;
      for (let i = 0; i < cards.length; i++) {
        if (cards[i].getBoundingClientRect().top <= anchorY) {
          current = i + 1;
        } else {
          break;
        }
      }

      setActiveCardIndex((prev) => (prev === current ? prev : current));
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateActiveCard);
    };

    updateActiveCard();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    return () => {
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [printableStudents.length]);

  useEffect(() => {
    if (hasTrackedPreviewRef.current || printableStudents.length === 0) return;
    hasTrackedPreviewRef.current = true;
    const realStudents = printableStudents.filter((s) => !isDemoStudent(s));
    const demoCount = printableStudents.length - realStudents.length;
    const readyCount = realStudents.filter((s) => !isStudentPending(s, settings)).length;
    captureEvent("Print_Preview_Opened", {
      students_count: printableStudents.length,
      real_students_count: realStudents.length,
      ready_count: readyCount,
      missing_photos_count: studentsWithMissingPhotos.length,
      print_scope: printScope,
      is_demo: demoCount > 0 && realStudents.length === 0,
      template_id: settings.templateId || "original_v1",
      school_level: settings.level || "unknown",
      school_type: settings.schoolType || "unknown",
    });
  }, [printableStudents, printScope, settings, studentsWithMissingPhotos.length]);

  useEffect(() => {
    latestPrintPayloadRef.current = {
      students: printableStudents,
      settings,
      printMode,
      printScope,
    };
  }, [printableStudents, settings, printMode, printScope]);

  const handlePdfCompleted = useCallback((method: "share" | "download") => {
    const payload = latestPrintPayloadRef.current;
    if (payload.students.length === 0) return;
    trackReportPrint({
      ...payload,
      printChannel: method === "share" ? "ios_pdf_share" : "ios_pdf_download",
    });
  }, []);

  const {
    modalProps: pdfModalProps,
    runPrintOrPdfFallback,
    isGenerating,
    showFallbackNotice,
    dismissFallbackNotice,
    openPdfFallback,
  } = usePdfShareFlow({
    cacheKey: contentKey,
    totalCount: printableStudents.length,
    itemLabel: "report card",
    buildPdf: buildReportCardsPdf,
    onPdfCompleted: handlePdfCompleted,
    analyticsSource: "report_cards",
  });

  useEffect(() => {
    const confirmNativePrint = (requireArmedButton: boolean) => {
      const now = Date.now();
      const payload = latestPrintPayloadRef.current;
      if (payload.students.length === 0) return;

      const isArmed = Boolean(
        pendingButtonPrintRef.current && now <= pendingButtonPrintRef.current.expiresAt,
      );
      if (requireArmedButton && !isArmed) return;

      if (now - lastNativePrintTrackedAtRef.current < PRINT_TRIGGER_COOLDOWN_MS) {
        pendingButtonPrintRef.current = null;
        return;
      }

      pendingButtonPrintRef.current = null;
      lastNativePrintTrackedAtRef.current = now;

      const printChannel: PrintChannel = isArmed ? "native_print" : "keyboard_print";
      trackReportPrint({
        ...payload,
        printChannel,
      });
    };

    const onBeforePrint = () => {
      markPrintStarted();
      confirmNativePrint(false);
    };

    const onMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        confirmNativePrint(false);
      }
    };

    const onWindowBlur = () => {
      confirmNativePrint(true);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        confirmNativePrint(true);
      }
    };

    const printMql = typeof window.matchMedia === "function" ? window.matchMedia("print") : null;

    window.addEventListener("beforeprint", onBeforePrint);
    printMql?.addEventListener?.("change", onMediaChange);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("beforeprint", onBeforePrint);
      printMql?.removeEventListener?.("change", onMediaChange);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const handlePrint = () => {
    const now = Date.now();
    if (
      isGenerating ||
      isLoadingLevelStreams ||
      now - lastButtonClickAtRef.current < PRINT_TRIGGER_COOLDOWN_MS
    ) {
      return;
    }
    lastButtonClickAtRef.current = now;
    markPrintStarted();
    runPrintOrPdfFallback(() => {
      pendingButtonPrintRef.current = { expiresAt: Date.now() + PRINT_TRIGGER_COOLDOWN_MS };
      window.print();
    });
  };

  if (isPinnedLoading) {
    return <PageLoader />;
  }

  if (isPinnedNotFound) {
    return (
      <main
        id="main-content"
        tabIndex={-1}
        className="bg-background flex min-h-dvh flex-col items-center justify-center p-8 text-center focus:outline-none"
      >
        <h1 className="sr-only">Print Preview</h1>
        <div className="border-border bg-surface max-w-md rounded-xl border p-8 shadow-sm">
          <AlertCircle className="mx-auto mb-4 h-12 w-12 text-orange-500" />
          <h2 className="text-main mb-2 text-xl font-bold">Pinned Class Not Found</h2>
          <p className="text-secondary mb-6">
            This class workspace was deleted or is no longer available on this device.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/print"
              search={{}}
              onClick={() => setMountedActiveClassId(activeClassId)}
              className="bg-primary hover:bg-primary/90 inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold text-white"
            >
              View Active Class
            </Link>
            <Link
              to="/"
              className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-2 rounded-lg border px-5 py-2 text-sm font-bold"
            >
              <ArrowLeft className="h-4 w-4" /> Back to Home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (printableStudents.length === 0) {
    const isMissingStudentId = Boolean(id && students.length > 0);
    const isFilteredToReady = !id && printFilter === "ready" && students.length > 0;
    return (
      <main
        id="main-content"
        tabIndex={-1}
        className="bg-background flex min-h-dvh flex-col items-center justify-center p-8 text-center focus:outline-none"
      >
        <h1 className="sr-only">Print Preview</h1>
        <div className="border-border bg-surface max-w-md rounded-xl border p-8 shadow-sm">
          <AlertCircle className="mx-auto mb-4 h-12 w-12 text-orange-500" />
          <h2 className="text-main mb-2 text-xl font-bold">
            {isMissingStudentId
              ? "Student Report Not Found"
              : isFilteredToReady
                ? "No Complete Report Cards Ready"
                : "No Students Found"}
          </h2>
          <p className="text-secondary mb-6">
            {isMissingStudentId
              ? "This student link is no longer active or the record was removed."
              : isFilteredToReady
                ? `All ${students.length} students still have missing subjects or zero scores.`
                : "Add students and enter their grades before generating reports."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {isMissingStudentId && (
              <Link
                to="/print"
                search={{ id: undefined, classId: searchClassId }}
                className="bg-primary hover:bg-primary/90 inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold text-white"
              >
                View All Report Cards
              </Link>
            )}
            {isFilteredToReady && (
              <button
                type="button"
                onClick={() => setPrintFilter("all")}
                className="bg-primary hover:bg-primary/90 inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold text-white"
              >
                Show All Students ({students.length})
              </button>
            )}
            <Link
              to="/"
              className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-2 rounded-lg border px-5 py-2 text-sm font-bold"
            >
              <ArrowLeft className="h-4 w-4" /> Back to Home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="bg-subtle dark:bg-background min-h-dvh font-sans print:m-0 print:h-auto print:min-h-0 print:bg-white print:p-0">
      {/* 1. TOOLBAR (Hidden when printing) */}
      <header
        data-testid="print-sticky-toolbar"
        className="border-border bg-surface/85 sticky top-0 z-50 border-b p-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] backdrop-blur-md sm:p-4 sm:pt-[calc(1rem+env(safe-area-inset-top,0px))] print:hidden"
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          {/* LEFT: Back + Title */}
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <Link
              to="/"
              aria-label="Back to Home"
              className="text-secondary hover:bg-subtle shrink-0 rounded-full p-2 transition-colors"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="text-main truncate text-base font-bold sm:text-lg">Print Preview</h1>
              <p className="text-muted truncate text-[11px] sm:text-xs">
                {printableStudents.length} report card{printableStudents.length !== 1 ? "s" : ""}{" "}
                &mdash; {settings.className || "Class"}
              </p>
            </div>
          </div>

          {/* RIGHT ACTIONS: Style shortcut + Print button */}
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

            {!isPinnedToSiblingClass && (
              <Link
                to="/settings/templates"
                title="Customize report style & colors"
                aria-label="Customize report style"
                className="border-border bg-surface text-secondary hover:bg-subtle inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold shadow-2xs transition-colors sm:h-9 sm:min-h-0 sm:px-3"
              >
                <Palette className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="hidden md:inline">Style</span>
              </Link>
            )}

            <button
              type="button"
              onClick={handlePrint}
              disabled={isGenerating || isLoadingLevelStreams}
              className="bg-primary hover:bg-primary/90 flex min-h-10 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold text-white shadow-sm transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:min-h-0 sm:gap-2 sm:px-5 sm:text-sm"
            >
              <Printer className="h-4 w-4 shrink-0" />
              <span>Print</span>
            </button>
          </div>

          {/* FILTER & INK MODE STRIP */}
          <div className="border-border-subtle flex w-full flex-wrap items-center justify-between gap-2 border-t pt-2 sm:order-2 sm:w-auto sm:justify-start sm:gap-3 sm:border-t-0 sm:pt-0">
            {!id && students.length > 0 && (
              <div className="flex flex-col items-start gap-0.5 sm:items-center">
                <p className="text-muted hidden text-[11px] font-black tracking-widest uppercase sm:block">
                  Students
                </p>
                <div
                  role="group"
                  aria-label="Print readiness filter"
                  className="border-border bg-subtle flex min-h-10 items-center rounded-xl border p-0.5 shadow-inner sm:h-9 sm:min-h-0"
                >
                  <button
                    type="button"
                    onClick={() => setPrintFilter("all")}
                    aria-pressed={printFilter === "all"}
                    className={`rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors ${
                      printFilter === "all"
                        ? "bg-elevated text-main shadow-sm"
                        : "text-muted hover:text-main"
                    }`}
                  >
                    All ({students.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintFilter("ready")}
                    aria-pressed={printFilter === "ready"}
                    className={`rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors ${
                      printFilter === "ready"
                        ? "bg-elevated text-emerald-700 shadow-sm dark:text-emerald-400"
                        : "text-muted hover:text-main"
                    }`}
                  >
                    Ready ({readyStudents.length})
                  </button>
                </div>
              </div>
            )}

            {/* ── INK MODE TOGGLE ───────────────────────────────────── */}
            {showRankDisplayControl && (
              <div className="flex flex-col items-start gap-0.5 sm:items-center">
                <p className="text-muted hidden text-[11px] font-black tracking-widest uppercase sm:block">
                  Rank Display
                </p>
                <div
                  role="group"
                  aria-label="Rank display"
                  className="border-border bg-subtle flex min-h-10 items-center rounded-xl border p-0.5 shadow-inner sm:h-9 sm:min-h-0"
                >
                  {(
                    [
                      { value: "class", label: "Class" },
                      { value: "level", label: "Level" },
                      { value: "both", label: "Both" },
                    ] as const
                  ).map((option) => {
                    const isActive = effectiveRankingScope === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => handleRankingScopeChange(option.value)}
                        aria-pressed={isActive}
                        className={`rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors ${
                          isActive
                            ? "bg-elevated text-primary-text shadow-sm"
                            : "text-muted hover:text-main"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-col items-end gap-0.5 sm:items-center">
              <p className="text-muted hidden text-[11px] font-black tracking-widest uppercase sm:block">
                Ink Mode
              </p>
              {/* Pill container */}
              <div
                role="group"
                aria-label="Ink mode"
                className="border-border bg-subtle relative grid min-h-10 grid-cols-2 items-center rounded-xl border p-0.5 shadow-inner sm:h-9 sm:min-h-0"
              >
                {/* Animated sliding background pill */}
                <div
                  aria-hidden="true"
                  className={`bg-elevated pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-[10px] shadow-sm ring-1 ring-black/6 transition-transform duration-200 ease-in-out dark:ring-white/10 ${
                    printMode === "bw" ? "translate-x-full" : "translate-x-0"
                  }`}
                />

                {/* Color button */}
                <button
                  type="button"
                  onClick={() => setPrintMode("color")}
                  aria-pressed={printMode === "color"}
                  title="Full color print"
                  className={`relative z-10 flex items-center justify-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors duration-150 sm:px-3 ${
                    printMode === "color"
                      ? "text-primary-text"
                      : "text-muted hover:text-main"
                  }`}
                >
                  {/* Color swatch dot */}
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-linear-to-br from-blue-500 via-amber-400 to-rose-500 transition-opacity ${
                      printMode === "color" ? "opacity-100" : "opacity-40"
                    }`}
                  />
                  <span>Color</span>
                </button>

                {/* B&W button */}
                <button
                  type="button"
                  onClick={() => setPrintMode("bw")}
                  aria-pressed={printMode === "bw"}
                  title="Black & white print"
                  className={`relative z-10 flex items-center justify-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition-colors duration-150 sm:px-3 ${
                    printMode === "bw" ? "text-main" : "text-muted hover:text-main"
                  }`}
                >
                  {/* Greyscale dot */}
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-linear-to-br from-gray-300 to-gray-700 transition-opacity ${
                      printMode === "bw" ? "opacity-100" : "opacity-40"
                    }`}
                  />
                  <span>B&W</span>
                </button>
              </div>
            </div>
            {/* ──────────────────────────────────────────────────────── */}
          </div>
        </div>
      </header>

      {isPinnedToSiblingClass && (
        <div className="mx-auto max-w-5xl px-3 pt-3 sm:px-4 print:hidden">
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs dark:border-amber-800/70 dark:bg-amber-950/50"
          >
            <p className="min-w-0 flex-1 text-amber-950 dark:text-amber-100">
              Previewing pinned class{" "}
              <strong className="font-bold">
                {settings.className || effectivePinnedClassId}
              </strong>{" "}
              (active workspace is{" "}
              <span className="font-semibold">
                {activeSettings.className || workspace?.activeClassMeta.name || "another class"}
              </span>
              ).
            </p>
            {switchClass && (
              <button
                type="button"
                disabled={Boolean(workspace?.isSwitchingClass)}
                onClick={() => void switchClass(effectivePinnedClassId)}
                className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-bold text-amber-950 shadow-2xs transition-colors hover:bg-amber-100/70 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100 dark:hover:bg-amber-900/60"
              >
                Switch to this class
              </button>
            )}
          </div>
        </div>
      )}

      {showRankDisplayControl && effectiveRankingScope !== "class" && memberLevelGroup && (
        <div className="mx-auto max-w-5xl px-3 pt-3 sm:px-4 print:hidden">
          <div
            role="status"
            className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
              hasLevelFallbackError
                ? "border-amber-200 bg-amber-50/90 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-100"
                : "border-indigo-200 bg-indigo-50/85 text-indigo-950 dark:border-indigo-800/70 dark:bg-indigo-950/45 dark:text-indigo-100"
            }`}
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              {isLoadingLevelStreams ? (
                <p className="font-semibold">
                  Calculating combined ranks across {memberLevelGroup.name}...
                </p>
              ) : hasLevelHardBlock ? (
                <p>
                  <strong className="font-bold">Showing Class Rank only:</strong>{" "}
                  {levelEnrichment?.hardBlocks[0]?.message ||
                    (levelLoadFailedNames.length > 0
                      ? `Could not load ${levelLoadFailedNames.join(", ")} from storage.`
                      : `Combined ranking is unavailable for ${memberLevelGroup.name}.`)}
                </p>
              ) : needsLevelWarningConfirm && levelEnrichment ? (
                <>
                  <p className="font-bold">
                    Showing Class Rank only until confirmed — streams in {memberLevelGroup.name}{" "}
                    differ:
                  </p>
                  {levelEnrichment.warnings.map((warning) => (
                    <p key={warning.code} className="text-[11px] opacity-90">
                      {warning.message}{" "}
                      {warning.affectedStreams.length > 0 && (
                        <span>({warning.affectedStreams.join(" • ")})</span>
                      )}
                    </p>
                  ))}
                  {streamsCacheKey && (
                    <label className="flex cursor-pointer items-center gap-2 border-t border-amber-300/60 pt-1.5 font-bold dark:border-amber-700/60">
                      <input
                        type="checkbox"
                        checked={isLevelWarningsConfirmed}
                        onChange={(e) =>
                          setProceedWithLevelWarnings({
                            key: streamsCacheKey,
                            confirmed: e.target.checked,
                          })
                        }
                        className="accent-primary h-4 w-4 rounded"
                      />
                      <span>Proceed anyway — include level ranks despite stream differences</span>
                    </label>
                  )}
                </>
              ) : (
                <p>
                  <strong className="font-bold">{memberLevelGroup.name}</strong>:{" "}
                  {effectiveRankingScope === "level"
                    ? "showing overall level rank"
                    : "showing class + level rank"}{" "}
                  across {levelEnrichment?.levelSize ?? 0} students. Prints{" "}
                  {settings.className || "this class"} only &mdash; use Print Combined Broadsheet
                  from Home or Analytics for all streams.
                  {levelEnrichment && levelEnrichment.autoExcludedDemoCount > 0 && (
                    <span className="ml-1 opacity-85">
                      ({levelEnrichment.autoExcludedDemoCount} demo student
                      {levelEnrichment.autoExcludedDemoCount === 1 ? "" : "s"} excluded from real
                      level ranks)
                    </span>
                  )}
                </p>
              )}
            </div>

            {!isLoadingLevelStreams &&
              !hasLevelFallbackError &&
              effectiveRankingScope === "both" &&
              showSubjectPosition && (
                <label className="flex shrink-0 cursor-pointer items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={effectiveUseLevelSubjectPosition}
                    onChange={(e) => handleUseLevelSubjectPosChange(e.target.checked)}
                    className="accent-primary h-4 w-4 rounded"
                  />
                  <span>Use level-wide rank in subject Pos. column</span>
                </label>
              )}
          </div>
        </div>
      )}

      {showFallbackNotice && (
        <div className="mx-auto max-w-5xl px-3 pt-3 sm:px-4 print:hidden">
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3.5 shadow-xs dark:border-blue-800/70 dark:bg-blue-950/50"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-blue-950 dark:text-blue-100">
                Print dialog did not appear in this web app
              </p>
              <p className="text-muted mt-0.5 text-xs">
                Export a multi-page A4 PDF instead to share, save, or AirPrint cleanly.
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

      {/* VALIDATION WARNING FOR MISSING PHOTOS (Outside sticky toolbar so it scrolls naturally) */}
      {studentsWithMissingPhotos.length > 0 && !photoWarningDismissed && (
        <div className="mx-auto max-w-5xl px-3 pt-3 sm:px-4 print:hidden">
          <div className="flex items-start gap-3 rounded-xl border border-yellow-200 bg-yellow-50 p-3.5 shadow-xs sm:p-4 dark:border-amber-800/70 dark:bg-amber-950/50">
            <Image className="mt-0.5 h-5 w-5 shrink-0 text-yellow-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-yellow-800 dark:text-amber-200">
                ⚠️ {studentsWithMissingPhotos.length} student
                {studentsWithMissingPhotos.length === 1 ? "" : "s"} missing photo
                {studentsWithMissingPhotos.length === 1 ? "" : "s"}
              </p>
              <p className="text-muted mt-0.5 text-xs">
                Reports will print without photos. Add student photos from Home for complete
                report cards.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPhotoWarningDismissed(true)}
              aria-label="Dismiss missing photo warning"
              className="shrink-0 rounded-lg p-1 text-yellow-700 transition-colors hover:bg-yellow-100 hover:text-yellow-950 dark:text-amber-300 dark:hover:bg-amber-900/60 dark:hover:text-amber-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* 2. THE PREVIEW AREA - All rendered upfront for fast printing */}
      <main
        id="main-content"
        tabIndex={-1}
        ref={printAreaRef}
        className={`py-4 focus:outline-none print:m-0 print:w-full print:overflow-visible print:p-0 ${
          previewZoom === "full" && isCompactPreview ? "overflow-x-auto px-3" : "overflow-hidden"
        }`}
      >
        {printableStudents.map((student, idx) => (
          <div
            key={student.id}
            data-is-last={idx === printableStudents.length - 1 ? "true" : undefined}
            style={
              effectiveScale < 1
                ? { height: `${Math.ceil(A4_HEIGHT_PX * effectiveScale) + 12}px` }
                : undefined
            }
            className={`report-wrapper ph-no-capture mb-3 flex overflow-hidden sm:mb-4 lg:mb-6 lg:h-auto print:m-0 print:mb-0 print:block print:h-[296.5mm] print:overflow-hidden print:p-0 ${
              previewZoom === "full" && isCompactPreview
                ? "w-max min-w-full justify-start"
                : "justify-center"
            }`}
          >
            <div
              style={
                effectiveScale < 1 ? { transform: `scale(${effectiveScale})` } : undefined
              }
              className="report-scale-stage origin-top transform print:w-full print:scale-100 print:transform-none"
            >
              <div
                data-pdf-card="true"
                data-paper-surface="true"
                className="bg-white text-black shadow-2xl print:m-0 print:p-0 print:shadow-none"
              >
                <SelectedTemplate
                  student={student}
                  settings={effectiveSettings}
                  printMode={printMode}
                />
              </div>
            </div>
          </div>
        ))}
      </main>

      {/* SCROLL BUTTON */}
      {printableStudents.length >= 3 && (
        <ScrollButton
          hasBottomNav={false}
          statusLabel={`${Math.min(activeCardIndex, printableStudents.length)} / ${printableStudents.length}`}
        />
      )}

      <PdfExportModal {...pdfModalProps} />
    </div>
  );
}
