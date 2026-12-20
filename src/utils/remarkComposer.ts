import type { ExamType, ProcessedStudent, SchoolLevel } from "../types";
import type { RemarkTier } from "../constants/remarks";
import { parseClassLevelHint } from "./classLevelNormalizer";

export type RemarkStage =
  | "KG"
  | "LOWER_PRIMARY"
  | "UPPER_PRIMARY"
  | "JHS_LOWER"
  | "JHS_FINAL"
  | "SHS_LOWER"
  | "SHS_FINAL";

export type HeadmasterComposeCategory =
  | "GENERAL_EXCELLENT"
  | "GENERAL_VERY_GOOD"
  | "GENERAL_GOOD"
  | "GENERAL_AVERAGE"
  | "GENERAL_NEEDS_SUPPORT"
  | "KG_EXCELLENT"
  | "KG_GOOD"
  | "KG_NEEDS_SUPPORT"
  | "PROMO_EXCELLENT"
  | "PROMO_GOOD"
  | "PROMO_SATISFACTORY"
  | "PROMO_ENCOURAGING"
  | "MOCK_EXCELLENT"
  | "MOCK_GOOD"
  | "MOCK_AVERAGE"
  | "MOCK_NEEDS_SUPPORT";

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Maps a school level and Ghanaian class name (e.g., `Basic 2A`, `BS 5`, `JHS 3`, `Basic 9`, `SHS 3`)
 * into one of 7 developmental stages so Basic 1 never reads like Basic 6 and JHS 1 never reads like JHS 3.
 */
export function resolveRemarkStage(level: SchoolLevel, className?: string): RemarkStage {
  if (level === "KG") return "KG";
  const trimmed = className?.trim();
  const hint = trimmed ? parseClassLevelHint(trimmed, level) : null;

  if (level === "PRIMARY") {
    if (hint && hint.level === "PRIMARY" && hint.year >= 1 && hint.year <= 3) {
      return "LOWER_PRIMARY";
    }
    return "UPPER_PRIMARY";
  }

  if (level === "JHS") {
    if (hint && hint.level === "JHS" && hint.year === 3) {
      return "JHS_FINAL";
    }
    return "JHS_LOWER";
  }

  if (hint && hint.level === "SHS" && hint.year === 3) {
    return "SHS_FINAL";
  }
  return "SHS_LOWER";
}

const SBA_STRONG_SIGNALS = [
  "Strong in classwork; calmer exam pacing will lift test marks.",
  "Excels in SBA tasks; extra exam practice will boost finals.",
  "Consistent classwork; timed exam drills will close the gap.",
] as const;

const EXAM_STRONG_SIGNALS = [
  "Performs well in exams; steadier classwork will raise marks.",
  "Strong under exam pressure; keep class tasks consistent.",
  "Solid exam results; regular SBA work will lift overall average.",
] as const;

export interface SbaExamDivergenceAnalysis {
  signal: string;
  gapPct: number;
}

/**
 * Analyzes normalized divergence (`>= 15%`) between SBA classwork and weighted exam scores
 * across at least 2 scored subjects, returning both the coaching clause and absolute gap percentage.
 */
export function analyzeSbaExamDivergence(
  student: ProcessedStudent,
  classScoreMax?: number,
  examScoreMax?: number,
  examType?: ExamType,
): SbaExamDivergenceAnalysis | null {
  if (examType === "MOCK") return null;
  if (!classScoreMax || !examScoreMax || classScoreMax <= 0 || examScoreMax <= 0) return null;

  const valid = (student.subjects || []).filter(
    (s) => (s.classScore ?? 0) > 0 || (s.examScore ?? 0) > 0,
  );
  if (valid.length < 2) return null;

  let classPctSum = 0;
  let examPctSum = 0;
  for (const sub of valid) {
    classPctSum += (Math.max(0, sub.classScore ?? 0) / classScoreMax) * 100;
    examPctSum += (Math.max(0, sub.examScore ?? 0) / examScoreMax) * 100;
  }
  const avgClassPct = classPctSum / valid.length;
  const avgExamPct = examPctSum / valid.length;
  const diff = avgClassPct - avgExamPct;

  const seedIdx = hashSeed(`${student.id}|sba|${valid.length}`);
  if (diff >= 15) {
    return {
      signal: SBA_STRONG_SIGNALS[seedIdx % SBA_STRONG_SIGNALS.length],
      gapPct: Math.abs(diff),
    };
  }
  if (diff <= -15) {
    return {
      signal: EXAM_STRONG_SIGNALS[seedIdx % EXAM_STRONG_SIGNALS.length],
      gapPct: Math.abs(diff),
    };
  }
  return null;
}

/**
 * Detects meaningful divergence (`>= 15%`) between normalized SBA classwork and weighted exam scores
 * across at least 2 scored subjects, returning a concise single-A4-safe coaching clause.
 */
export function extractSbaExamSignal(
  student: ProcessedStudent,
  classScoreMax?: number,
  examScoreMax?: number,
  examType?: ExamType,
): string | null {
  return analyzeSbaExamDivergence(student, classScoreMax, examScoreMax, examType)?.signal ?? null;
}

