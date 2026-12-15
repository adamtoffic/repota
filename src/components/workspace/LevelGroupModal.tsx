import { useEffect, useId, useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Check,
  Edit3,
  GitMerge,
  Info,
  Layers,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  useSchoolActions,
  useSchoolSettings,
  useSchoolStudents,
  useSchoolWorkspace,
} from "../../hooks/useSchoolData";
import { useToast } from "../../hooks/useToast";
import type { ClassWorkspaceMeta, LevelGroup, RankingScope, SchoolSettings } from "../../types";
import { suggestCombinedGroupLabel } from "../../utils/classLevelNormalizer";
import { loadWorkspaceStreamsReadOnly } from "../../utils/levelGroupData";
import {
  combineClassDatasets,
  suggestLevelGroupsFromWorkspace,
  validateLevelGroupCandidate,
  type CombineStreamInput,
  type LevelGroupSuggestion,
} from "../../utils/levelRanking";
import { Modal } from "../ui/Modal";

interface LevelGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialGroupId?: string;
  initialView?: "list" | "edit";
}

export function LevelGroupModal({
  isOpen,
  onClose,
  initialGroupId,
  initialView = "list",
}: LevelGroupModalProps) {
  if (!isOpen) return null;
  return (
    <LevelGroupModalContent
      key={`${initialView}:${initialGroupId ?? "new"}`}
      onClose={onClose}
      initialGroupId={initialGroupId}
      initialView={initialView}
    />
  );
}

