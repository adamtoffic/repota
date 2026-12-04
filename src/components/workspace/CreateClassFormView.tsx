import { useState } from "react";
import { Plus } from "lucide-react";
import type {
  AcademicPeriod,
  ClassWorkspaceMeta,
  ExamType,
  SchoolLevel,
  SchoolSettings,
} from "../../types";
import { suggestDuplicateClassName } from "../../utils/workspaceImportMatcher";
import { Input } from "../ui";

const LEVEL_OPTIONS: Array<{ value: SchoolLevel; label: string }> = [
  { value: "KG", label: "KG / Nursery" },
  { value: "PRIMARY", label: "Primary (Basic 1-6)" },
  { value: "JHS", label: "JHS (Basic 7-9)" },
  { value: "SHS", label: "SHS (Senior High)" },
];

const TERM_OPTIONS: AcademicPeriod[] = [
  "First Term",
  "Second Term",
  "Third Term",
  "First Semester",
  "Second Semester",
];

export interface CreateClassDraft {
  mode: "blank" | "duplicate";
  sourceClassId: string;
  name: string;
  level: SchoolLevel;
  academicYear: string;
  term: AcademicPeriod;
  examType: ExamType;
}

export function CreateClassFormView({
  titleId,
  classes,
  activeSettings,
  initialDraft,
  isSubmitting,
  onSubmit,
  onBack,
  onValidationError,
}: {
  titleId: string;
  classes: ClassWorkspaceMeta[];
  activeSettings: SchoolSettings;
  initialDraft: CreateClassDraft;
  isSubmitting: boolean;
  onSubmit: (draft: CreateClassDraft) => Promise<void>;
  onBack: () => void;
  onValidationError: (message: string) => void;
}) {
  const existingNames = classes.map((cls) => cls.name);
  const [createMode, setCreateMode] = useState<"blank" | "duplicate">(initialDraft.mode);
  const [sourceClassId, setSourceClassId] = useState<string>(initialDraft.sourceClassId);
  const [newName, setNewName] = useState<string>(initialDraft.name);
  const [newLevel, setNewLevel] = useState<SchoolLevel>(initialDraft.level);
  const [newAcademicYear, setNewAcademicYear] = useState<string>(initialDraft.academicYear);
  const [newTerm, setNewTerm] = useState<AcademicPeriod>(initialDraft.term);
  const [newExamType, setNewExamType] = useState<ExamType>(initialDraft.examType);

  const applyDuplicateSource = (nextSourceId: string) => {
    setCreateMode("duplicate");
    setSourceClassId(nextSourceId);
    const source = classes.find((cls) => cls.id === nextSourceId) ?? classes[0];
    if (source) {
      setNewLevel(source.level);
      setNewAcademicYear(source.academicYear);
      setNewTerm(source.term);
      setNewExamType(source.examType ?? "TERMLY");
      setNewName(suggestDuplicateClassName(source.name, existingNames));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      onValidationError("Please enter a class name.");
      return;
    }
    await onSubmit({
      mode: createMode,
      sourceClassId,
      name: trimmed,
      level: newLevel,
      academicYear: newAcademicYear.trim() || activeSettings.academicYear,
      term: newTerm,
      examType: newExamType,
    });
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div
        role="group"
        aria-label="Class creation mode"
        className="border-border bg-subtle grid grid-cols-2 gap-1 rounded-xl border p-1"
      >
        <button
          type="button"
          onClick={() => {
            setCreateMode("blank");
            setNewLevel(activeSettings.level);
            setNewAcademicYear(activeSettings.academicYear);
            setNewTerm(activeSettings.term);
            setNewExamType(activeSettings.examType ?? "TERMLY");
            setNewName("");
          }}
          aria-pressed={createMode === "blank"}
          className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
            createMode === "blank"
              ? "bg-surface text-main dark:bg-elevated shadow-xs"
              : "text-muted hover:text-main"
          }`}
          data-record="true"
        >
          Blank Class
        </button>
        <button
          type="button"
          onClick={() => applyDuplicateSource(sourceClassId)}
          aria-pressed={createMode === "duplicate"}
          className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
            createMode === "duplicate"
              ? "bg-surface text-main dark:bg-elevated shadow-xs"
              : "text-muted hover:text-main"
          }`}
          data-record="true"
        >
          Duplicate Settings
        </button>
      </div>

      {createMode === "duplicate" && (
        <div>
          <label
            htmlFor={`${titleId}-source-class`}
            className="text-muted mb-1 block text-xs font-bold uppercase"
          >
            Copy Subjects, SBA &amp; Style From
          </label>
          <select
            id={`${titleId}-source-class`}
            value={sourceClassId}
            onChange={(e) => applyDuplicateSource(e.target.value)}
            className="border-border-strong bg-input text-main w-full rounded-lg border px-3 py-2 text-sm font-medium"
          >
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name} ({cls.academicYear} · {cls.term})
              </option>
            ))}
          </select>
          <p className="text-muted mt-1 text-[11px]">
            Copies subjects, SBA tasks, grading weights, and school branding. Class teacher name
            &amp; signature start blank.
          </p>
        </div>
      )}

      <Input
        label="Class Name"
        type="text"
        required
        maxLength={80}
        value={newName}
        onChange={(e) => setNewName(e.target.value)}
        placeholder={createMode === "duplicate" ? "e.g. JHS 1B" : "e.g. JHS 2A or Basic 5"}
        autoFocus
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {createMode === "blank" && (
          <div>
            <label
              htmlFor={`${titleId}-level`}
              className="text-muted mb-1 block text-xs font-bold uppercase"
            >
              School Level
            </label>
            <select
              id={`${titleId}-level`}
              value={newLevel}
              onChange={(e) => setNewLevel(e.target.value as SchoolLevel)}
              className="border-border-strong bg-input text-main w-full rounded-lg border px-3 py-2 text-sm font-medium"
            >
              {LEVEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <Input
          label="Academic Year"
          type="text"
          maxLength={30}
          value={newAcademicYear}
          onChange={(e) => setNewAcademicYear(e.target.value)}
          placeholder="2025/2026"
        />

        <div>
          <label
            htmlFor={`${titleId}-term`}
            className="text-muted mb-1 block text-xs font-bold uppercase"
          >
            Term / Semester
          </label>
          <select
            id={`${titleId}-term`}
            value={newTerm}
            onChange={(e) => setNewTerm(e.target.value as AcademicPeriod)}
            className="border-border-strong bg-input text-main w-full rounded-lg border px-3 py-2 text-sm font-medium"
          >
            {TERM_OPTIONS.map((termOpt) => (
              <option key={termOpt} value={termOpt}>
                {termOpt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={`${titleId}-exam-type`}
            className="text-muted mb-1 block text-xs font-bold uppercase"
          >
            Exam Type
          </label>
          <select
            id={`${titleId}-exam-type`}
            value={newExamType}
            onChange={(e) => setNewExamType(e.target.value as ExamType)}
            className="border-border-strong bg-input text-main w-full rounded-lg border px-3 py-2 text-sm font-medium"
          >
            <option value="TERMLY">Termly Assessment</option>
            <option value="MOCK">Mock Exam (0/100)</option>
          </select>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onBack}
          disabled={isSubmitting}
          className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-lg border px-4 py-2 text-sm font-semibold"
        >
          Back
        </button>
        <button
          type="submit"
          disabled={isSubmitting || !newName.trim()}
          className="bg-primary hover:bg-primary/90 inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          data-record="true"
        >
          <Plus className="h-4 w-4" />
          <span>{isSubmitting ? "Creating..." : "Create Class"}</span>
        </button>
      </div>
    </form>
  );
}