const TEACHER_OPENINGS: Record<RemarkTier, readonly string[]> = {
  OUTSTANDING: [
    "Remarkable work this term.",
    "Truly exemplary term output.",
    "Consistently outstanding showing.",
    "Impressive mastery shown throughout.",
    "Splendid performance all term.",
    "Top-tier achievement sustained nicely.",
    "Stellar focus and results.",
    "Admirable precision in assessments.",
    "Brilliant term's effort overall.",
    "Exceptional progress across lessons.",
    "Proud, distinguished classroom record.",
    "Superb command of taught work.",
  ],
  VERY_GOOD: [
    "Very strong effort this term.",
    "Commendable progress shown steadily.",
    "Impressive consistency in classwork.",
    "Very pleasing academic showing.",
    "Solid grasp of key lessons.",
    "Encouraging growth across assessments.",
    "Dedicated approach yielded fine marks.",
    "Strong focus throughout the term.",
    "Admirable diligence shown daily.",
    "Reliable, high-standard work overall.",
    "Very good results overall.",
    "Steady, upward classroom momentum.",
  ],
  GOOD: [
    "Good steady progress overall.",
    "Encouraging effort shown daily.",
    "Solid baseline built this term.",
    "Dependable participation in lessons.",
    "Pleasing growth across class tasks.",
    "Fairly strong grasp of core topics.",
    "Respectable showing this term.",
    "Positive learning attitude evident.",
    "Steady improvement noted nicely.",
    "Good foundation laid for growth.",
    "Capable work across most subjects.",
    "Honest effort shown throughout.",
  ],
  AVERAGE: [
    "Satisfactory progress with clear upside.",
    "Moderate effort shown this term.",
    "Fair command of taught basics.",
    "Steady start with room to rise.",
    "Baseline expectations met comfortably.",
    "Progressing evenly across most areas.",
    "Fair results; deeper focus helps.",
    "Shows promise awaiting steadier rhythm.",
    "Consistent potential evident in class.",
    "Average standing this term overall.",
    "Adequate grasp of core ideas.",
    "Respectable start; aim much higher.",
  ],
  NEEDS_SUPPORT: [
    "Needs patient, focused support now.",
    "Foundational skills need steady care.",
    "Close guidance will boost confidence.",
    "Requires extra practice across basics.",
    "Building core habits takes priority.",
    "Early intervention will lift progress.",
    "Encouraged to seek help promptly.",
    "Steady routines will unlock gains.",
    "Targeted coaching is warmly advised.",
    "Progress trails current class level.",
    "More daily support is essential.",
    "Consistent review will restore trust.",
  ],
};

