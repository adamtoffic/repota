import { useState } from "react";
import { Mail, MessageCircle, ShieldCheck } from "lucide-react";
import { AboutModal } from "./AboutModal";
import { RepotaLogo } from "./ui/RepotaLogo";

function GhanaFlagBadge() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 18 12"
      aria-hidden="true"
      className="h-3 w-[18px] shrink-0 rounded-[2px] ring-1 ring-black/10 dark:ring-white/15"
    >
      <rect width="18" height="4" y="0" fill="#CE1126" />
      <rect width="18" height="4" y="4" fill="#FCD116" />
      <rect width="18" height="4" y="8" fill="#006B3F" />
      <path
        fill="#000000"
        d="M9 4.35L9.45 5.65H10.82L9.71 6.45L10.14 7.75L9 6.95L7.86 7.75L8.29 6.45L7.18 5.65H8.55Z"
      />
    </svg>
  );
}

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

const FOOTER_LINK_CLASS =
  "inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-text";

export function Footer() {
  const [showAbout, setShowAbout] = useState(false);

  return (
    <>
      <footer className="border-border/80 bg-surface/80 text-muted mt-auto border-t py-3.5 text-xs sm:py-4 print:hidden">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2.5 px-4 sm:px-6 md:flex-row md:gap-4 lg:px-8">
          <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-flex h-4 w-4 shrink-0 overflow-hidden rounded-[4px]"
              >
                <RepotaLogo />
              </span>
              <span className="text-main font-semibold">Repota</span>
            </span>
            <span className="border-border bg-subtle rounded-full border px-2 py-0.5 text-[11px] font-medium">
              v{__APP_VERSION__}
            </span>
            <span aria-hidden="true" className="text-border-strong">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <GhanaFlagBadge />
              <span>Made in Ghana</span>
            </span>
            <span aria-hidden="true" className="text-border-strong hidden sm:inline">
              ·
            </span>
            <span className="hidden sm:inline">© {new Date().getFullYear()}</span>
          </div>

          <nav aria-label="Footer links" className="flex flex-wrap items-center justify-center gap-2 sm:gap-4">
            <button
              type="button"
              onClick={() => setShowAbout(true)}
              className={`${FOOTER_LINK_CLASS} hover:text-primary-text`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>About & Privacy</span>
            </button>

            <a
              href="https://wa.me/233248140806?text=Hi!%20I%20need%20help%20with%20Repota"
              target="_blank"
              rel="noopener noreferrer"
              className={`${FOOTER_LINK_CLASS} hover:text-success`}
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>

            <a
              href="mailto:repota.team@proton.me"
              className={`${FOOTER_LINK_CLASS} hover:text-primary-text`}
            >
              <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Email</span>
            </a>

            <a
              href="https://github.com/adamtoffic/repota"
              target="_blank"
              rel="noopener noreferrer"
              className={`${FOOTER_LINK_CLASS} hover:text-main`}
            >
              <GitHubIcon className="h-3.5 w-3.5 shrink-0" />
              <span>GitHub</span>
            </a>
          </nav>
        </div>
      </footer>

      <AboutModal isOpen={showAbout} onClose={() => setShowAbout(false)} />
    </>
  );
}
