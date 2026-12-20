# Repota 🇬🇭

**Ghana's Offline-First Report Card Generator for Teachers**

Repota is an open-source Progressive Web App built for Ghanaian educators. It helps teachers manage class scores, generate GES-aligned report cards, and work reliably even without internet access.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-blue)](https://react.dev/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

---

## ✨ Core Features

- **GES-aligned grading & SBA markbook** for KG, Primary, JHS, and SHS (multi-task SBA weights, Quick Gradebook, Subject Score Pack `.zip` export & **Collect & Merge** multi-subject CSV merger, and automatic level-change subject reconciliation)
- **Elite 16-region Ghana remarks, conduct & interest engine**: Deep curated banks (`50+`/tier teacher & Headteacher remarks, `70+` conduct traits per level for Standard & Islamic schools, `200+` unique interests spanning all 16 Ghana regions), 7-stage compositional synthesis (`KG` through `SHS 3`), SBA-vs-Exam divergence & compact subject insights, two-tier photo-free cross-class/prior-term anti-repeat, smart batch auto-fill with Undo, quick bank pickers, collision-free Headteacher remarks on print, and optional per-student overrides
- **7 A4 print-ready report templates + A4 Landscape Master Broadsheet** with tailored printer-safe A4 page frames adapting to custom primary/accent colors, live scaled previews, optional Class / Level / Both ranking scopes, single-class & combined-stream print/PDF export, Color & monochrome `B&W` print modes, Islamic Bismillah headers, and iOS PWA PDF Share Sheet support
- **Combine parallel streams (`/combine`) & native Level Groups**: Group streams (`LevelGroupModal`) once for one-click Combined CSV, Combined Landscape Broadsheet, and Level Scope Analytics (with **Stream Comparison**), or combine external `.repota` backups in-memory with GES subject alignment and CSSPS aggregate tie-breaking
- **Multi-class workspace (`ClassSwitcher`)**: Manage parallel streams and multiple classes in one browser with Blank/Duplicate stream creation, opt-in school branding sync across classes, pinned `/print?classId=` tabs, and smart single-class `.repota` re-import detection
- **Term History & End-of-Term Rollover Wizard**: Lightweight, photo-free `TermSnapshot` archives (`TermHistoryPanel`) and a 3-step `Archive → Advance → Reset` rollover flow (`TermRolloverModal`, supporting Next Term single/multi-class & Promote Class with repeater filtering, `PRIVATE` arrears carry-forward, and one-click Undo) while preserving student IDs and photos
- **Offline-first IndexedDB storage** with dark/light/system themes and mobile-first navigation shell
- **Class analytics dashboard** across Overview, Subjects, Demographics, AI Insights, and **Cross-Term Compare** (**Head-to-Head (2 Terms)** & **Multi-Term Trends (3+ Terms / Mocks)** trajectory charts with clickable Student Trajectory drill-down and CSV export)
- **Encrypted single-class & full-workspace `.repota` backup & restore**: AES-256-GCM `.repota` v1/v2 files (including Term History snapshots) with streaming Low-RAM photo guard (`>= 15 MB` threshold) and atomic multi-class rollback recovery
- **PIN and biometric lock options** with auto-lock and recovery code / security question reset

---

## 🔒 Privacy First

Repota is designed so teacher and student data remains on-device in local IndexedDB storage by default.

- Zero-PII architecture — student names, scores, and photos never leave the device
- No mandatory account setup
- Works without internet after initial Service Worker installation

---

## 🚀 Quick Start

### For users

1. Visit [repota.app](https://repota.app)
2. Configure school, grading weights, and template settings
3. Add students manually or import via CSV / spreadsheet paste
4. Enter SBA and exam scores in Quick Gradebook, SBA Markbook, or Student Modal
5. Print A4 report cards or export multi-page PDFs

### For developers

```bash
git clone https://github.com/adamtoffic/repota.git
cd repota
npm install
npm run dev
```

---

## 🏗️ Tech Stack

- React 19 + TypeScript 5.9 + Vite 7
- Tailwind CSS v4 + Lucide Icons
- TanStack Router + TanStack Virtual
- IndexedDB (`idb`) + AES-GCM `.repota` Web Crypto encryption
- `jsPDF` + `html2canvas-pro` + Recharts
- Vitest + Testing Library + Playwright

---

## 📚 Documentation

- [CHANGELOG.md](CHANGELOG.md)
- [SECURITY.md](SECURITY.md)
- [docs/architecture.md](docs/architecture.md)
- [docs/analytics-events.md](docs/analytics-events.md)

---

## 🤝 Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, standards, and pull request guidelines.

---

## 📞 Support

- Email: repota.team@proton.me
- Issues: [GitHub Issues](https://github.com/adamtoffic/repota/issues)

---

## 📄 License

MIT License © 2026 Repota
