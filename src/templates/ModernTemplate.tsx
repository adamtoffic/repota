import { memo } from "react";
import type { ReportTemplateProps } from "../types";
import {
  DEFAULT_PAYMENT_NOTE,
  formatReportClassSize,
  formatReportDate,
  formatReportPosition,
  formatReportSubjectPosition,
  getActivePrivateFeeItems,
  hasActiveLevelRankingDisplay,
  resolvePositionVisibility,
} from "../utils/privateSchoolFees";
import { generateHeadmasterRemark } from "../utils/remarkGenerator";
import { getReportPalette, mixHex } from "../utils/reportTheme";
import { TemplatePageFrame } from "./TemplatePageFrame";

export const ModernTemplate = memo(function ModernTemplate({
  student,
  settings,
  printMode,
}: ReportTemplateProps) {
  const isIslamic = settings.schoolType === "ISLAMIC";
  const isKG = settings.level === "KG";
  const isMock = settings.examType === "MOCK";
  const isThirdTerm = settings.term === "Third Term";
  const isPrivate = settings.schoolType === "PRIVATE";
  const activeFees = getActivePrivateFeeItems(settings);
  const hasAnyFee = activeFees.length > 0;
  const showArrears =
    isPrivate &&
    Boolean(settings.showStudentFeeArrearsOnReport) &&
    typeof student.feeArrears === "number" &&
    student.feeArrears > 0;
  const paymentNote = settings.feePaymentNote?.trim() || DEFAULT_PAYMENT_NOTE;
  const { showClassPositionSummary, showSubjectPosition } = resolvePositionVisibility(settings);
  const formattedClassSize = formatReportClassSize(student, settings);
  const formattedPosition = formatReportPosition(student, settings);
  const isLevelRankDisplayed = hasActiveLevelRankingDisplay(student, settings);
  const headmasterRemark = generateHeadmasterRemark(
    student.averageScore,
    settings.term,
    [],
    `${student.id}|${settings.term}|${student.averageScore}`,
  );

  // ---------------------------------------------------------------------------
  // 🎨 PRINT MODE & CUSTOM SCHOOL COLOR LOGIC
  // ---------------------------------------------------------------------------
  const isBW = printMode === "bw";
  const imgFilter = isBW ? "grayscale" : "";
  const palette = getReportPalette({
    settings,
    printMode,
    defaultPrimary: "#0f766e",
  });
  const useCustom = palette.isCustomActive && !isBW;

  // ── Brand Color Variables ──────────────────────────────────────────────────
  const brandBgLight = isBW ? "bg-gray-50" : "bg-teal-50"; // subtle page fills
  const brandBgSolid = isBW ? "bg-gray-200" : "bg-teal-100"; // medium fills
  const brandBgDark = isBW ? "bg-gray-900" : "bg-teal-700"; // dominant accent
  const brandBorder = isBW ? "border-gray-500" : "border-teal-300"; // containers
  const brandDivide = isBW ? "divide-gray-300" : "divide-teal-200"; // table rows
  const brandTextDark = isBW ? "text-gray-900" : "text-teal-900"; // headings
  const brandTextAccent = isBW ? "text-gray-700" : "text-teal-600"; // secondary text
  const brandTextLabel = isBW ? "text-gray-700" : "text-teal-700"; // labels
  const badgeBg = isBW ? "bg-gray-800" : "bg-teal-700"; // report badge
  const sigLine = isBW ? "border-gray-600" : "border-teal-400"; // signature lines
  const redText = isBW
    ? "text-gray-900 font-black underline decoration-2 underline-offset-2"
    : "text-red-600 font-black";

  const customBorder = useCustom ? { borderColor: palette.primaryBorder } : undefined;
  const customSoftBg = useCustom ? { backgroundColor: palette.primarySoft } : undefined;
  const customMediumBg = useCustom ? { backgroundColor: palette.primaryMedium } : undefined;
  const customDarkBg = useCustom
    ? { backgroundColor: palette.primary, color: palette.onPrimary }
    : undefined;
  const customTextDark = useCustom ? { color: palette.primaryDark } : undefined;
  const customTextAccent = useCustom ? { color: palette.primary } : undefined;

  const subjectCount = student.subjects.length;
  const density =
    subjectCount > 14
      ? {
          rootGap: "gap-2.5",
          rowPy: "py-0.5",
          headerPy: "py-1.5",
          textSize: "text-[11px]",
          remSize: "text-[10px]",
        }
      : subjectCount > 10
        ? {
            rootGap: "gap-3.5",
            rowPy: "py-1",
            headerPy: "py-2",
            textSize: "text-xs",
            remSize: "text-[10px]",
          }
        : {
            rootGap: "gap-5",
            rowPy: "py-2",
            headerPy: "py-2.5",
            textSize: "text-[13px]",
            remSize: "text-[11px]",
          };

  return (
    <div
      className={`report-page relative mx-auto box-border grid min-h-[297mm] w-[210mm] grid-rows-[auto_1fr_auto] ${density.rootGap} bg-white p-[10mm] text-gray-800 print:h-[296.5mm] print:overflow-hidden print:border-none ${
        isIslamic ? "font-arabic" : "font-sans"
      }`}
    >
      {/* 🛡️ WATERMARK */}
      <div
        className={`pointer-events-none absolute inset-0 z-0 bg-[url('/assets/coat-of-arms.png')] bg-size-[50%] bg-center bg-no-repeat opacity-[0.04] ${isBW ? "grayscale" : ""}`}
      />
      <TemplatePageFrame
        variant="modern"
        primaryColor={isBW ? "#111827" : palette.primary}
        secondaryColor={
          isBW ? "#6b7280" : useCustom ? palette.accent : mixHex(palette.primary, "#ffffff", 0.55)
        }
      />
      {/* ==========================================
          HEADER
          ========================================== */}
      <header className={`relative z-10 flex items-center justify-between border-b-2 ${brandBorder} pb-4`} style={customBorder}>
        {/* School Logo */}
        {settings.logoUrl ? (
          <div
            className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border-2 ${brandBorder} ${brandBgLight} p-2`}
            style={{ ...customBorder, ...customSoftBg }}
          >
            <img
              src={settings.logoUrl}
              alt="Logo"
              className={`max-h-full max-w-full object-contain ${imgFilter}`}
            />
          </div>
        ) : (
          <div className="h-20 w-20 shrink-0" aria-hidden="true" />
        )}

        {/* School Details — centred */}
        <div className="flex-1 px-5 text-center">
          {isIslamic && (
            <p className="font-arabic mb-0.5 text-sm font-bold" style={customTextAccent}>
              بسم الله الرحمن الرحيم
            </p>
          )}
          <h1 className={`text-2xl font-black tracking-tight uppercase ${brandTextDark}`} style={customTextDark}>
            {settings.schoolName}
          </h1>
          {settings.address && <p className="mt-0.5 text-xs text-gray-500">{settings.address}</p>}
          {(settings.phoneNumber || settings.email) && (
            <p className="mt-0.5 text-xs text-gray-500">
              {settings.phoneNumber && `Tel: ${settings.phoneNumber}`}
              {settings.phoneNumber && settings.email && ` • `}
              {settings.email && settings.email}
            </p>
          )}
          {settings.schoolMotto && (
            <p className={`mt-1 text-xs font-semibold italic ${brandTextAccent}`} style={customTextAccent}>
              "{settings.schoolMotto}"
            </p>
          )}
          <div className="mt-1.5 flex justify-center gap-4 text-[11px] font-semibold text-gray-600">
            <span>{settings.academicYear}</span>
            <span>•</span>
            <span>{settings.term}</span>
          </div>
          <div className="mt-2">
            <span
              className={`inline-block rounded-md px-6 py-1 text-[11px] font-black tracking-[0.2em] uppercase shadow-sm ${
                useCustom ? "" : `text-white ${badgeBg}`
              }`}
              style={customDarkBg}
            >
              {isMock ? "Mock Exam Report" : "Terminal Report"}
            </span>
          </div>
        </div>

        {/* GES Logo */}
        <div className="flex h-20 w-20 shrink-0 items-center justify-center">
          <img
            src="/assets/ges-logo.png"
            alt="GES"
            className={`h-full w-full object-contain mix-blend-multiply ${imgFilter}`}
          />
        </div>
      </header>

      {/* ==========================================
          MAIN BODY: 70/30 Split
          ========================================== */}
      <main className="relative z-10 flex items-start gap-6">
        {/* LEFT COLUMN: Academic Table */}
        <div className="flex-[2.2]">
          <h3 className="mb-3 text-sm font-bold tracking-wider text-gray-900 uppercase">
            Academic Performance
          </h3>
          <div className={`overflow-hidden rounded-xl border ${brandBorder}`} style={customBorder}>
            <table className={`w-full text-left ${density.textSize}`}>
              <thead className={`border-b-2 ${brandBorder} ${brandBgSolid}`} style={{ ...customBorder, ...customMediumBg }}>
                <tr>
                  <th
                    className={`w-[38%] px-3 ${density.headerPy} text-left text-[10px] font-black uppercase ${brandTextDark}`}
                    style={customTextDark}
                  >
                    Learning Area
                  </th>
                  {!isMock ? (
                    <>
                      <th
                        className={`px-2 ${density.headerPy} text-center text-[10px] font-black uppercase ${brandTextDark}`}
                        style={customTextDark}
                      >
                        Class
                        <br />
                        <span className="text-[9px] font-semibold normal-case">
                          ({settings.classScoreMax})
                        </span>
                      </th>
                      <th
                        className={`px-2 ${density.headerPy} text-center text-[10px] font-black uppercase ${brandTextDark}`}
                        style={customTextDark}
                      >
                        Exam
                        <br />
                        <span className="text-[9px] font-semibold normal-case">
                          ({settings.examScoreMax})
                        </span>
                      </th>
                      <th
                        className={`px-2 ${density.headerPy} text-center text-[10px] font-black uppercase ${brandTextDark}`}
                        style={customTextDark}
                      >
                        Total
                        <br />
                        <span className="text-[9px] font-semibold normal-case">(100)</span>
                      </th>
                    </>
                  ) : (
                    <th
                      className={`px-2 ${density.headerPy} text-center text-[10px] font-black uppercase ${brandTextDark}`}
                      style={customTextDark}
                    >
                      Score
                      <br />
                      <span className="text-[9px] font-semibold normal-case">(100)</span>
                    </th>
                  )}
                  <th
                    className={`px-2 ${density.headerPy} text-center text-[10px] font-black uppercase ${brandTextDark}`}
                    style={customTextDark}
                  >
                    Grade
                  </th>
                  {showSubjectPosition && (
                    <th
                      className={`px-2 ${density.headerPy} text-center text-[10px] font-black uppercase ${brandTextDark}`}
                      style={customTextDark}
                    >
                      Pos
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className={`divide-y ${brandDivide}`}>
                {student.subjects.map((sub, idx) => (
                  <tr
                    key={sub.id}
                    className={idx % 2 === 1 ? brandBgLight : "bg-white"}
                    style={idx % 2 === 1 && useCustom ? { backgroundColor: palette.zebraBg } : undefined}
                  >
                    <td className={`px-3 ${density.rowPy} font-semibold text-gray-800`}>{sub.name}</td>
                    {!isMock ? (
                      <>
                        <td className={`px-2 ${density.rowPy} text-center text-gray-600`}>{sub.classScore}</td>
                        <td className={`px-2 ${density.rowPy} text-center text-gray-600`}>{sub.examScore}</td>
                        <td className={`px-2 ${density.rowPy} text-center font-bold ${brandTextDark}`} style={customTextDark}>
                          {sub.totalScore}
                        </td>
                      </>
                    ) : (
                      <td className={`px-2 ${density.rowPy} text-center font-bold ${brandTextDark}`} style={customTextDark}>
                        {sub.totalScore}
                      </td>
                    )}
                    <td
                      className={`px-2 ${density.rowPy} text-center font-bold ${
                        String(sub.grade).includes("9") || sub.grade === "F9" ? redText : ""
                      }`}
                    >
                      {sub.grade}
                    </td>
                    {showSubjectPosition && (
                      <td className={`px-2 ${density.rowPy} text-center text-xs whitespace-nowrap text-gray-500`}>
                        {formatReportSubjectPosition(sub, settings)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={`mt-3 rounded-lg border-2 ${brandBorder} ${brandBgLight} p-3`} style={{ ...customBorder, ...customSoftBg }}>
            <h4
              className={`mb-1.5 text-[9px] font-black tracking-wider uppercase ${brandTextLabel}`}
              style={customTextAccent}
            >
              Subject Remarks
            </h4>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              {student.subjects.map((sub) => (
                <div key={`rem-${sub.id}`} className={`flex items-baseline ${density.remSize}`}>
                  <span className={`w-24 truncate font-semibold ${brandTextAccent}`} style={customTextAccent}>
                    {sub.name}:
                  </span>
                  <span className="ml-1 text-gray-600 italic">{sub.remark}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Sidebar */}
        <div
          className={`flex flex-[0.85] flex-col gap-4 rounded-xl border-2 p-4 ${brandBgLight} ${brandBorder}`}
          style={{ ...customBorder, ...customSoftBg }}
        >
          <div className="text-center">
            <div
              className={`mx-auto mb-2 h-24 w-24 overflow-hidden rounded-full border-4 border-white bg-white ring-2 ${brandBorder} shadow-sm`}
              style={customBorder}
            >
              {student.pictureUrl ? (
                <img
                  src={student.pictureUrl}
                  alt={student.name}
                  className={`h-full w-full object-cover ${imgFilter}`}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gray-100 text-xs text-gray-400">
                  No Photo
                </div>
              )}
            </div>
            <h2 className="text-lg leading-tight font-black text-gray-900">{student.name}</h2>
            <p className={`mt-1 text-sm font-semibold ${brandTextAccent}`} style={customTextAccent}>
              {settings.className || student.className || settings.level}
            </p>
            <p className={isLevelRankDisplayed ? "mt-0.5 text-[11px] text-gray-500" : "mt-0.5 text-xs text-gray-500"}>
              Roll Size: {formattedClassSize}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div
              className={`rounded-lg border-2 ${brandBorder} bg-white p-2.5 text-center shadow-sm`}
              style={customBorder}
            >
              <span className={`mb-0.5 block text-[9px] font-black uppercase ${brandTextLabel}`} style={customTextAccent}>
                Average
              </span>
              <span className={`text-lg font-black ${brandTextDark}`} style={customTextDark}>
                {student.averageScore.toFixed(1)}
              </span>
            </div>
            <div
              className={`rounded-lg border-2 ${brandBorder} bg-white p-2.5 text-center shadow-sm`}
              style={customBorder}
            >
              <span className={`mb-0.5 block text-[9px] font-black uppercase ${brandTextLabel}`} style={customTextAccent}>
                {showClassPositionSummary && !isLevelRankDisplayed ? "Position" : "Total Score"}
              </span>
              <span className={`text-lg font-black ${brandTextDark}`} style={customTextDark}>
                {showClassPositionSummary && !isLevelRankDisplayed
                  ? formattedPosition
                  : student.totalScore}
              </span>
            </div>
            {showClassPositionSummary && (
              <div
                className={`col-span-2 flex items-center justify-between rounded-lg border-2 ${brandBorder} bg-white p-2.5 shadow-sm`}
                style={customBorder}
              >
                <span className={`text-[9px] font-black uppercase ${brandTextLabel}`} style={customTextAccent}>
                  {isLevelRankDisplayed ? "Position" : "Total Marks"}
                </span>
                <span
                  className={`${isLevelRankDisplayed ? "text-xs" : "text-base"} font-black whitespace-nowrap ${brandTextDark}`}
                  style={customTextDark}
                >
                  {isLevelRankDisplayed ? formattedPosition : student.totalScore}
                </span>
              </div>
            )}
            {!isKG && student.aggregate !== null && (
              <div
                className={`col-span-2 flex items-center justify-between rounded-lg p-2.5 shadow-sm ${
                  useCustom ? "" : `text-white ${brandBgDark}`
                }`}
                style={customDarkBg}
              >
                <span className="text-[9px] font-black uppercase opacity-80">Aggregate</span>
                <span className="text-lg font-black">{student.aggregate}</span>
              </div>
            )}
          </div>

          <div className={`space-y-2.5 border-t-2 pt-3 ${brandBorder}`} style={customBorder}>
            <div>
              <span className="mb-0.5 block text-[10px] font-bold text-gray-500 uppercase">
                Attendance
              </span>
              <span className="text-sm font-semibold text-gray-800">
                {student.attendancePresent ?? "-"} / {settings.totalAttendanceDays || "-"} Days
              </span>
            </div>
            <div>
              <span className="mb-0.5 block text-[10px] font-bold text-gray-500 uppercase">
                Conduct
              </span>
              <span className="text-sm font-semibold text-gray-800 capitalize">
                {student.conduct || "Satisfactory"}
              </span>
            </div>
            <div>
              <span className="mb-0.5 block text-[10px] font-bold text-gray-500 uppercase">
                Interest
              </span>
              <span className="text-sm font-semibold text-gray-800 capitalize">
                {student.interest || "Active Participant"}
              </span>
            </div>
          </div>
        </div>
      </main>

      {/* ==========================================
          FOOTER
          ========================================== */}
      <footer className="relative z-10 mt-auto space-y-4">
        <div className="flex gap-6">
          <div className={`flex-1 rounded-lg border-2 ${brandBorder} bg-white p-3`} style={customBorder}>
            <h4
              className={`mb-1.5 text-[9px] font-black tracking-wider uppercase ${brandTextLabel}`}
              style={customTextAccent}
            >
              Class Teacher's Remark
            </h4>
            <p className="min-h-9 text-xs leading-relaxed text-gray-700 italic">
              {student.teacherRemark?.trim() ? `"${student.teacherRemark.trim()}"` : "\u00A0"}
            </p>
          </div>
          <div className={`flex-1 rounded-lg border-2 ${brandBorder} bg-white p-3`} style={customBorder}>
            <h4
              className={`mb-1.5 text-[9px] font-black tracking-wider uppercase ${brandTextLabel}`}
              style={customTextAccent}
            >
              Headmaster's Remark
            </h4>
            <p className="min-h-9 text-xs leading-relaxed text-gray-700 italic">
              "{headmasterRemark || "Keep it up."}"
            </p>
          </div>
        </div>

        {(isThirdTerm || (isPrivate && (hasAnyFee || showArrears))) && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-t-2 border-b-2 ${brandBorder} ${brandBgLight} px-4 py-2.5`}
            style={{ ...customBorder, ...customSoftBg }}
          >
            {isThirdTerm && (
              <div>
                <span className="mr-3 text-[10px] font-bold tracking-wider text-gray-400 uppercase">
                  Status:
                </span>
                <span
                  className={`rounded-md px-3 py-1 text-sm font-black uppercase ${
                    useCustom ? "" : `text-white ${brandBgDark}`
                  }`}
                  style={customDarkBg}
                >
                  {student.promotionStatus || "Pending"}
                </span>
              </div>
            )}

            {isPrivate && (hasAnyFee || showArrears) && (
              <div className="flex flex-1 flex-wrap items-center justify-between gap-x-6 gap-y-1 text-sm">
                <div className="flex flex-wrap gap-6">
                  {activeFees.map((fee) => (
                    <div key={fee.id}>
                      <span className="text-xs text-gray-500">
                        {fee.label}
                        {fee.cycle ? ` (${fee.cycle})` : ""}:
                      </span>{" "}
                      <span className="font-bold">GH₵{fee.amount.toFixed(2)}</span>
                    </div>
                  ))}
                  {showArrears && (
                    <div>
                      <span className={`text-xs font-bold ${isBW ? "text-black" : "text-red-600"}`}>
                        Arrears:
                      </span>{" "}
                      <span className={`font-bold ${isBW ? "text-black underline" : "text-red-700"}`}>
                        GH₵{student.feeArrears!.toFixed(2)}
                      </span>
                    </div>
                  )}
                </div>
                <p className="w-full text-[9px] text-gray-600">{paymentNote}</p>
              </div>
            )}
          </div>
        )}

        <div className="flex items-end justify-between px-4 pt-6">
          <div className="w-48 text-center">
            <div className="mb-2 flex h-12 flex-col items-center justify-end">
              {settings.teacherSignature ? (
                <img
                  src={settings.teacherSignature}
                  alt="Sign"
                  className={`max-h-full object-contain ${imgFilter}`}
                />
              ) : (
                <div className="h-6 w-full" />
              )}
            </div>
            <div className={`border-t-2 ${sigLine} pt-1`} style={customBorder} />
            <p className="mt-1 text-[9px] font-black tracking-wider text-gray-600 uppercase">
              {settings.classTeacherName || "Class Teacher"}
            </p>
          </div>
          <div className="text-center">
            <p className="mb-1 text-[10px] font-bold tracking-wider text-gray-400 uppercase">
              Next Term Begins
            </p>
            <p className="text-sm font-black text-gray-800">
              {formatReportDate(settings.nextTermStarts, "To be determined")}
            </p>
          </div>
          <div className="w-48 text-center">
            <div className="mb-2 flex h-12 flex-col items-center justify-end">
              {settings.headTeacherSignature ? (
                <img
                  src={settings.headTeacherSignature}
                  alt="Sign"
                  className={`max-h-full object-contain ${imgFilter}`}
                />
              ) : (
                <div className="h-6 w-full" />
              )}
            </div>
            <div className={`border-t-2 ${sigLine} pt-1`} style={customBorder} />
            <p className="mt-1 text-[9px] font-black tracking-wider text-gray-600 uppercase">
              {settings.headTeacherName
                ? `${settings.headTeacherName} (HEAD TEACHER)`
                : "Headmaster"}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
});