const STAGE_TEACHER_CLOSINGS: Record<RemarkStage, Record<RemarkTier, readonly string[]>> = {
  KG: {
    OUTSTANDING: [
      "Keep enjoying stories, songs, and playful counting.",
      "Continue showing such kindness during group play.",
      "Keep shining in rhymes, tracing, and discovery.",
      "A joyful example in circle time every day.",
      "Continue exploring books and colors with wonder.",
      "Keep nurturing lovely manners and independence.",
      "Always brightens classroom songs and storytelling.",
      "Keep taking pride in tidy, careful play tasks.",
      "Wonderful curiosity guides every morning activity.",
      "Continue modeling gentle sharing for classmates.",
      "Shows radiant energy in movement and art play.",
      "Keep enjoying hands-on counting and shape games.",
    ],
    VERY_GOOD: [
      "Keep reading picture books together each evening.",
      "Short counting games will build even more joy.",
      "Continue practicing neat coloring and tracing.",
      "Lovely sharing habits shine during play turns.",
      "Keep answering circle-time questions boldly.",
      "Steady phonics play keeps progress rising fast.",
      "Keep tidying learning mats with proud smiles.",
      "Enjoys stories and songs with cheerful focus.",
      "Continue building strong pencil grip playfully.",
      "Warm praise keeps daily confidence blooming.",
      "Keep joining outdoor play with lively energy.",
      "Shows growing ease with daily class routines.",
    ],
    GOOD: [
      "Daily picture chats at home will grow words.",
      "Playful tracing lines strengthen hand control.",
      "Keep joining rhymes aloud with happy smiles.",
      "Gentle reminders help sustain storytime focus.",
      "Short counting songs boost number confidence.",
      "Keep practicing turn-taking during fun games.",
      "Warm encouragement brings steady growth weekly.",
      "Continue naming colors and shapes in play.",
      "Enjoys crafts and benefits from calm pacing.",
      "Regular sleep keeps mornings bright and calm.",
      "Keep exploring picture shelves with curiosity.",
      "Steady practice builds strong school comfort.",
    ],
    AVERAGE: [
      "Short playful phonics games at home will help.",
      "Patient tracing practice builds pencil ease.",
      "Gentle seating cues keep circle focus steady.",
      "Celebrate small wins to draw out shyness.",
      "Daily storytime helps stretch listening span.",
      "Simple counting at home reinforces class work.",
      "Calm morning routines ease classroom transitions.",
      "Guided pair play strengthens sharing confidence.",
      "Visual cues help remember simple daily steps.",
      "Encourage naming objects aloud during play.",
      "Frequent praise helps sustain brief seatwork.",
      "Steady routines will nurture brighter focus.",
    ],
    NEEDS_SUPPORT: [
      "Warm one-on-one routines will build comfort.",
      "Daily playful counting and rhymes are advised.",
      "Gentle finger-play helps early crayon grip.",
      "Patient praise encourages joining group songs.",
      "Short, calm tasks build trust step by step.",
      "Close home-school notes keep care well aligned.",
      "Regular attendance helps strengthen class bonds.",
      "One-step cues work best during busy moments.",
      "Playful sorting games aid color recognition.",
      "Calm encouragement eases morning reluctance.",
      "Consistent bedtimes support joyful mornings.",
      "Warm patience will guide steady early steps.",
    ],
  },
  LOWER_PRIMARY: {
    OUTSTANDING: [
      "Keep reading storybooks aloud every single day.",
      "Continue shining in neat handwriting and sums.",
      "Keep modeling kindness and eager listening daily.",
      "Wonderful phonics fluency supports rapid growth.",
      "Keep enjoying mental math and puzzle challenges.",
      "Strong neatness sets a lovely class standard.",
      "Continue asking bright, curious class questions.",
      "Keep taking proud care of every exercise book.",
      "Cheerful teamwork lifts every group reading task.",
      "Maintain joyful rigor across reading and sums.",
      "Keep building expressive early sentence writing.",
      "A shining lower-primary learner to be proud of.",
    ],
    VERY_GOOD: [
      "Daily aloud reading will polish fluency further.",
      "Keep spacing letters neatly on ruled lines.",
      "Steady number drills build swift mental ease.",
      "Continue checking spelling before closing books.",
      "Keep participating warmly in oral class work.",
      "Neat exercise books show commendable care.",
      "Pair reading helps keep enthusiasm soaring.",
      "Keep practicing simple word problems steadily.",
      "Warm manners brighten every classroom lesson.",
      "Continue acting cheerfully on marking feedback.",
      "Strong early habits point to bright years ahead.",
      "Keep enjoying stories and creative sketching.",
    ],
    GOOD: [
      "Ten minutes of aloud reading daily helps fast.",
      "Practice neat letter formation on ruled lines.",
      "Counters and drills strengthen basic sums nicely.",
      "Double-check simple spelling during writing.",
      "Gentle reminders keep seatwork focus sharp.",
      "Keep answering questions boldly during phonics.",
      "Short evening review keeps taught words fresh.",
      "Continue packing pencils and books each night.",
      "Celebrate neat work to build lasting pride.",
      "Calm pacing prevents small writing omissions.",
      "Keep cooperating warmly with reading partners.",
      "Steady home support will lift marks rapidly.",
    ],
    AVERAGE: [
      "Daily aloud reading will boost word recall.",
      "Slow down writing to keep lines clean and neat.",
      "Practice basic addition and subtraction daily.",
      "Limit desk chatter during quiet copying tasks.",
      "Review spelling words in short evening sets.",
      "Check date, title, and spacing on every page.",
      "Try sounding out tricky words before asking.",
      "Pack exercise books carefully before bedtime.",
      "Gentle encouragement helps bolder oral answers.",
      "Visual flashcards help reinforce tricky sounds.",
      "Complete homework calmly in a quiet corner.",
      "Consistent routines will bring clear gains.",
    ],
    NEEDS_SUPPORT: [
      "Daily guided phonics practice is warmly advised.",
      "Short aloud reading sessions build swift trust.",
      "Patient copying helps improve letter control.",
      "Practice simple counting and sums using objects.",
      "Closer seating helps copy board lines accurately.",
      "Sign a simple daily homework check at home.",
      "Praise small progress to sustain brave effort.",
      "Regular attendance helps sounds stick reliably.",
      "Keep study blocks brief, calm, and encouraging.",
      "Seek teacher tips on home reading materials.",
      "Build oral sentence practice before writing.",
      "Warm teamwork between home and school helps.",
    ],
  },
  UPPER_PRIMARY: {
    OUTSTANDING: [
      "Keep reading chapter books to enrich essays.",
      "Strong math habits pave a smooth path to JHS.",
      "Continue leading group projects with calm tact.",
      "Keep maintaining spotless, well-dated notebooks.",
      "Analytical curiosity stands out in every class.",
      "Continue refining vocabulary in compositions.",
      "Calm test review keeps accuracy remarkably high.",
      "Keep inspiring classmates through quiet rigor.",
      "Balanced mastery prepares strongly for upper work.",
      "Keep checking multi-step problems thoroughly.",
      "Consistent excellence reflects honest effort.",
      "Ready to thrive confidently in upcoming JHS.",
    ],
    VERY_GOOD: [
      "Wider reading will lift essays to top honors.",
      "Keep sharpening multi-step word problem skills.",
      "Continue reviewing notes cleanly every weekend.",
      "Neat, orderly work supports confident revision.",
      "Keep engaging thoughtfully in science tasks.",
      "Strong focus points clearly to JHS readiness.",
      "Polish punctuation to sharpen written clarity.",
      "Keep double-checking fractions and decimals.",
      "Steady effort yields very reliable assessments.",
      "Continue acting briskly on teacher corrections.",
      "Warm teamwork strengthens group investigations.",
      "Keep aiming boldly for top-tier distinction.",
    ],
    GOOD: [
      "Weekly note review will deepen topic recall.",
      "Practice word problems to sharpen math logic.",
      "Daily reading enriches essay ideas and flow.",
      "Curb minor chatter during quiet writing hours.",
      "Keep organizing exercise books neatly each week.",
      "Attempt harder exercises to stretch confidence.",
      "Re-read test prompts slowly to avoid slips.",
      "Review fractions and percentages consistently.",
      "Ask questions early when new ideas feel tough.",
      "Keep submitting homework cleanly and on time.",
      "Balanced revision lifts scores toward distinction.",
      "Steady effort supports smooth JHS transition.",
    ],
    AVERAGE: [
      "Set a fixed evening study hour for consistency.",
      "Revise corrected exercises to avoid repeats.",
      "Read chapters daily to sharpen comprehension.",
      "Slow down on timed papers to check all steps.",
      "Drill multiplication and division for speed.",
      "Balance effort evenly across core subjects.",
      "Keep notes updated neatly for easier review.",
      "Reduce peer distractions during key lessons.",
      "Plan short essays before writing final lines.",
      "Ask promptly whenever concepts seem unclear.",
      "Pack all needed texts carefully every night.",
      "Steady discipline will unlock stronger marks.",
    ],
    NEEDS_SUPPORT: [
      "Guided daily review of core basics is vital.",
      "Practice reading aloud daily to build fluency.",
      "Close homework checks at home will help fast.",
      "Drill basic math steps calmly every evening.",
      "Keep class notes updated after any missed day.",
      "Attend extra coaching to close key gaps early.",
      "Limit distractions during dedicated study time.",
      "Break writing tasks into simple short outlines.",
      "Sit attentively forward during explanations.",
      "Regular attendance helps rebuild steady grasp.",
      "Seek early guidance on weak core subjects.",
      "Patient effort now strengthens JHS readiness.",
    ],
  },
  JHS_LOWER: {
    OUTSTANDING: [
      "Keep building deep analytical habits across units.",
      "Maintain spotless notes for smooth future review.",
      "Continue enriching essays with wide reading.",
      "Strong math logic sets a bright JHS benchmark.",
      "Keep mentoring classmates with quiet humility.",
      "Calm exam pacing secures consistently top marks.",
      "Continue researching beyond standard textbooks.",
      "Balanced rigor keeps core and electives strong.",
      "Keep acting swiftly on subtle marking feedback.",
      "Exemplary discipline supports lasting success.",
      "Keep tackling challenging prompts with poise.",
      "A standout scholar well ahead of expectations.",
    ],
    VERY_GOOD: [
      "Weekly revision keeps strong grades climbing.",
      "Polish essay structure for even higher credit.",
      "Keep practicing timed calculations calmly.",
      "Strong note organization aids effortless recall.",
      "Continue participating actively in discussions.",
      "Balance core rigor smoothly with electives.",
      "Double-check labels and units in science work.",
      "Keep seeking deeper reasoning over rote facts.",
      "Steady work ethic keeps distinction close.",
      "Use marked scripts purposefully for fine polish.",
      "Keep managing project deadlines reliably well.",
      "Very promising foundation for upper JHS.",
    ],
    GOOD: [
      "Regular weekend review will lift marks higher.",
      "Add deeper explanation points in theory essays.",
      "Drill structured questions on weaker units.",
      "Stay focused during longer afternoon classes.",
      "Keep reviewing core formulas for faster recall.",
      "Ask teachers promptly whenever doubts appear.",
      "Proofread exam scripts carefully before closing.",
      "Balance time evenly across all JHS subjects.",
      "Continue widening vocabulary through reading.",
      "Keep submitting neat, complete assignments.",
      "Steady pacing will strengthen timed assessments.",
      "Clear upside exists with firmer daily rhythm.",
    ],
    AVERAGE: [
      "Follow a strict weekly study timetable closely.",
      "Limit casual peer chatter during lesson hours.",
      "Revise notes actively instead of cramming late.",
      "Read exam prompts twice to cut careless slips.",
      "Prioritize weaker core topics each evening.",
      "Attempt tough items rather than leaving blanks.",
      "Keep exercise books clean, complete, and dated.",
      "Form focused study habits with serious peers.",
      "Seek early clarification on confusing topics.",
      "Practice timed answers to sharpen exam speed.",
      "Honest daily revision will lift grades fast.",
      "Stronger urgency unlocks much better standing.",
    ],
    NEEDS_SUPPORT: [
      "Daily supervised study is strongly recommended.",
      "Prioritize core English and Math catch-up now.",
      "Complete missing notes so revision is possible.",
      "Attend remedial support sessions consistently.",
      "Cut classroom distractions to follow lessons.",
      "Ask for guided help on tough core basics.",
      "Monitor homework closely at home each evening.",
      "Practice step-by-step solving on basic items.",
      "Regular attendance is essential going forward.",
      "Read daily to strengthen written comprehension.",
      "Build manageable weekly targets to catch up.",
      "Home-school teamwork will turn results around.",
    ],
  },
  JHS_FINAL: {
    OUTSTANDING: [
      "Keep sharpening timed BECE past-paper accuracy.",
      "Calm precision positions you for BECE honors.",
      "Sustain daily rigor through final BECE prep.",
      "Strong syllabus command shines before BECE.",
      "Keep checking objective items carefully always.",
      "Maintain exemplary poise ahead of final BECE.",
      "Top BECE placement lies firmly within reach.",
      "Keep refining weak sub-topics systematically.",
      "Balanced core mastery supports BECE distinction.",
      "Continue leading peer BECE revision groups.",
      "Steady final-stretch care will pay magnificently.",
      "Ready to make the school proud at BECE.",
    ],
    VERY_GOOD: [
      "Consistent BECE past-paper drills seal top marks.",
      "Polish minor gaps to secure BECE distinction.",
      "Keep budgeting exam time calmly across sections.",
      "Strong outlook ahead of the national BECE.",
      "Review marking schemes closely before BECE.",
      "Keep balancing core and elective BECE drills.",
      "Sustained focus points to fine BECE placement.",
      "Tighten essay clarity to maximize BECE credit.",
      "Verify arithmetic carefully on BECE papers.",
      "Dedicated final-term rhythm yields great odds.",
      "Keep tackling tough BECE prompts steadily.",
      "Well on track for a rewarding BECE aggregate.",
    ],
    GOOD: [
      "Intensify BECE past-paper practice weekly.",
      "Target lower core units to drop BECE aggregate.",
      "Review corrected mock scripts before BECE.",
      "Tighten pacing on full timed BECE papers.",
      "Seek coaching early on tricky BECE topics.",
      "Consistent revision lifts BECE readiness fast.",
      "Sharpen structured diagrams and essay depth.",
      "Cut minor slips by reading BECE prompts twice.",
      "Balance daily study cleanly across core papers.",
      "Steady focus now yields strong BECE rewards.",
      "Keep drilling objective speed before finals.",
      "Clear path to a solid BECE aggregate ahead.",
    ],
    AVERAGE: [
      "Step up daily BECE past-question drills now.",
      "Follow a strict BECE countdown study plan.",
      "Prioritize core passes in daily BECE review.",
      "Limit distractions sharply ahead of final BECE.",
      "Practice full timed scripts every weekend.",
      "Seek teacher help quickly on weak BECE units.",
      "Revise marked errors to stop repeating slips.",
      "Bring stronger urgency to every BECE lesson.",
      "Finish every paper section within timed limits.",
      "Focus seriously on core Math and English now.",
      "Consistent effort lifts BECE prospects quickly.",
      "Closer home monitoring of BECE prep helps.",
    ],
    NEEDS_SUPPORT: [
      "Urgent daily BECE remedial coaching is needed.",
      "Focus intensively on core BECE pass skills.",
      "Supervised evening BECE drills start right now.",
      "Attend every extra BECE support session faithfully.",
      "Review basic BECE questions calmly every day.",
      "Close parent-school tracking is vital for BECE.",
      "Cut all study distractions ahead of final BECE.",
      "Practice attempting every BECE item clearly.",
      "Rebuild core reading and math steps urgently.",
      "Regular attendance is critical before the BECE.",
      "Targeted coaching helps salvage BECE readiness.",
      "Decisive daily effort must begin immediately.",
    ],
  },
  SHS_LOWER: {
    OUTSTANDING: [
      "Keep deepening independent research and essays.",
      "Strong elective mastery builds tertiary readiness.",
      "Maintain impeccable exam pacing and rigor.",
      "Continue elevating seminar talks with insight.",
      "Keep connecting theory cleanly to real cases.",
      "Spotless notes support effortless review ahead.",
      "Balanced leadership and study stand out clearly.",
      "Keep refining analytical depth across courses.",
      "Calm precision drives consistently fine grades.",
      "Continue checking units and assumptions closely.",
      "Exemplary character matches high scholarship.",
      "Sets a distinguished benchmark for the cohort.",
    ],
    VERY_GOOD: [
      "Deeper critical analysis lifts essays to top marks.",
      "Keep revising electives weekly alongside core.",
      "Strong lab discipline boosts applied accuracy.",
      "Continue practicing timed Section B outlines.",
      "Balanced weekly review sustains fine momentum.",
      "Keep consulting teachers on advanced concepts.",
      "Check derivations cleanly to keep method marks.",
      "Solid work ethic supports top-tier growth.",
      "Refine conciseness to sharpen written essays.",
      "Keep linking textbook rules to practical work.",
      "Sustained rigor points to strong distinction.",
      "Very promising senior academic trajectory.",
    ],
    GOOD: [
      "Deepen elective revision beyond lesson notes.",
      "Regular past-paper practice sharpens pacing.",
      "Add stronger evidence to structured essays.",
      "Stay active during practical lab sessions.",
      "Consult teachers early on complex derivations.",
      "Create concise summaries for faster recall.",
      "Read objective stems closely to save marks.",
      "Balance extracurriculars calmly with study.",
      "Review marked scripts to fix repeat errors.",
      "Keep notebooks organized across every course.",
      "Consistent weekly hours lift overall rank.",
      "Solid upside with sharper revision rhythm.",
    ],
    AVERAGE: [
      "Build a strict weekly timetable for all courses.",
      "Study deeply beyond memorized summary notes.",
      "Give extra blocks to weaker elective units.",
      "Practice timed essays to improve completeness.",
      "Curb social distractions during study hours.",
      "Join serious study peers for steady focus.",
      "Show full working steps on problem sets.",
      "Review feedback closely on marked scripts.",
      "Avoid last-minute cramming before major tests.",
      "Take continuous assessments much more seriously.",
      "Seek clarification promptly on hard chapters.",
      "Disciplined daily effort brings clear gains.",
    ],
    NEEDS_SUPPORT: [
      "Urgent remedial focus across core courses now.",
      "Complete missing notes and lab logs promptly.",
      "Adopt strict daily study blocks immediately.",
      "Seek structured teacher coaching on weak units.",
      "Practice full timed papers to build stamina.",
      "Avoid distractions outside classroom hours.",
      "Close parent-school tracking is strongly urged.",
      "Revisit core basics before advanced modules.",
      "Attend every remedial tutorial consistently.",
      "Attempt every required prompt before time ends.",
      "Consistent attendance is vital to catch up.",
      "Decisive commitment now can turn grades around.",
    ],
  },
  SHS_FINAL: {
    OUTSTANDING: [
      "Sustain sharp rigor into final WASSCE papers.",
      "Commanding mastery points to WASSCE distinction.",
      "Keep executing timed WASSCE scripts cleanly.",
      "Strong tertiary readiness shines across courses.",
      "Maintain calm precision through WASSCE prep.",
      "Continue refining subtle details for A1 passes.",
      "Exemplary discipline marks final WASSCE run.",
      "Keep checking examiner standards on essays.",
      "Top WASSCE performance is firmly within reach.",
      "Balanced core and elective poise stands out.",
      "Continue leading peer WASSCE study reviews.",
      "Poised to excel proudly in final WASSCE.",
    ],
    VERY_GOOD: [
      "Polish minor elective gaps for WASSCE honors.",
      "Keep drilling timed Section B WASSCE papers.",
      "Review examiners' reports to save key marks.",
      "Solid trajectory toward fine WASSCE grades.",
      "Deepen essay evidence for top-band credit.",
      "Keep balancing core security with electives.",
      "Sustained past-paper drills seal confidence.",
      "Tighten pacing carefully on longer theory items.",
      "Strong analytical precision ahead of WASSCE.",
      "Keep reviewing marked scripts systematically.",
      "Disciplined final stretch yields great results.",
      "Well-placed for competitive WASSCE passes.",
    ],
    GOOD: [
      "Intensify WASSCE past-paper practice weekly.",
      "Prioritize weaker elective WASSCE chapters.",
      "Tighten exam pacing on full timed scripts.",
      "Deepen theory detail for stronger WASSCE marks.",
      "Review chief examiner tips before finals.",
      "Stay consistent with weekend revision blocks.",
      "Show full method steps on quantitative items.",
      "Double-check objective prompts calmly always.",
      "Seek early guidance on tricky WASSCE topics.",
      "Steady effort now lifts final WASSCE outlook.",
      "Balance core passes smoothly with electives.",
      "Encouraging readiness built for final WASSCE.",
    ],
    AVERAGE: [
      "Adopt a rigorous WASSCE countdown timetable.",
      "Drill past WASSCE papers under timed limits.",
      "Secure core passes urgently through daily review.",
      "Limit non-study distractions before WASSCE.",
      "Move beyond brief notes into full mastery.",
      "Consult teachers swiftly on weak WASSCE units.",
      "Review recurring mock errors systematically.",
      "Budget exam minutes carefully on every paper.",
      "Raise daily urgency as WASSCE approaches fast.",
      "Join focused revision sessions every weekend.",
      "Complete every theory section before closing.",
      "Determined effort now lifts WASSCE grades.",
    ],
    NEEDS_SUPPORT: [
      "Immediate remedial coaching for WASSCE is vital.",
      "Focus urgently on core passes ahead of WASSCE.",
      "Practice timed WASSCE questions daily with help.",
      "Close home-school monitoring is critical now.",
      "Attend every WASSCE catch-up class faithfully.",
      "Revisit core basics cleanly before final papers.",
      "Eliminate distractions during WASSCE prep.",
      "Build basic essay plans to earn steady marks.",
      "Consistent attendance is essential before exams.",
      "Seek guided daily targets from subject staff.",
      "Full commitment now helps salvage WASSCE odds.",
      "Do not delay intensive revision any longer.",
    ],
  },
};