function LevelGroupModalContent({
  onClose,
  initialGroupId,
  initialView,
}: {
  onClose: () => void;
  initialGroupId?: string;
  initialView: "list" | "edit";
}) {
  const titleId = useId();
  const groupNameInputId = useId();
  const { workspaceIndex, activeClassId } = useSchoolWorkspace();
  const activeSettings = useSchoolSettings();
  const activeStudents = useSchoolStudents();
  const { saveLevelGroup, deleteLevelGroup, loadMultiClassDemo } = useSchoolActions();
  const { showToast } = useToast();

  const classes = workspaceIndex.classes;
  const groups = workspaceIndex.levelGroups;

  const initialEditingGroup = initialGroupId
    ? groups.find((g) => g.id === initialGroupId)
    : undefined;

  const [view, setView] = useState<"list" | "edit">(
    initialEditingGroup || initialView === "edit" ? "edit" : "list",
  );
  const [navigatedToList, setNavigatedToList] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | undefined>(
    initialEditingGroup?.id,
  );
  const [groupName, setGroupName] = useState<string>(initialEditingGroup?.name ?? "");
  const [hasCustomName, setHasCustomName] = useState<boolean>(Boolean(initialEditingGroup));
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(
    initialEditingGroup?.classIds ?? [],
  );
  const [subjectOverrides, setSubjectOverrides] = useState<Record<string, string>>(
    initialEditingGroup?.subjectOverrides ?? {},
  );
  const [rankingScope, setRankingScope] = useState<RankingScope>(() =>
    initialEditingGroup && initialEditingGroup.classIds.includes(activeClassId)
      ? (activeSettings.rankingScope ?? "class")
      : "class",
  );
  const [rankingScopeChanged, setRankingScopeChanged] = useState(false);
  const [proceedWithWarnings, setProceedWithWarnings] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previewStreamsResult, setPreviewStreamsResult] = useState<{
    key: string | null;
    streams: CombineStreamInput[];
  }>({ key: null, streams: [] });

  const suggestions = useMemo(
    () => suggestLevelGroupsFromWorkspace(classes, groups),
    [classes, groups],
  );

  const classById = useMemo(() => new Map(classes.map((cls) => [cls.id, cls])), [classes]);

  const classToOtherGroup = useMemo(() => {
    const map = new Map<string, LevelGroup>();
    for (const group of groups) {
      if (editingGroupId && group.id === editingGroupId) continue;
      for (const classId of group.classIds) {
        map.set(classId, group);
      }
    }
    return map;
  }, [editingGroupId, groups]);

  const hasMultiClassDemo = useMemo(
    () =>
      groups.some(
        (group) =>
          group.level === "JHS" &&
          group.classIds.length >= 2 &&
          group.classIds.every((id) => Boolean(classById.get(id)?.isDemo)),
      ),
    [classById, groups],
  );

  const expectedPreviewKey =
    view === "edit" && selectedClassIds.length >= 2 ? selectedClassIds.join(",") : null;

  // Load selected streams read-only (photo-free) when editing >= 2 classes to detect weights,
  // mixed demo+real records, and GES subject variants.
  useEffect(() => {
    if (!expectedPreviewKey || view !== "edit" || selectedClassIds.length < 2) {
      return;
    }

    let cancelled = false;
    void loadWorkspaceStreamsReadOnly({
      classIds: selectedClassIds,
      activeClassId,
      activeStudents,
      activeSettings,
      classesMeta: classes,
    })
      .then((res) => {
        if (!cancelled) {
          setPreviewStreamsResult({ key: expectedPreviewKey, streams: res.streams });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewStreamsResult({ key: expectedPreviewKey, streams: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeClassId,
    activeSettings,
    activeStudents,
    classes,
    expectedPreviewKey,
    selectedClassIds,
    view,
  ]);

  const isLoadingPreview = Boolean(
    expectedPreviewKey && previewStreamsResult.key !== expectedPreviewKey,
  );
  const loadedStreams = useMemo(
    () =>
      expectedPreviewKey && previewStreamsResult.key === expectedPreviewKey
        ? previewStreamsResult.streams
        : [],
    [expectedPreviewKey, previewStreamsResult],
  );

  const classSettingsById = useMemo(() => {
    const record: Record<string, SchoolSettings> = {};
    for (const stream of loadedStreams) {
      record[stream.streamId] = stream.settings;
    }
    return record;
  }, [loadedStreams]);

  const previewCombined = useMemo(() => {
    if (loadedStreams.length < 2) return null;
    return combineClassDatasets(loadedStreams, {
      proceedWithWarnings: true,
      subjectOverrides,
      autoExcludeDemoWhenMixed: true,
    });
  }, [loadedStreams, subjectOverrides]);

  const validation = useMemo(
    () =>
      validateLevelGroupCandidate({
        id: editingGroupId,
        name: groupName,
        classIds: selectedClassIds,
        classes,
        existingGroups: groups,
        classSettingsById,
        hasMixedDemoStudents: previewCombined?.hasMixedDemoAndReal,
      }),
    [
      classSettingsById,
      classes,
      editingGroupId,
      groupName,
      groups,
      previewCombined?.hasMixedDemoAndReal,
      selectedClassIds,
    ],
  );

  const openCreateFromSuggestion = (suggestion: LevelGroupSuggestion) => {
    setEditingGroupId(undefined);
    setGroupName(suggestion.suggestedName);
    setHasCustomName(false);
    setSelectedClassIds(suggestion.classIds);
    setSubjectOverrides({});
    setRankingScope("class");
    setRankingScopeChanged(false);
    setProceedWithWarnings(false);
    setView("edit");
  };

  const openCreateBlank = () => {
    setEditingGroupId(undefined);
    const defaultIds = classes.length >= 2 && suggestions[0] ? suggestions[0].classIds : [];
    const defaultName = suggestions[0]?.suggestedName ?? "";
    setGroupName(defaultName);
    setHasCustomName(false);
    setSelectedClassIds(defaultIds);
    setSubjectOverrides({});
    setRankingScope("class");
    setRankingScopeChanged(false);
    setProceedWithWarnings(false);
    setView("edit");
  };

  const openEditGroup = (group: LevelGroup) => {
    setEditingGroupId(group.id);
    setGroupName(group.name);
    setHasCustomName(true);
    setSelectedClassIds(group.classIds);
    setSubjectOverrides(group.subjectOverrides ?? {});
    setRankingScope(
      group.classIds.includes(activeClassId) ? (activeSettings.rankingScope ?? "class") : "class",
    );
    setRankingScopeChanged(false);
    setProceedWithWarnings(false);
    setView("edit");
  };

  const handleToggleClass = (cls: ClassWorkspaceMeta) => {
    if (classToOtherGroup.has(cls.id)) return;
    setProceedWithWarnings(false);

    setSelectedClassIds((prev) => {
      const next = prev.includes(cls.id)
        ? prev.filter((id) => id !== cls.id)
        : [...prev, cls.id];

      if (!hasCustomName) {
        const selectedMetas = next
          .map((id) => classById.get(id))
          .filter((item): item is ClassWorkspaceMeta => Boolean(item));
        if (selectedMetas.length >= 2) {
          const levels = new Set(selectedMetas.map((m) => m.level));
          const level = levels.size === 1 ? selectedMetas[0].level : undefined;
          setGroupName(
            suggestCombinedGroupLabel(
              selectedMetas.map((m) => m.name),
              level,
            ),
          );
        } else if (selectedMetas.length === 0) {
          setGroupName("");
        }
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!saveLevelGroup || isSubmitting) return;
    if (!validation.isValid) {
      showToast(validation.hardBlocks[0]?.message ?? "Fix errors before saving.", "error");
      return;
    }
    if (validation.requiresConfirmation && !proceedWithWarnings) {
      showToast("Confirm the mismatch warning checkbox before saving.", "info");
      return;
    }
    if (!validation.resolvedLevel) return;

    setIsSubmitting(true);
    try {
      const saved = await saveLevelGroup({
        id: editingGroupId,
        name: groupName.trim(),
        level: validation.resolvedLevel,
        classIds: selectedClassIds,
        subjectOverrides,
        ...(rankingScopeChanged ? { rankingScope } : {}),
      });
      if (saved) {
        showToast(
          editingGroupId
            ? `Updated level group "${saved.name}"`
            : `Created level group "${saved.name}"`,
          "success",
        );
        if (initialGroupId && !navigatedToList) {
          onClose();
        } else {
          setView("list");
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteGroup = async (group: LevelGroup) => {
    if (!deleteLevelGroup || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const ok = await deleteLevelGroup(group.id);
      if (ok) {
        showToast(`Deleted level group "${group.name}"`, "info");
        setConfirmDeleteId(null);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLoadMultiClassDemo = async () => {
    if (!loadMultiClassDemo || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await loadMultiClassDemo();
      if (res.ok) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const subjectAlignment = previewCombined?.subjectAlignment;
  const showSubjectAlignment =
    Boolean(subjectAlignment) &&
    (subjectAlignment!.autoMergedCount > 0 ||
      subjectAlignment!.partialSubjects.length > 0 ||
      Object.keys(subjectOverrides).length > 0);
  const canonicalChoices = subjectAlignment?.canonicalOrder ?? [];

  const displayedRankingScope: RankingScope =
    !rankingScopeChanged &&
    editingGroupId &&
    !selectedClassIds.includes(activeClassId) &&
    loadedStreams.length > 0
      ? (loadedStreams[0].settings.rankingScope ?? "class")
      : rankingScope;

  const canSave =
    validation.isValid &&
    (!validation.requiresConfirmation || proceedWithWarnings) &&
    !isLoadingPreview &&
    !isSubmitting;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      ariaLabelledBy={titleId}
      className="max-h-[90dvh] max-w-xl overflow-y-auto"
    >
      <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {view === "edit" && (
              <button
                type="button"
                onClick={() => {
                  setNavigatedToList(true);
                  setView("list");
                }}
                aria-label="Back to level groups"
                className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1.5"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <h2 id={titleId} className="text-main text-lg font-bold" data-record="true">
                {view === "edit"
                  ? editingGroupId
                    ? "Edit Level Group"
                    : "Create Level Group"
                  : "Level Groups"}
              </h2>
              <p className="text-muted text-xs" data-record="true">
                {view === "edit"
                  ? "Group parallel streams once for combined analytics, broadsheets, and CSV exports."
                  : "Combine streams like JHS 1A, 1B, and 1C into one year-level group."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1.5"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {view === "list" ? (
          <div className="space-y-4">
            {/* Smart Suggestions */}
            {suggestions.length > 0 && (
              <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-800/70 dark:bg-blue-950/40">
                <p
                  data-record="true"
                  className="flex items-center gap-1.5 text-xs font-bold text-blue-900 dark:text-blue-200"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Suggested Parallel Stream Groups</span>
                </p>
                {suggestions.map((suggestion) => (
                  <div
                    key={suggestion.suggestionKey}
                    className="border-border bg-surface flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-main text-xs font-bold">
                        {suggestion.suggestedName}{" "}
                        <span className="text-muted font-medium">({suggestion.level})</span>
                      </p>
                      <p className="text-muted truncate text-[11px]">
                        {suggestion.classNames.join(" • ")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openCreateFromSuggestion(suggestion)}
                      data-record="true"
                      className="bg-primary hover:bg-primary/90 shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Review &amp; Create
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Existing Level Groups */}
            {groups.length === 0 ? (
              <div className="border-border bg-subtle/40 rounded-xl border border-dashed p-5 text-center">
                <Layers className="text-muted mx-auto mb-2 h-8 w-8" />
                <p className="text-main text-sm font-bold" data-record="true">
                  No level groups yet
                </p>
                <p className="text-muted mt-1 text-xs" data-record="true">
                  {classes.length < 2
                    ? "Add at least 2 classes (or try the Multi-Class Demo) to group parallel streams."
                    : "Group 2 or more streams in the same level to unlock combined Analytics and Broadsheets."}
                </p>
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {groups.map((group) => {
                  const isDeleting = confirmDeleteId === group.id;
                  const memberMetas = group.classIds
                    .map((id) => classById.get(id))
                    .filter((item): item is ClassWorkspaceMeta => Boolean(item));
                  const totalStudents = memberMetas.reduce(
                    (sum, cls) =>
                      sum +
                      (cls.id === activeClassId ? activeStudents.length : (cls.studentCount ?? 0)),
                    0,
                  );

                  return (
                    <div
                      key={group.id}
                      className="border-border bg-surface rounded-xl border p-3"
                    >
                      {isDeleting ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-main text-xs font-semibold">
                            Delete level group &ldquo;{group.name}&rdquo;? Classes and students stay
                            untouched.
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-muted hover:text-main text-xs font-semibold"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteGroup(group)}
                              disabled={isSubmitting}
                              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                            >
                              {isSubmitting ? "Deleting..." : "Confirm Delete"}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-main text-sm font-bold">{group.name}</span>
                              <span className="bg-subtle text-secondary rounded-full px-2 py-0.5 text-[10px] font-bold">
                                {group.level}
                              </span>
                              <span className="text-muted text-[11px]">
                                {memberMetas.length} streams &bull; {totalStudents} students
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {memberMetas.map((cls) => (
                                <span
                                  key={cls.id}
                                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                    cls.id === activeClassId
                                      ? "bg-primary/15 text-primary-text"
                                      : "bg-subtle text-secondary"
                                  }`}
                                >
                                  {cls.name}
                                  {cls.isDemo ? " (Demo)" : ""}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditGroup(group)}
                              aria-label={`Edit ${group.name}`}
                              className="text-secondary hover:bg-subtle hover:text-main rounded-lg p-1.5"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(group.id)}
                              aria-label={`Delete ${group.name}`}
                              className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/60"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {!hasMultiClassDemo && loadMultiClassDemo && (
              <div className="border-border bg-subtle/50 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-main text-xs font-bold" data-record="true">
                    Want to preview a full 3-stream school?
                  </p>
                  <p className="text-muted text-[11px]" data-record="true">
                    Seeds JHS 1A, 1B &amp; 1C (30 sample students) grouped as JHS 1 plus a previous
                    term snapshot. Removable in one click.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleLoadMultiClassDemo()}
                  data-record="true"
                  className="border-border-strong bg-surface text-main hover:bg-subtle inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  <span>Try Multi-Class Demo (JHS 1A–C + Prev Term)</span>
                </button>
              </div>
            )}

            {/* Report Card Rank Display (D9) */}
            <div className="border-border bg-subtle/40 space-y-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-main text-xs font-bold" data-record="true">
                  Report Card Rank Display
                </p>
                <span className="text-muted text-[11px]" data-record="true">
                  Defaults to Class only
                </span>
              </div>
              <div
                role="group"
                aria-label="Report card rank display"
                className="border-border bg-surface grid grid-cols-3 rounded-lg border p-0.5"
              >
                {(
                  [
                    { value: "class", label: "Class only" },
                    { value: "level", label: "Level overall" },
                    { value: "both", label: "Both" },
                  ] as const
                ).map((option) => {
                  const isActive = displayedRankingScope === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setRankingScope(option.value);
                        setRankingScopeChanged(true);
                      }}
                      data-record="true"
                      className={`rounded-md px-2 py-1.5 text-xs font-bold transition-colors ${
                        isActive
                          ? "bg-primary text-white shadow-2xs"
                          : "text-muted hover:text-main"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-muted text-[11px]">
                {displayedRankingScope === "class" && (
                  <>Example: Roll 42 &middot; Position 3rd</>
                )}
                {displayedRankingScope === "level" && (
                  <>
                    Example: Roll 125 ({groupName.trim() || "JHS 1"}) &middot; Position 7th (
                    {groupName.trim() || "JHS 1"})
                  </>
                )}
                {displayedRankingScope === "both" && (
                  <>
                    Example: Roll 42 (125 in {groupName.trim() || "JHS 1"}) &middot; Position 3rd
                    (7th in {groupName.trim() || "JHS 1"})
                  </>
                )}
              </p>
            </div>

            <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <button
                type="button"
                disabled={classes.length < 2}
                onClick={openCreateBlank}
                data-record="true"
                className="bg-primary hover:bg-primary/90 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Plus className="h-4 w-4" />
                <span>Create Level Group</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                data-record="true"
                className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-xl border px-4 py-2 text-xs font-bold"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Group Name */}
            <div>
              <label
                htmlFor={groupNameInputId}
                data-record="true"
                className="text-secondary mb-1 block text-xs font-bold"
              >
                Level Group Name
              </label>
              <input
                id={groupNameInputId}
                type="text"
                value={groupName}
                onChange={(e) => {
                  setGroupName(e.target.value);
                  setHasCustomName(true);
                }}
                placeholder="e.g., JHS 1 or Basic 7"
                className="border-border-strong bg-input text-main placeholder:text-muted focus:border-primary-text focus:ring-primary-text w-full rounded-xl border px-3 py-2 text-sm font-semibold outline-none focus:ring-1"
              />
            </div>

            {/* Class Membership Checkboxes */}
            <div>
              <p data-record="true" className="text-secondary mb-1.5 text-xs font-bold">
                Select Classes in This Level ({selectedClassIds.length} selected)
              </p>
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {classes.map((cls) => {
                  const isChecked = selectedClassIds.includes(cls.id);
                  const otherGroup = classToOtherGroup.get(cls.id);
                  const studentCount =
                    cls.id === activeClassId ? activeStudents.length : (cls.studentCount ?? 0);

                  return (
                    <label
                      key={cls.id}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 transition-colors ${
                        otherGroup
                          ? "border-border bg-subtle/40 cursor-not-allowed opacity-60"
                          : isChecked
                            ? "border-primary/50 bg-primary/8 dark:bg-primary/15"
                            : "border-border bg-surface hover:bg-subtle/60"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={Boolean(otherGroup)}
                          onChange={() => handleToggleClass(cls)}
                          className="accent-primary h-4 w-4 rounded"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-main truncate text-xs font-bold">
                              {cls.name}
                            </span>
                            {cls.isDemo && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                Demo
                              </span>
                            )}
                            {cls.examType === "MOCK" && (
                              <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                                Mock
                              </span>
                            )}
                          </div>
                          <p className="text-muted truncate text-[11px]">
                            {cls.academicYear} &middot; {cls.term} &middot; {cls.level} &middot;{" "}
                            {studentCount} student{studentCount === 1 ? "" : "s"}
                          </p>
                        </div>
                      </div>
                      {otherGroup && (
                        <span className="bg-subtle text-muted shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                          In {otherGroup.name}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            {isLoadingPreview && (
              <p className="text-muted text-xs">Checking stream weights and subject alignment...</p>
            )}

            {/* Hard Blocks */}
            {validation.hardBlocks.length > 0 && (
              <div
                role="alert"
                className="space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-200"
              >
                {validation.hardBlocks.map((issue) => (
                  <div key={issue.code} className="flex items-start gap-2">
                    <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    <div>
                      <p className="font-bold">{issue.message}</p>
                      {issue.affectedClasses && (
                        <p className="mt-0.5 text-[11px] opacity-90">
                          {issue.affectedClasses.join(" • ")}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Soft Mismatch Warnings + Explicit Confirmation */}
            {validation.isValid && validation.warnings.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                {validation.warnings.map((warning) => (
                  <div key={warning.code} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div>
                      <p className="font-bold">{warning.message}</p>
                      {warning.affectedClasses && (
                        <p className="mt-0.5 text-[11px] opacity-90">
                          {warning.affectedClasses.join(" • ")}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
                <label className="flex cursor-pointer items-center gap-2 border-t border-amber-300/60 pt-2 font-bold dark:border-amber-700/60">
                  <input
                    type="checkbox"
                    checked={proceedWithWarnings}
                    onChange={(e) => setProceedWithWarnings(e.target.checked)}
                    className="accent-primary h-4 w-4 rounded"
                  />
                  <span data-record="true">
                    Proceed anyway — I understand these streams have differences
                  </span>
                </label>
              </div>
            )}

            {/* Mixed Demo Info Notice */}
            {validation.infoNotices.length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <p>{validation.infoNotices[0].message}</p>
              </div>
            )}

            {/* Subject Alignment Preview (D2) */}
            {validation.isValid && showSubjectAlignment && subjectAlignment && (
              <div className="border-border bg-subtle/40 space-y-2 rounded-xl border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p
                    data-record="true"
                    className="text-main flex items-center gap-1.5 text-xs font-bold"
                  >
                    <GitMerge className="text-primary-text h-3.5 w-3.5" />
                    <span>Subject Alignment Preview</span>
                  </p>
                  {Object.keys(subjectOverrides).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSubjectOverrides({})}
                      data-record="true"
                      className="text-primary-text inline-flex items-center gap-1 text-[11px] font-bold hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset mappings</span>
                    </button>
                  )}
                </div>
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                  {subjectAlignment.groups.map((group) => {
                    const isPartial =
                      loadedStreams.length > 1 && group.streamCoverageCount < loadedStreams.length;
                    return (
                      <div
                        key={group.canonicalName}
                        className="border-border bg-surface flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-main font-bold">{group.canonicalName}</span>
                          <span className="text-muted">
                            ({group.streamCoverageCount}/{loadedStreams.length})
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {group.variants.map((variant) => (
                            <span
                              key={`${group.canonicalName}-${variant.rawName}`}
                              className="bg-subtle inline-flex items-center gap-1 rounded px-1.5 py-0.5"
                            >
                              <span>&ldquo;{variant.rawName}&rdquo;</span>
                              {variant.source === "auto" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSubjectOverrides((prev) => ({
                                      ...prev,
                                      [variant.rawName]: variant.rawName,
                                    }))
                                  }
                                  className="text-primary-text font-bold hover:underline"
                                >
                                  Undo
                                </button>
                              )}
                              {(isPartial || variant.source === "manual") && (
                                <select
                                  aria-label={`Map subject ${variant.rawName}`}
                                  value={group.canonicalName}
                                  onChange={(e) =>
                                    setSubjectOverrides((prev) => ({
                                      ...prev,
                                      [variant.rawName]: e.target.value,
                                    }))
                                  }
                                  className="border-border bg-surface text-main rounded border px-1 py-0.5 text-[11px] font-semibold"
                                >
                                  <option value={variant.rawName}>Keep {variant.rawName}</option>
                                  {canonicalChoices
                                    .filter((choice) => choice !== variant.rawName)
                                    .map((choice) => (
                                      <option key={choice} value={choice}>
                                        Map to {choice}
                                      </option>
                                    ))}
                                </select>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Report Card Rank Display (D9) */}
            <div className="border-border bg-subtle/40 space-y-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-main text-xs font-bold" data-record="true">
                  Report Card Rank Display
                </p>
                <span className="text-muted text-[11px]" data-record="true">
                  Defaults to Class only
                </span>
              </div>
              <div
                role="group"
                aria-label="Report card rank display"
                className="border-border bg-surface grid grid-cols-3 rounded-lg border p-0.5"
              >
                {(
                  [
                    { value: "class", label: "Class only" },
                    { value: "level", label: "Level overall" },
                    { value: "both", label: "Both" },
                  ] as const
                ).map((option) => {
                  const isActive = displayedRankingScope === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setRankingScope(option.value);
                        setRankingScopeChanged(true);
                      }}
                      data-record="true"
                      className={`rounded-md px-2 py-1.5 text-xs font-bold transition-colors ${
                        isActive
                          ? "bg-primary text-white shadow-2xs"
                          : "text-muted hover:text-main"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-muted text-[11px]">
                {displayedRankingScope === "class" && (
                  <>Example: Roll 42 &middot; Position 3rd</>
                )}
                {displayedRankingScope === "level" && (
                  <>
                    Example: Roll 125 ({groupName.trim() || "JHS 1"}) &middot; Position 7th (
                    {groupName.trim() || "JHS 1"})
                  </>
                )}
                {displayedRankingScope === "both" && (
                  <>
                    Example: Roll 42 (125 in {groupName.trim() || "JHS 1"}) &middot; Position 3rd
                    (7th in {groupName.trim() || "JHS 1"})
                  </>
                )}
              </p>
            </div>

            <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <button
                type="button"
                onClick={
                  initialGroupId && !navigatedToList
                    ? onClose
                    : () => {
                        setNavigatedToList(true);
                        setView("list");
                      }
                }
                data-record="true"
                className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-xl border px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canSave}
                onClick={() => void handleSave()}
                data-record="true"
                className="bg-primary hover:bg-primary/90 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Check className="h-4 w-4" />
                <span>{isSubmitting ? "Saving..." : "Save Level Group"}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
