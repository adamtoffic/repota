import { memo } from "react";

export type TemplatePageFrameVariant =
  | "original"
  | "classic"
  | "executive"
  | "modern"
  | "scholar";

export interface TemplatePageFrameProps {
  variant: TemplatePageFrameVariant;
  primaryColor: string;
  secondaryColor?: string;
  accentColor?: string;
}

/**
 * Printer-safe (`>= 5mm` A4 inset) decorative border/edge overlay layered between the `z-0`
 * watermark and `z-10` content so adding frames causes zero internal grid reflow. Uses plain
 * CSS borders and solid hex colors for crisp `@media print` and `html2canvas-pro` PDF output.
 */
export const TemplatePageFrame = memo(function TemplatePageFrame({
  variant,
  primaryColor,
  secondaryColor,
  accentColor,
}: TemplatePageFrameProps) {
  if (variant === "original") {
    return (
      <div
        aria-hidden="true"
        data-template-frame="original"
        className="pointer-events-none absolute inset-[5mm] z-[1] border-2 p-[2.5px]"
        style={{ borderColor: primaryColor }}
      >
        <div
          className="h-full w-full border"
          style={{ borderColor: secondaryColor ?? primaryColor }}
        />
      </div>
    );
  }

  if (variant === "classic") {
    return (
      <div
        aria-hidden="true"
        data-template-frame="classic"
        className="pointer-events-none absolute inset-[5.5mm] z-[1] rounded-lg border-2 p-[2.5px]"
        style={{ borderColor: primaryColor }}
      >
        <div
          className="h-full w-full rounded-[5px] border"
          style={{ borderColor: secondaryColor ?? primaryColor }}
        />
      </div>
    );
  }

  if (variant === "executive") {
    const trimColor = accentColor ?? primaryColor;
    return (
      <div
        aria-hidden="true"
        data-template-frame="executive"
        className="pointer-events-none absolute inset-[5mm] z-[1] overflow-hidden rounded-xl border"
        style={{ borderColor: primaryColor }}
      >
        <span
          className="absolute inset-x-8 top-0 h-[3px] rounded-b-full"
          style={{ backgroundColor: trimColor }}
        />
        <span
          className="absolute inset-x-8 bottom-0 h-[3px] rounded-t-full"
          style={{ backgroundColor: trimColor }}
        />
      </div>
    );
  }

  if (variant === "modern") {
    return (
      <div
        aria-hidden="true"
        data-template-frame="modern"
        className="pointer-events-none absolute inset-x-[10mm] top-[5.5mm] bottom-[5.5mm] z-[1] flex flex-col justify-between"
      >
        <span
          className="block h-[3px] w-full rounded-full"
          style={{ backgroundColor: primaryColor }}
        />
        <span
          className="block h-[1.5px] w-full rounded-full"
          style={{ backgroundColor: secondaryColor ?? primaryColor }}
        />
      </div>
    );
  }

  const ruleColor = secondaryColor ?? primaryColor;
  return (
    <div
      aria-hidden="true"
      data-template-frame="scholar"
      className="pointer-events-none absolute inset-[5mm] z-[1]"
    >
      <span
        className="absolute top-0 left-0 h-3.5 w-3.5 border-t-[1.5px] border-l-[1.5px]"
        style={{ borderColor: primaryColor }}
      />
      <span
        className="absolute top-0 right-0 h-3.5 w-3.5 border-t-[1.5px] border-r-[1.5px]"
        style={{ borderColor: primaryColor }}
      />
      <span
        className="absolute bottom-0 left-0 h-3.5 w-3.5 border-b-[1.5px] border-l-[1.5px]"
        style={{ borderColor: primaryColor }}
      />
      <span
        className="absolute right-0 bottom-0 h-3.5 w-3.5 border-r-[1.5px] border-b-[1.5px]"
        style={{ borderColor: primaryColor }}
      />
      <span
        className="absolute inset-x-5 top-0 border-t"
        style={{ borderColor: ruleColor }}
      />
      <span
        className="absolute inset-x-5 bottom-0 border-b"
        style={{ borderColor: ruleColor }}
      />
    </div>
  );
});