const MOCK_CLOSINGS: Record<RemarkTier, readonly string[]> = {
  OUTSTANDING: [
    "Sustain this mock poise straight into finals.",
    "Benchmark execution across timed mock papers.",
    "Keep polishing tiny details to hold top rank.",
    "Strong exam readiness proven under pressure.",
    "Maintain steady revision rhythm until finals.",
    "Continue double-checking scripts with calm care.",
    "Superb mock precision across core sections.",
    "Firmly poised for standout final exam honors.",
  ],
  VERY_GOOD: [
    "Polish minor mock slips to lock in distinction.",
    "Keep practicing timed scripts for sharper speed.",
    "Strong mock footing; push slightly higher next.",
    "Review marking depth to convert strong to top.",
    "Steady mock momentum confirms good readiness.",
    "Target remaining weak items before next mock.",
    "Reliable mock accuracy across core papers.",
    "Keep sustaining disciplined weekly mock prep.",
  ],
  GOOD: [
    "Review missed mock items before next sitting.",
    "Tighten pacing on longer written mock papers.",
    "Drill weaker mock topics to lift aggregate.",
    "Good baseline built; aim higher next mock.",
    "Check examiner expectations on theory items.",
    "Regular timed drills will boost mock scores.",
    "Balanced mock work with clear room to climb.",
    "Steady review between mocks pays strong gains.",
  ],
  AVERAGE: [
    "Step up timed past-paper drills before next mock.",
    "Read mock instructions twice to cut slips.",
    "Target lowest-scoring mock subjects right away.",
    "Increase weekly revision hours after this mock.",
    "Fix unfinished-section pacing before next round.",
    "Study marked mock scripts closely for lessons.",
    "Stronger urgency lifts next mock significantly.",
    "Commit to structured daily prep ahead of finals.",
  ],
  NEEDS_SUPPORT: [
    "Urgent coached drills needed after this mock.",
    "Rebuild core exam basics before next sitting.",
    "Practice full timed papers weekly for stamina.",
    "Close supervision of mock prep is vital now.",
    "Attend remedial sessions consistently ahead.",
    "Focus firmly on core passing fundamentals.",
    "Seek immediate teacher review of weak scripts.",
    "Decisive daily revision must start right now.",
  ],
};

