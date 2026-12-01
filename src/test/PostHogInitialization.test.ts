import { beforeEach, describe, expect, it, vi } from "vitest";

const posthog = vi.hoisted(() => ({ init: vi.fn() }));

vi.mock("posthog-js", () => ({ default: posthog }));
vi.mock("@vercel/analytics/react", () => ({ Analytics: () => null }));
vi.mock("../App.tsx", () => ({ default: () => null }));
vi.mock("react-dom/client", () => ({
  createRoot: () => ({ render: vi.fn() }),
}));

describe("PostHog configuration", () => {
  beforeEach(() => posthog.init.mockClear());

  it("initializes autocapture and masks sensitive session-recording data", async () => {
    await import("../main");

    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalledOnce());
    const [, config] = posthog.init.mock.calls[0];
    expect(config).toMatchObject({
      autocapture: true,
      capture_pageview: "history_change",
      capture_pageleave: "if_capture_pageview",
      disable_session_recording: true,
      external_scripts_inject_target: "head",
      disable_surveys: true,
      disable_product_tours: true,
      disable_conversations: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: "*",
        blockSelector: "img",
      },
    });

    expect(config.before_send({ event: "test", properties: {}, uuid: "1" })).toBeNull();

    const { maskTextFn } = config.session_recording;
    const outside = document.createElement("span");
    expect(maskTextFn("Sensitive text", outside)).toBe("*".repeat(14));
  });
});
