import type { PrintMode, SchoolSettings } from "../types";
import type { BroadsheetDensity, BroadsheetModel } from "../utils/broadsheetData";

export const A4_LANDSCAPE_WIDTH_PX = 1123;
export const A4_LANDSCAPE_HEIGHT_PX = 794;

interface BroadsheetPrintViewProps {
  model: BroadsheetModel;
  settings: SchoolSettings;
  printMode: PrintMode;
  effectiveScale: number;
  isCompactPreview: boolean;
  previewZoom: "fit" | "full";
}

const DENSITY_CLASSES: Record<
  BroadsheetDensity,
  {
    tableText: string;
    headCell: string;
    bodyCell: string;
  }
> = {
  comfortable: {
    tableText: "text-[10px] leading-[13px]",
    headCell: "px-1.5 py-1.5",
    bodyCell: "px-1.5 py-[3.5px]",
  },
  compact: {
    tableText: "text-[9px] leading-[12px]",
    headCell: "px-1 py-1",
    bodyCell: "px-1 py-[2.5px]",
  },
  dense: {
    tableText: "text-[8px] leading-[11px]",
    headCell: "px-0.5 py-1",
    bodyCell: "px-0.5 py-[2px]",
  },
};

export function BroadsheetPrintView({
  model,
  settings,
  printMode,
  effectiveScale,
  isCompactPreview,
  previewZoom,
}: BroadsheetPrintViewProps) {
  const isBw = printMode === "bw";
  const accentColor =
    !isBw && settings.useCustomTemplateColor && settings.primaryColor
      ? settings.primaryColor
      : "#1e3a8a";
  const densityStyle = DENSITY_CLASSES[model.density];
  const isCombined = model.scope === "combined";
  const subjectCount = model.subjectColumns.length;

  const nameColWidth = isCombined
    ? subjectCount >= 11
      ? "w-[130px]"
      : "w-[152px]"
    : subjectCount >= 11
      ? "w-[146px]"
      : "w-[178px]";

  const weightsLabel =
    model.examType === "MOCK"
      ? "Mock (0/100)"
      : `${settings.classScoreMax}/${settings.examScoreMax}`;
  const rankCriterionLabel =
    model.effectiveRankBy === "aggregate" ? "Aggregate (lowest first)" : "Average (%)";

  const badgeLabel = isCombined
    ? "COMBINED LEVEL BROADSHEET"
    : model.examType === "MOCK"
      ? "MOCK MASTER BROADSHEET"
      : "MASTER BROADSHEET";

  const schoolNameDisplay = settings.schoolName?.trim() || "School Name";
  const subtitleParts = [settings.schoolMotto?.trim(), settings.address?.trim()].filter(Boolean);
  const summaryColsLeadingSpan = isCombined ? 4 : 2;
  const abbreviatedColumns = model.subjectColumns.filter((col) => col.isAbbreviated);

  return (
    <>
      {model.pages.map((page) => (
        <div
          key={page.pageNumber}
          data-is-last={page.isLastPage ? "true" : undefined}
          style={
            effectiveScale < 1
              ? { height: `${Math.ceil(A4_LANDSCAPE_HEIGHT_PX * effectiveScale) + 12}px` }
              : undefined
          }
          className={`broadsheet-wrapper ph-no-capture mb-4 flex overflow-hidden sm:mb-6 print:m-0 print:mb-0 print:block print:h-[209mm] print:overflow-hidden print:p-0 ${
            previewZoom === "full" && isCompactPreview
              ? "w-max min-w-full justify-start"
              : "justify-center"
          }`}
        >
          <div
            style={effectiveScale < 1 ? { transform: `scale(${effectiveScale})` } : undefined}
            className="broadsheet-scale-stage origin-top transform print:w-full print:scale-100 print:transform-none"
          >
            <section
              data-pdf-broadsheet-page="true"
              data-paper-surface="true"
              aria-label={`Broadsheet page ${page.pageNumber} of ${page.totalPages}`}
              className="broadsheet-page flex flex-col justify-between bg-white p-[7mm] text-black shadow-2xl print:shadow-none"
            >
              <div className="min-h-0 flex-1">
                {/* HEADER */}
                {page.isFirstPage ? (
                  <header
                    className={`mb-2.5 flex items-center justify-between gap-4 border-b-2 pb-2 ${
                      isBw ? "border-gray-800" : ""
                    }`}
                    style={!isBw ? { borderColor: accentColor } : undefined}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {settings.logoUrl && (
                        <img
                          src={settings.logoUrl}
                          alt={`${schoolNameDisplay} crest`}
                          className={`h-11 w-11 shrink-0 object-contain ${
                            isBw ? "grayscale contrast-125" : ""
                          }`}
                        />
                      )}
                      <div className="min-w-0">
                        <h2
                          className={`truncate text-base font-black tracking-tight uppercase ${
                            isBw ? "text-black" : "text-slate-900"
                          }`}
                        >
                          {schoolNameDisplay}
                        </h2>
                        {subtitleParts.length > 0 && (
                          <p className="truncate text-[10px] font-medium text-slate-600">
                            {subtitleParts.join(" • ")}
                          </p>
                        )}
                        {isCombined && model.streamNames.length > 0 && (
                          <p className="mt-0.5 truncate text-[10px] font-semibold text-slate-700">
                            Streams: {model.streamNames.join(", ")}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <span
                          className={`rounded px-2 py-0.5 text-[9px] font-black tracking-wider uppercase ${
                            isBw
                              ? "border border-gray-800 bg-gray-100 text-black"
                              : "text-white"
                          }`}
                          style={!isBw ? { backgroundColor: accentColor } : undefined}
                        >
                          {badgeLabel}
                        </span>
                        <span className="text-sm font-black text-slate-900">{model.title}</span>
                      </div>
                      <p className="mt-1 text-[10px] font-medium text-slate-700">
                        {settings.academicYear} &bull; {settings.term} &bull; {model.schoolLevel}{" "}
                        &bull; {weightsLabel} &bull; Ranked by {rankCriterionLabel}
                      </p>
                      <p className="text-[9.5px] font-semibold text-slate-600">
                        Roll: {model.summary.totalStudents} ({model.summary.gradedStudents} Ranked
                        {model.summary.pendingStudents > 0
                          ? `, ${model.summary.pendingStudents} Pending`
                          : ""}
                        )
                      </p>
                    </div>
                  </header>
                ) : (
                  <header
                    className={`mb-2 flex items-center justify-between border-b pb-1 text-[10px] ${
                      isBw ? "border-gray-500 text-black" : "border-slate-300 text-slate-700"
                    }`}
                  >
                    <span className="truncate font-bold uppercase">
                      {schoolNameDisplay} &mdash; {model.title} ({settings.term}{" "}
                      {settings.academicYear})
                    </span>
                    <span className="shrink-0 font-semibold">
                      Continuation &bull; Page {page.pageNumber} of {page.totalPages}
                    </span>
                  </header>
                )}

                {/* MARK SHEET TABLE */}
                <table
                  className={`w-full table-fixed border-collapse ${densityStyle.tableText} ${
                    isBw ? "border border-gray-500" : "border border-slate-300"
                  }`}
                >
                  <thead>
                    <tr
                      className={
                        isBw
                          ? "border-b border-gray-600 bg-gray-100 text-black"
                          : "border-b border-slate-300 text-white"
                      }
                      style={!isBw ? { backgroundColor: accentColor } : undefined}
                    >
                      <th
                        scope="col"
                        className={`w-11 border-r text-center font-extrabold whitespace-nowrap ${densityStyle.headCell} ${
                          isBw ? "border-gray-400" : "border-white/25"
                        }`}
                      >
                        {isCombined ? "O.Pos" : "Pos"}
                      </th>
                      {isCombined && (
                        <>
                          <th
                            scope="col"
                            className={`w-16 border-r text-left font-extrabold whitespace-nowrap ${densityStyle.headCell} ${
                              isBw ? "border-gray-400" : "border-white/25"
                            }`}
                          >
                            Class
                          </th>
                          <th
                            scope="col"
                            className={`w-10 border-r text-center font-extrabold whitespace-nowrap ${densityStyle.headCell} ${
                              isBw ? "border-gray-400" : "border-white/25"
                            }`}
                          >
                            C.Pos
                          </th>
                        </>
                      )}
                      <th
                        scope="col"
                        className={`${nameColWidth} border-r text-left font-extrabold whitespace-nowrap ${densityStyle.headCell} ${
                          isBw ? "border-gray-400" : "border-white/25"
                        }`}
                      >
                        Student Name
                      </th>
                      {model.subjectColumns.map((col) => (
                        <th
                          key={col.name}
                          scope="col"
                          title={col.name}
                          className={`border-r text-center font-extrabold whitespace-nowrap ${densityStyle.headCell} ${
                            isBw ? "border-gray-400" : "border-white/25"
                          }`}
                        >
                          {col.shortLabel}
                        </th>
                      ))}
                      <th
                        scope="col"
                        className={`w-12 border-r text-right font-extrabold whitespace-nowrap ${densityStyle.headCell} ${
                          isBw ? "border-gray-400" : "border-white/25"
                        }`}
                      >
                        Total
                      </th>
                      <th
                        scope="col"
                        className={`w-12 border-r text-right font-extrabold whitespace-nowrap ${densityStyle.headCell} ${
                          isBw ? "border-gray-400" : "border-white/25"
                        }`}
                      >
                        Avg
                      </th>
                      {model.showAggregateColumn && (
                        <th
                          scope="col"
                          className={`w-10 text-center font-extrabold whitespace-nowrap ${densityStyle.headCell}`}
                        >
                          Agg
                        </th>
                      )}
                    </tr>
                  </thead>

                  <tbody>
                    {page.rows.map((row) => {
                      const isTopThree =
                        row.rankNumber !== null && row.rankNumber >= 1 && row.rankNumber <= 3;
                      return (
                        <tr
                          key={row.rowKey}
                          className={`border-b ${
                            isBw
                              ? "border-gray-300 odd:bg-white even:bg-gray-50"
                              : "border-slate-200 odd:bg-white even:bg-slate-50/75"
                          }`}
                        >
                          <td
                            className={`border-r text-center font-bold whitespace-nowrap ${densityStyle.bodyCell} ${
                              isBw
                                ? "border-gray-300 text-black"
                                : isTopThree
                                  ? "border-slate-200 text-blue-800"
                                  : row.isPending
                                    ? "border-slate-200 text-slate-400"
                                    : "border-slate-200 text-slate-800"
                            }`}
                          >
                            {row.rankLabel}
                          </td>
                          {isCombined && (
                            <>
                              <td
                                className={`truncate border-r whitespace-nowrap ${densityStyle.bodyCell} ${
                                  isBw ? "border-gray-300" : "border-slate-200"
                                }`}
                              >
                                {row.streamName || "—"}
                              </td>
                              <td
                                className={`border-r text-center whitespace-nowrap ${densityStyle.bodyCell} ${
                                  isBw ? "border-gray-300" : "border-slate-200 text-slate-700"
                                }`}
                              >
                                {row.classPosition || "—"}
                              </td>
                            </>
                          )}
                          <td
                            className={`truncate border-r font-semibold whitespace-nowrap ${densityStyle.bodyCell} ${
                              isBw ? "border-gray-300 text-black" : "border-slate-200 text-slate-900"
                            }`}
                          >
                            {row.name}
                          </td>
                          {model.subjectColumns.map((col) => {
                            const score = row.subjectTotals[col.name];
                            const isIncomplete = Boolean(row.incompleteSubjects?.[col.name]);
                            const isFailing =
                              !isIncomplete &&
                              score !== null &&
                              score !== undefined &&
                              score < 50;
                            return (
                              <td
                                key={col.name}
                                title={
                                  isIncomplete
                                    ? "Incomplete score — excluded from Subject Mean & Pass Rate"
                                    : undefined
                                }
                                className={`border-r text-center tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                                  isBw
                                    ? isIncomplete
                                      ? "border-gray-300 text-gray-500 italic"
                                      : "border-gray-300 text-black"
                                    : isIncomplete
                                      ? "border-slate-200 text-slate-400 italic"
                                      : isFailing
                                        ? "border-slate-200 font-semibold text-red-700"
                                        : "border-slate-200 text-slate-800"
                                }`}
                              >
                                {score !== null && score !== undefined ? score : "—"}
                              </td>
                            );
                          })}
                          <td
                            className={`border-r text-right font-semibold tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                              isBw ? "border-gray-300" : "border-slate-200"
                            }`}
                          >
                            {row.totalScore > 0 ? row.totalScore : "—"}
                          </td>
                          <td
                            className={`border-r text-right font-bold tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                              isBw
                                ? "border-gray-300"
                                : !row.isPending && row.averageScore < 50
                                  ? "border-slate-200 text-red-700"
                                  : "border-slate-200 text-slate-900"
                            }`}
                          >
                            {row.totalScore > 0 ? `${row.averageScore.toFixed(1)}%` : "—"}
                          </td>
                          {model.showAggregateColumn && (
                            <td
                              className={`text-center font-semibold tabular-nums whitespace-nowrap ${densityStyle.bodyCell}`}
                            >
                              {row.aggregate !== null ? row.aggregate : "—"}
                            </td>
                          )}
                        </tr>
                      );
                    })}

                    {/* SUMMARY ROWS ON FINAL PAGE */}
                    {page.isLastPage && (
                      <>
                        <tr
                          className={`border-t-2 font-bold ${
                            isBw
                              ? "border-gray-700 bg-gray-100 text-black"
                              : "border-slate-400 bg-slate-100 text-slate-900"
                          }`}
                        >
                          <td
                            colSpan={summaryColsLeadingSpan}
                            className={`border-r text-left uppercase ${densityStyle.bodyCell} ${
                              isBw ? "border-gray-400" : "border-slate-300"
                            }`}
                          >
                            Subject Mean
                          </td>
                          {model.subjectColumns.map((col) => {
                            const stat = model.summary.subjectStats[col.name];
                            return (
                              <td
                                key={col.name}
                                className={`border-r text-center tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                                  isBw ? "border-gray-400" : "border-slate-300"
                                }`}
                              >
                                {stat?.meanScore !== null && stat?.meanScore !== undefined
                                  ? stat.meanScore.toFixed(1)
                                  : "—"}
                              </td>
                            );
                          })}
                          <td
                            className={`border-r text-right tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                              isBw ? "border-gray-400" : "border-slate-300"
                            }`}
                          >
                            {model.summary.gradedStudents > 0
                              ? model.summary.meanTotalScore.toFixed(1)
                              : "—"}
                          </td>
                          <td
                            className={`border-r text-right tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                              isBw ? "border-gray-400" : "border-slate-300"
                            }`}
                          >
                            {model.summary.gradedStudents > 0
                              ? `${model.summary.averageScore.toFixed(1)}%`
                              : "—"}
                          </td>
                          {model.showAggregateColumn && (
                            <td
                              className={`text-center tabular-nums whitespace-nowrap ${densityStyle.bodyCell}`}
                            >
                              {model.summary.meanAggregate !== null
                                ? model.summary.meanAggregate.toFixed(1)
                                : "—"}
                            </td>
                          )}
                        </tr>
                        <tr
                          className={`border-t font-bold ${
                            isBw
                              ? "border-gray-400 bg-gray-50 text-black"
                              : "border-slate-300 bg-slate-50 text-slate-800"
                          }`}
                        >
                          <td
                            colSpan={summaryColsLeadingSpan}
                            className={`border-r text-left uppercase ${densityStyle.bodyCell} ${
                              isBw ? "border-gray-400" : "border-slate-300"
                            }`}
                          >
                            Pass Rate (&ge;50%)
                          </td>
                          {model.subjectColumns.map((col) => {
                            const stat = model.summary.subjectStats[col.name];
                            return (
                              <td
                                key={col.name}
                                className={`border-r text-center tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                                  isBw ? "border-gray-400" : "border-slate-300"
                                }`}
                              >
                                {stat?.passRate !== null && stat?.passRate !== undefined
                                  ? `${stat.passRate}%`
                                  : "—"}
                              </td>
                            );
                          })}
                          <td
                            className={`border-r text-right tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                              isBw ? "border-gray-400" : "border-slate-300"
                            }`}
                          >
                            &mdash;
                          </td>
                          <td
                            className={`border-r text-right tabular-nums whitespace-nowrap ${densityStyle.bodyCell} ${
                              isBw ? "border-gray-400" : "border-slate-300"
                            }`}
                          >
                            {model.summary.gradedStudents > 0 ? `${model.summary.passRate}%` : "—"}
                          </td>
                          {model.showAggregateColumn && (
                            <td
                              className={`text-center tabular-nums whitespace-nowrap ${densityStyle.bodyCell}`}
                            >
                              &mdash;
                            </td>
                          )}
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>

              {/* FINAL PAGE SUMMARY STRIP, SUBJECT KEY & SIGNATURE BLOCK */}
              <div className="mt-2 space-y-1.5">
                {page.isLastPage && (
                  <>
                    <div
                      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded border px-2.5 py-1 text-[9px] ${
                        isBw
                          ? "border-gray-400 bg-gray-50 text-black"
                          : "border-slate-200 bg-slate-50 text-slate-800"
                      }`}
                    >
                      <span>
                        <strong>Summary:</strong> {model.summary.gradedStudents} Ranked /{" "}
                        {model.summary.totalStudents} Total
                        {model.summary.pendingStudents > 0
                          ? ` (${model.summary.pendingStudents} Pending)`
                          : ""}
                      </span>
                      <span>
                        <strong>Average:</strong> {model.summary.averageScore.toFixed(1)}% &bull;{" "}
                        <strong>High:</strong> {model.summary.highestScore.toFixed(1)}% &bull;{" "}
                        <strong>Low:</strong> {model.summary.lowestScore.toFixed(1)}%
                      </span>
                      <span>
                        <strong>Pass (&ge;50%):</strong> {model.summary.passRate}% &bull;{" "}
                        <strong>Excellence (&ge;80%):</strong> {model.summary.excellenceRate}%
                        {model.summary.meanAggregate !== null
                          ? ` • Mean Agg: ${model.summary.meanAggregate.toFixed(1)}`
                          : ""}
                      </span>
                    </div>

                    {model.hasAbbreviatedHeaders && abbreviatedColumns.length > 0 && (
                      <p className="text-[8.5px] leading-tight text-slate-600">
                        <strong className="text-slate-800">Subject Key:</strong>{" "}
                        {abbreviatedColumns
                          .map((col) => `${col.shortLabel} = ${col.name}`)
                          .join(" • ")}
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-12 pt-2 text-[9.5px]">
                      <div>
                        <div className="mb-1 flex h-8 items-end">
                          {!isCombined && settings.teacherSignature && (
                            <img
                              src={settings.teacherSignature}
                              alt="Form Master signature"
                              className={`max-h-8 max-w-36 object-contain ${
                                isBw ? "grayscale contrast-125" : ""
                              }`}
                            />
                          )}
                        </div>
                        <div className="border-t border-slate-400 pt-1">
                          <p className="font-bold text-slate-900">
                            {isCombined ? "Examination Officer" : "Form Master / Class Teacher"}
                          </p>
                          <p className="text-[8.5px] text-slate-600">
                            {!isCombined && settings.classTeacherName?.trim()
                              ? `${settings.classTeacherName.trim()} • Signature & Date`
                              : "Name, Signature & Date"}
                          </p>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex h-8 items-end">
                          {settings.headTeacherSignature && (
                            <img
                              src={settings.headTeacherSignature}
                              alt="Headteacher signature"
                              className={`max-h-8 max-w-36 object-contain ${
                                isBw ? "grayscale contrast-125" : ""
                              }`}
                            />
                          )}
                        </div>
                        <div className="border-t border-slate-400 pt-1">
                          <p className="font-bold text-slate-900">Headteacher / Headmaster</p>
                          <p className="text-[8.5px] text-slate-600">
                            {settings.headTeacherName?.trim()
                              ? `${settings.headTeacherName.trim()} • Signature, Date & Stamp`
                              : "Name, Signature, Date & Stamp"}
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                <footer className="flex items-center justify-between border-t border-slate-200 pt-1 text-[8px] text-slate-500">
                  <span>
                    Generated with Repota &bull; {model.title} &bull; Ranked by {rankCriterionLabel}
                  </span>
                  <span>
                    Page {page.pageNumber} of {page.totalPages}
                  </span>
                </footer>
              </div>
            </section>
          </div>
        </div>
      ))}
    </>
  );
}