/**
 * Attempts to compose an unused Ghanaian Teacher remark against `excludeList`,
 * returning `null` if all `144+` stage × tier combinations are already taken.
 */
export function tryComposeTeacherRemark(
  tier: RemarkTier,
  stage: RemarkStage,
  examType: ExamType | undefined,
  excludeList: readonly string[],
  seed?: string,
): string | null {
  const openings = TEACHER_OPENINGS[tier];
  const closings = examType === "MOCK" ? MOCK_CLOSINGS[tier] : STAGE_TEACHER_CLOSINGS[stage][tier];
  const totalCombos = openings.length * closings.length;
  const start = seed ? hashSeed(seed) % totalCombos : Math.floor(Math.random() * totalCombos);

  for (let offset = 0; offset < totalCombos; offset++) {
    const idx = (start + offset) % totalCombos;
    const open = openings[Math.floor(idx / closings.length)];
    const close = closings[idx % closings.length];
    const candidate = `${open} ${close}`;
    if (!excludeList.some((used) => used === candidate || used.startsWith(candidate))) {
      return candidate;
    }
  }

  return null;
}

/**
 * Generates natural Ghanaian Teacher remarks by combining stage-, tier-, and exam-aware
 * openings and coaching closings (`144+` unique combinations per stage × tier), used
 * cleanly whenever static pools are exhausted across multi-stream schools.
 */
