import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Footer } from "../components/Footer";

const BANNED_EMOJIS = ["🐙", "💬", "📧", "🇬🇭", "❤️"];

describe("Footer and AboutModal", () => {
  it("renders an ultra-slim print-hidden footer with vector icons, Ghana flag SVG, and repo link", () => {
    render(<Footer />);

    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveClass("print:hidden");
    expect(footer).toHaveTextContent(`v${__APP_VERSION__}`);
    expect(footer).toHaveTextContent("Made in Ghana");

    const githubLink = within(footer).getByRole("link", { name: "GitHub" });
    expect(githubLink).toHaveAttribute("href", "https://github.com/adamtoffic/repota");
    expect(githubLink.querySelector("svg")).not.toBeNull();

    const whatsappLink = within(footer).getByRole("link", { name: "WhatsApp" });
    expect(whatsappLink).toHaveAttribute(
      "href",
      "https://wa.me/233248140806?text=Hi!%20I%20need%20help%20with%20Repota",
    );

    const emailLink = within(footer).getByRole("link", { name: "Email" });
    expect(emailLink).toHaveAttribute("href", "mailto:repota.team@proton.me");

    for (const emoji of BANNED_EMOJIS) {
      expect(footer.textContent).not.toContain(emoji);
    }
  });

  it("opens AboutModal from About & Privacy without raw contact emojis", () => {
    render(<Footer />);

    fireEvent.click(screen.getByRole("button", { name: "About & Privacy" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "About Repota" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "View on GitHub →" })).toHaveAttribute(
      "href",
      "https://github.com/adamtoffic/repota",
    );

    for (const emoji of BANNED_EMOJIS) {
      expect(dialog.textContent).not.toContain(emoji);
    }
  });
});