export function composeTeacherRemark(
  tier: RemarkTier,
  stage: RemarkStage,
  examType: ExamType | undefined,
  excludeList: readonly string[],
  seed?: string,
): string {
  const candidate = tryComposeTeacherRemark(tier, stage, examType, excludeList, seed);
  if (candidate) return candidate;

  const openings = TEACHER_OPENINGS[tier];
  const closings = examType === "MOCK" ? MOCK_CLOSINGS[tier] : STAGE_TEACHER_CLOSINGS[stage][tier];
  const totalCombos = openings.length * closings.length;
  const start = seed ? hashSeed(seed) % totalCombos : Math.floor(Math.random() * totalCombos);
  return `${openings[start % openings.length]} ${closings[start % closings.length]}`;
}

const HM_OPENINGS: Record<HeadmasterComposeCategory, readonly string[]> = {
  GENERAL_EXCELLENT: [
    "An outstanding term.",
    "Exemplary results overall.",
    "Truly commendable performance.",
    "A distinguished academic showing.",
    "Superb results this term.",
    "Magnificent effort throughout.",
    "Impressive achievement overall.",
    "A proud term's record.",
  ],
  GENERAL_VERY_GOOD: [
    "Very good results overall.",
    "A strong, pleasing term.",
    "Commendable progress noted.",
    "Solid achievement this term.",
    "Encouraging high standing.",
    "Fine effort shown steadily.",
    "Well-balanced strong showing.",
    "Promising academic output.",
  ],
  GENERAL_GOOD: [
    "Good progress this term.",
    "Encouraging results overall.",
    "A respectable term's work.",
    "Pleasing steady effort.",
    "Solid baseline established.",
    "Positive showing overall.",
    "Dependable work this term.",
    "Satisfactory growth noted.",
  ],
  GENERAL_AVERAGE: [
    "Fair results this term.",
    "Average showing overall.",
    "Moderate progress noted.",
    "Baseline effort observed.",
    "Room for clear growth.",
    "Satisfactory starting point.",
    "Even performance overall.",
    "Adequate term results.",
  ],
  GENERAL_NEEDS_SUPPORT: [
    "Results need urgent attention.",
    "Closer academic support advised.",
    "Extra guidance is recommended.",
    "Core skills need reinforcement.",
    "Stronger focus is essential.",
    "Targeted coaching is advised.",
    "Renewed effort is required.",
    "Close follow-up is urged.",
  ],
  KG_EXCELLENT: [
    "A joyful, bright term.",
    "Wonderful early progress.",
    "Delightful growth overall.",
    "Such lovely enthusiasm.",
    "Shining early milestones.",
    "Happy, eager learning shown.",
  ],
  KG_GOOD: [
    "Steady, happy progress.",
    "Pleasing early growth.",
    "Warm, cheerful effort.",
    "Growing nicely each week.",
    "Good classroom adjustment.",
    "Encouraging early steps.",
  ],
  KG_NEEDS_SUPPORT: [
    "Gentle support is advised.",
    "Gradual steps are forming.",
    "Patient routines will help.",
    "Close home care helps.",
    "Warm encouragement helps.",
    "Steady practice aids growth.",
  ],
  PROMO_EXCELLENT: [
    "Promoted with high honors.",
    "Distinguished promotion earned.",
    "Outstanding year; well promoted.",
    "Proudly promoted with praise.",
    "Exemplary year; promoted well.",
    "Promoted with top distinction.",
    "Superb year; advance proudly.",
    "Brilliant year-end promotion.",
  ],
  PROMO_GOOD: [
    "Promoted to the next class.",
    "Well-earned class promotion.",
    "Good year; promoted smoothly.",
    "Promoted after steady work.",
    "Solid year; well promoted.",
    "Encouraging promotion earned.",
    "Promoted with confidence.",
    "Successfully promoted ahead.",
  ],
  PROMO_SATISFACTORY: [
    "Promoted with encouragement.",
    "Advanced to the next level.",
    "Moving up to next class.",
    "Promoted for continued growth.",
    "Advancing with steady goals.",
    "Promoted; aim much higher.",
    "Stepping into next class.",
    "Promoted; build firmer habits.",
  ],
  PROMO_ENCOURAGING: [
    "Holiday revision is advised.",
    "Guided break study helps.",
    "Core review over break urged.",
    "Closer vacation support helps.",
    "Break coaching is recommended.",
    "Steady holiday practice urged.",
    "Focused break reading helps.",
    "Patient holiday review advised.",
  ],
  MOCK_EXCELLENT: [
    "Outstanding mock standing.",
    "Superb mock execution.",
    "Impressive mock readiness.",
    "Commanding mock results.",
    "Benchmark mock showing.",
    "Exceptional mock poise.",
  ],
  MOCK_GOOD: [
    "Encouraging mock performance.",
    "Solid mock readiness shown.",
    "Good mock foundation laid.",
    "Promising mock outing.",
    "Reliable mock progress.",
    "Pleasing mock standing.",
  ],
  MOCK_AVERAGE: [
    "Moderate mock results.",
    "Fair mock showing overall.",
    "Average mock outcome.",
    "Baseline mock readiness.",
    "Room to rise after mock.",
    "Steady mock push needed.",
  ],
  MOCK_NEEDS_SUPPORT: [
    "Urgent mock gaps noted.",
    "Mock calls for coaching.",
    "Remedial mock prep vital.",
    "Close mock review needed.",
    "Core mock review urgent.",
    "Guided mock drills urged.",
  ],
};

const HM_CLOSINGS: Record<HeadmasterComposeCategory, readonly string[]> = {
  GENERAL_EXCELLENT: [
    "Continue setting a worthy standard.",
    "Keep up this admirable discipline.",
    "Proud of this steady focus.",
    "Maintain this fine work ethic.",
    "Keep aiming towards highest goals.",
    "Your dedication inspires classmates.",
    "Well done; stay humble and sharp.",
    "Keep nurturing this bright curiosity.",
  ],
  GENERAL_VERY_GOOD: [
    "Aim boldly for top distinction.",
    "Sustained focus unlocks top honors.",
    "Keep sharpening weaker subject areas.",
    "Very proud of this commitment.",
    "Continue building strong study habits.",
    "Minor polish lifts marks higher.",
    "Maintain this positive daily rhythm.",
    "Distinction is firmly within reach.",
  ],
  GENERAL_GOOD: [
    "Stay focused and aim higher.",
    "Consistent revision will lift marks.",
    "Keep strengthening weekly study care.",
    "Good potential for stronger grades.",
    "Pair good conduct with steady review.",
    "Keep working patiently across subjects.",
    "Earlier test prep brings higher scores.",
    "Maintain this healthy learning attitude.",
  ],
  GENERAL_AVERAGE: [
    "Stronger daily focus is expected.",
    "A fixed timetable will raise marks.",
    "Dedicate more care to weak areas.",
    "Closer home review will help fast.",
    "Limit distractions during study hours.",
    "Capable of much better results.",
    "More active revision will pay off.",
    "Challenge yourself to rise higher.",
  ],
  GENERAL_NEEDS_SUPPORT: [
    "Partner closely to build daily habits.",
    "Consistent attendance and drills help.",
    "Structured evening study is advised.",
    "Seek early help on weak basics.",
    "Patient coaching restores confidence.",
    "Monitor homework closely at home.",
    "Guided revision can lift next marks.",
    "Steady accountability brings real gains.",
  ],
  KG_EXCELLENT: [
    "Keep reading and playing together.",
    "Lovely manners brighten every day.",
    "Proud of this cheerful confidence.",
    "Continue enjoying rhymes and stories.",
    "Wonderful curiosity shines so brightly.",
    "Keep celebrating every joyful milestone.",
  ],
  KG_GOOD: [
    "Short daily stories help even more.",
    "Keep praising steady classroom effort.",
    "Playful home counting builds ease.",
    "Cheerful routines keep growth bright.",
    "Lovely progress in sharing habits.",
    "Steady smiles make learning fun.",
  ],
  KG_NEEDS_SUPPORT: [
    "Playful daily reading sparks joy.",
    "Warm consistency builds trust gently.",
    "Close parent care nurtures confidence.",
    "Celebrate small wins every single day.",
    "Calm mornings help happy adjustment.",
    "Patient practice aids motor skills.",
  ],
  PROMO_EXCELLENT: [
    "Carry this rigor to next class.",
    "Enjoy rest and return shining.",
    "Ready to excel at next level.",
    "Keep striving for top honors.",
    "Congratulations on an inspiring year.",
    "Step proudly into your new class.",
    "Keep making the school so proud.",
    "Well-deserved reward for hard work.",
  ],
  PROMO_GOOD: [
    "Keep building strong study habits.",
    "Aim for distinction next year.",
    "Enjoy a restful, safe holiday.",
    "Maintain good conduct going forward.",
    "Carry this steady effort ahead.",
    "Read widely over the long break.",
    "Stay focused as coursework deepens.",
    "Keep pushing your best upward.",
  ],
  PROMO_SATISFACTORY: [
    "Revise core notes over vacation.",
    "Start next year with stronger focus.",
    "Regular practice aids the new class.",
    "Limit distractions from reopening day.",
    "Strengthen weak basics during break.",
    "Consistent homework habits help fast.",
    "Build steadier daily reading care.",
    "Closer home review supports success.",
  ],
  PROMO_ENCOURAGING: [
    "Revisit core basics before reopening.",
    "Short daily study builds readiness.",
    "Close home monitoring aids recovery.",
    "Return ready with renewed focus.",
    "Targeted coaching closes weak gaps.",
    "Consistent reading strengthens grasp.",
    "Patient support prepares a fresh start.",
    "Dedicate calm time to weak topics.",
  ],
  MOCK_EXCELLENT: [
    "Keep sharp composure into finals.",
    "Maintain disciplined review till done.",
    "Firmly poised for top exam grades.",
    "Protect calm daily revision habits.",
    "Continue fine-tuning weak sub-topics.",
    "Excellent outlook for final exams.",
  ],
  MOCK_GOOD: [
    "Intensify timed past-paper practice.",
    "Focus firmly on weaker papers next.",
    "Review marked corrections thoroughly.",
    "Strong potential ahead in finals.",
    "Tighten pacing for higher results.",
    "Steady drills will lift final grades.",
  ],
  MOCK_AVERAGE: [
    "Adopt a stricter timetable right now.",
    "Drill weak core topics immediately.",
    "Cut distractions ahead of finals.",
    "Timed past papers lift exam poise.",
    "Raise daily urgency starting today.",
    "Review missed mock steps closely.",
  ],
  MOCK_NEEDS_SUPPORT: [
    "Daily coached drills start right now.",
    "Close home monitoring is essential.",
    "Focus sharply on core pass basics.",
    "Attend every remedial session ahead.",
    "Structured revision restores readiness.",
    "Renewed commitment is vital now.",
  ],
};

/**
 * Composes natural, unique Headteacher remarks (`36–64` additional combinations per category)
 * when the deep static `HEADMASTER_BANK` is exhausted across large classes or multi-stream schools.
 */
export function composeHeadmasterRemark(
  category: HeadmasterComposeCategory,
  excludeList: readonly string[],
  seed?: string,
): string {
  const openings = HM_OPENINGS[category];
  const closings = HM_CLOSINGS[category];
  const totalCombos = openings.length * closings.length;
  const start = seed ? hashSeed(seed) % totalCombos : Math.floor(Math.random() * totalCombos);

  for (let offset = 0; offset < totalCombos; offset++) {
    const idx = (start + offset) % totalCombos;
    const open = openings[Math.floor(idx / closings.length)];
    const close = closings[idx % closings.length];
    const candidate = `${open} ${close}`;
    if (!excludeList.includes(candidate)) {
      return candidate;
    }
  }

  return `${openings[start % openings.length]} ${closings[start % closings.length]}`;
}
