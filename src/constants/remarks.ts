import type { GhanaRegion } from "./ghanaRegions";
import type { SchoolLevel, SchoolSettings } from "../types";

export type SchoolType = SchoolSettings["schoolType"];
export type RemarkTier = "OUTSTANDING" | "VERY_GOOD" | "GOOD" | "AVERAGE" | "NEEDS_SUPPORT";

export type ConductCategory =
  | "RESPECT"
  | "PUNCTUALITY"
  | "NEATNESS"
  | "CLASSROOM"
  | "LEADERSHIP"
  | "WORK_ETHIC"
  | "NEEDS_ATTENTION";

export type ConductTone = "POSITIVE" | "CONSTRUCTIVE" | "NEEDS_ATTENTION";

export interface ConductEntry {
  text: string;
  category: ConductCategory;
  tone: ConductTone;
  levels: readonly SchoolLevel[];
  schoolTypes?: readonly SchoolType[];
  minAttendancePct?: number;
}

export type InterestCategory =
  | "SPORTS"
  | "CULTURE"
  | "ACADEMICS"
  | "ARTS"
  | "LEADERSHIP"
  | "NATURE"
  | "VOCATIONAL"
  | "DIGITAL";

export interface InterestEntry {
  text: string;
  category: InterestCategory;
  levels: readonly SchoolLevel[];
  schoolTypes?: readonly SchoolType[];
  regions: "ALL" | readonly GhanaRegion[];
}

const ALL_LEVELS: readonly SchoolLevel[] = ["KG", "PRIMARY", "JHS", "SHS"];
const PRIMARY_PLUS: readonly SchoolLevel[] = ["PRIMARY", "JHS", "SHS"];
const JHS_SHS: readonly SchoolLevel[] = ["JHS", "SHS"];
const KG_PRIMARY: readonly SchoolLevel[] = ["KG", "PRIMARY"];

export const REMARK_BANK: Record<SchoolLevel, Record<RemarkTier, readonly string[]>> = {
  KG: {
    OUTSTANDING: [
      "Lively, enthusiastic, and demonstrates strong early literacy and numeracy skills.",
      "Participates joyfully in singing, rhymes, storytelling, and classroom play.",
      "Displays remarkable curiosity, neatness, and fine motor coordination.",
      "Listens attentively during lessons and follows instructions with ease.",
      "Interacts warmly with classmates, showing kindness and good manners.",
      "Communicates thoughts clearly and shows impressive confidence for this stage.",
      "Completes tracing, coloring, and counting tasks with great care and pride.",
      "Grasps new phonics and number concepts quickly through guided play.",
      "Shows wonderful independence and helps keep classroom materials tidy.",
      "An attentive, cheerful young learner who brings joy to every activity.",
    ],
    VERY_GOOD: [
      "Making very encouraging progress across early reading, counting, and play.",
      "Follows classroom routines smoothly and interacts well with peers.",
      "Shows strong interest in stories, rhymes, and hands-on learning tasks.",
      "Pencil grip, coloring, and early writing habits are developing very nicely.",
      "Works cooperatively during group play and shares materials willingly.",
      "Listens carefully during circle time and answers questions with confidence.",
      "Displays good manners and settles quickly into daily learning routines.",
      "Shows steady curiosity and tries hard on every classroom activity.",
    ],
    GOOD: [
      "Making steady progress in recognizing letters, sounds, and numbers.",
      "Participates well in class activities and responds positively to praise.",
      "Generally well-behaved and enjoys singing, movement, and group play.",
      "Understands basic lessons when guided and completes tasks steadily.",
      "Social skills and turn-taking with classmates are improving nicely.",
      "Handwriting and coloring are progressing well with daily practice.",
      "Shows a cheerful attitude and is growing more independent each week.",
      "Listens well during storytime and enjoys hands-on discovery tasks.",
    ],
    AVERAGE: [
      "Shows potential in early learning and benefits from steady encouragement.",
      "Participates in play and rhymes but needs reminders to stay focused.",
      "Developing confidence in recognizing letters and numbers; home practice will help.",
      "Fine motor skills are progressing; extra tracing and coloring practice is advised.",
      "Follows simple instructions when guided closely during group tasks.",
      "Enjoys playtime and needs gentle support transitioning back to seatwork.",
      "A quiet learner who is steadily building confidence in speaking up.",
      "Can work independently for short periods with regular reassurance.",
    ],
    NEEDS_SUPPORT: [
      "Needs patient guidance and close support to build focus during lessons.",
      "Requires extra practice at home with letter sounds, counting, and tracing.",
      "Still adjusting to classroom routines and benefits from gentle encouragement.",
      "Needs one-on-one prompting to complete simple coloring and matching tasks.",
      "Developing basic pencil control; daily guided practice at home will help.",
      "Encouraged to participate more actively in circle time and group play.",
      "Needs close collaboration between home and school to strengthen readiness.",
      "Shows moments of curiosity; consistent routine and support will build confidence.",
    ],
  },

  PRIMARY: {
    OUTSTANDING: [
      "An exceptional pupil with consistently high marks across all subjects.",
      "Reads fluently, writes clearly, and thinks critically during class discussions.",
      "Demonstrates strong mastery of core numeracy and literacy concepts.",
      "Always punctual, organized, and takes immense pride in neat workbooks.",
      "An independent learner who approaches challenging exercises with confidence.",
      "Displays exemplary discipline, curiosity, and positive leadership among peers.",
      "Grasps new concepts rapidly and applies them accurately in assessments.",
      "Produces classwork and assignments of consistently outstanding quality.",
      "Expresses ideas clearly both orally and in written compositions.",
      "A dedicated role model whose steady effort inspires the entire class.",
    ],
    VERY_GOOD: [
      "Very good performance overall with strong understanding across core subjects.",
      "Consistently submits neat, accurate assignments on time.",
      "Reads with good comprehension and participates thoughtfully in lessons.",
      "Shows solid problem-solving skills in Mathematics and Science.",
      "Well-behaved, attentive, and works responsibly both alone and in groups.",
      "Displays commendable study habits and responds well to teacher feedback.",
      "Writes clearly and demonstrates growing confidence in oral expression.",
      "A diligent pupil on course for top academic distinction with sustained effort.",
    ],
    GOOD: [
      "Good academic progress overall with steady effort across class activities.",
      "Understands taught lessons well and usually completes homework on time.",
      "Participates positively in class and works cooperatively with classmates.",
      "Reads well and continues to improve in spelling and written expression.",
      "Demonstrates a reliable understanding of foundational topics taught this term.",
      "Well-mannered in class; reviewing notes regularly will boost exam scores.",
      "Shows good effort and has clear potential to reach even higher grades.",
      "Adapts well to new topics and applies feedback constructively.",
    ],
    AVERAGE: [
      "Satisfactory performance this term, though greater consistency is needed.",
      "Understands basic concepts but needs to double-check written work for errors.",
      "Capable of much better results with fewer distractions during lessons.",
      "Homework completion is fair; a structured daily reading routine at home will help.",
      "Participates when prompted and is encouraged to ask questions in class.",
      "Needs more regular practice with core numeracy and reading comprehension.",
      "Shows potential, but daily revision habits need closer attention.",
      "Steady progress can easily improve with stronger focus and preparation.",
    ],
    NEEDS_SUPPORT: [
      "Performance is below class expectation; targeted academic support is advised.",
      "Needs closer supervision at home to complete homework and revise daily notes.",
      "Requires extra guided practice in foundational reading, spelling, and numeracy.",
      "Often loses focus during instructional hours and needs regular redirection.",
      "Encouraged to ask for help promptly when lessons feel challenging.",
      "Needs a consistent home study timetable and closer parent-teacher follow-up.",
      "Foundational literacy and comprehension skills need urgent reinforcement.",
      "With patient remedial support and steady attendance, clear progress is achievable.",
    ],
  },

  JHS: {
    OUTSTANDING: [
      "An exceptional student demonstrating strong mastery across core and elective subjects.",
      "Displays impressive analytical thinking, discipline, and academic independence.",
      "Consistently produces top-quality assignments and strong continuous assessments.",
      "Communicates complex ideas clearly and contributes thoughtfully to class discussions.",
      "Meticulously organized, punctual, and thoroughly prepared for every lesson.",
      "Tackles challenging Mathematics and Science problems with calm accuracy.",
      "Takes full ownership of learning and sets an inspiring standard for classmates.",
      "Demonstrates outstanding reading comprehension and structured essay writing.",
      "Balances academic rigor well and handles examination pressure with poise.",
      "A highly motivated scholar consistently performing at the top of the class.",
    ],
    VERY_GOOD: [
      "Very strong performance overall with solid command of core and elective topics.",
      "Dedicated, respectful, and consistently submits well-organized assignments.",
      "Shows strong problem-solving ability and participates actively in lessons.",
      "Maintains reliable study habits and applies teacher feedback effectively.",
      "Writes clearly and demonstrates good analytical reasoning in classwork.",
      "A dependable learner firmly on course for top academic distinction.",
      "Approaches challenging concepts with maturity and steady determination.",
      "Uses instructional time productively and stays well-prepared for assessments.",
    ],
    GOOD: [
      "Good overall performance with steady progress across most subjects.",
      "Understands core concepts well; extra past-question practice will sharpen results.",
      "Shows a positive attitude towards learning and cooperates well in group work.",
      "Completes assignments reliably, though greater depth and review will help.",
      "Good class participation; sustained focus during lessons will unlock higher grades.",
      "Demonstrates solid potential and responds constructively to guidance.",
      "Manages classwork well and should keep building daily revision discipline.",
      "A capable student who can easily move into the top bracket with consistency.",
    ],
    AVERAGE: [
      "Satisfactory performance this term, though results vary across subjects.",
      "Understands foundational topics but needs deeper independent revision at home.",
      "Capable of stronger grades by minimizing peer distractions during lessons.",
      "Needs a structured personal timetable to balance all JHS subjects effectively.",
      "Encouraged to ask questions promptly and revise class notes regularly.",
      "Written work is fair; careful proofreading during exams will prevent avoidable errors.",
      "Time management and consistent homework submission need steady improvement.",
      "With stronger daily discipline and practice, much higher marks are within reach.",
    ],
    NEEDS_SUPPORT: [
      "Performance is below expectation; structured remedial support is strongly advised.",
      "Needs a disciplined daily study routine and closer supervision at home.",
      "Struggles with core concepts and needs targeted practice in key problem areas.",
      "Encouraged to attend extra support sessions and seek teacher guidance early.",
      "Exercise books and assignments need more consistent completion and review.",
      "Must reduce classroom distractions and engage more actively during lessons.",
      "Close parent-teacher partnership is needed to rebuild confidence and study habits.",
      "With steady attendance and focused remedial revision, meaningful gains are possible.",
    ],
  },

  SHS: {
    OUTSTANDING: [
      "An exceptional student demonstrating impressive mastery across core and elective courses.",
      "Exhibits remarkable intellectual maturity, independent research habits, and discipline.",
      "Produces analytical essays and practical work of university-ready caliber.",
      "Consistently excels in continuous assessments and timed examinations.",
      "Demonstrates sharp critical thinking and strong command of technical concepts.",
      "Highly self-driven, organized, and sets a distinguished example for peers.",
      "Synthesizes complex material effortlessly and contributes insightfully in class.",
      "Approaches demanding SHS coursework with calm poise and consistency.",
      "Executes practicals and written papers with precision and clarity.",
      "A stellar scholar maintaining the highest academic and moral standards.",
    ],
    VERY_GOOD: [
      "Very strong performance across both core subjects and specialized electives.",
      "Demonstrates disciplined study habits and solid analytical problem-solving.",
      "Submits thorough assignments on schedule and engages thoughtfully in discussions.",
      "Maintains strong examination technique and applies theoretical concepts well.",
      "Shows commendable maturity and steady ownership of academic progress.",
      "A focused, capable student well-positioned for top-tier distinction.",
      "Collaborates effectively during practicals and revises notes consistently.",
      "Displays resilience and sustained commitment across demanding coursework.",
    ],
    GOOD: [
      "Good academic standing overall with solid grasp of core and elective concepts.",
      "Participates reliably in class; deeper elective revision will elevate overall rank.",
      "Shows commitment to studies and handles class assessments responsibly.",
      "Needs slight refinement in timed essay structure and examination pacing.",
      "Understands key principles well and benefits from regular past-paper drills.",
      "Demonstrates clear potential to reach distinction with sharper consistency.",
      "Responds constructively to feedback and manages the SHS workload steadily.",
      "Positive attitude towards learning; sustained revision will bring stronger grades.",
    ],
    AVERAGE: [
      "Average performance this term; a more disciplined revision schedule is required.",
      "Grasps basic concepts but needs deeper independent study beyond class notes.",
      "Should dedicate more structured hours to challenging elective subjects.",
      "Examination pacing and careful reading of questions need consistent practice.",
      "Capable of much stronger results by limiting social distractions and prioritizing study.",
      "Encouraged to consult subject teachers promptly when complex topics arise.",
      "Assignments are generally completed, though deeper critical analysis is needed.",
      "Consistent daily review and past-paper practice will noticeably improve standing.",
    ],
    NEEDS_SUPPORT: [
      "Performance is below the expected SHS standard; urgent academic focus is needed.",
      "Must commit to a strict daily study timetable and consistent class attendance.",
      "Core and elective foundations require immediate remedial review and supervision.",
      "Encouraged to seek regular teacher guidance and utilize structured study groups.",
      "Incomplete notes and missed assignments are holding back academic progress.",
      "Needs stronger personal discipline and active engagement during lessons.",
      "Parents/guardians should partner closely with the school to monitor study habits.",
      "Immediate, consistent effort and targeted past-paper drills are essential to catch up.",
    ],
  },
};

export const FINAL_EXAM_REMARKS: Record<"JHS" | "SHS", Record<RemarkTier, readonly string[]>> = {
  JHS: {
    OUTSTANDING: [
      "Exceptionally well-prepared and firmly on track for BECE distinction.",
      "Demonstrates top-tier command of the JHS syllabus ahead of the final BECE.",
    ],
    VERY_GOOD: [
      "Making strong, disciplined progress towards an impressive BECE aggregate.",
      "Consistent effort and past-question practice point to a strong BECE outing.",
    ],
    GOOD: [
      "Good BECE preparation overall; intensified past-paper practice will boost aggregate.",
      "Solid progress towards final exams; sharpening weaker topics will pay off.",
    ],
    AVERAGE: [
      "Fair progress, though greater urgency and BECE past-question drills are required.",
      "Must follow a disciplined BECE revision timetable to strengthen key core subjects.",
    ],
    NEEDS_SUPPORT: [
      "Needs urgent remedial coaching and daily BECE past-question practice.",
      "Requires immediate home and school support to build readiness for the final BECE.",
    ],
  },
  SHS: {
    OUTSTANDING: [
      "Exceptionally well-prepared for WASSCE distinction across core and elective papers.",
      "Demonstrates university-ready mastery and calm precision ahead of the WASSCE.",
    ],
    VERY_GOOD: [
      "Firmly on track for strong WASSCE grades with disciplined revision and focus.",
      "Solid preparation for the WASSCE; continued past-paper drills will secure top grades.",
    ],
    GOOD: [
      "Good WASSCE readiness overall; deeper elective past-paper practice will raise grades.",
      "Steady progress towards the WASSCE with room to sharpen exam time management.",
    ],
    AVERAGE: [
      "Requires a more rigorous WASSCE revision plan and regular past-question practice.",
      "Must increase urgency and sharpen exam technique as the WASSCE approaches.",
    ],
    NEEDS_SUPPORT: [
      "Needs urgent remedial support and structured WASSCE past-paper practice.",
      "Immediate focus on core passes and intensive revision is essential ahead of WASSCE.",
    ],
  },
};

export const MOCK_REMARK_BANK: Record<"JHS" | "SHS" | "GENERAL", Record<RemarkTier, readonly string[]>> = {
  JHS: {
    OUTSTANDING: [
      "Outstanding BECE mock performance; maintain composure and accuracy through finals.",
      "Commanding mock aggregate demonstrating thorough mastery of BECE question patterns.",
      "Strong time management and precision across core and elective mock papers.",
    ],
    VERY_GOOD: [
      "Very encouraging BECE mock result; targeted polish on minor gaps will secure distinction.",
      "Solid mock showing; continue timed past-paper drills to sharpen exam speed.",
      "Demonstrates strong BECE readiness and consistent analytical accuracy.",
    ],
    GOOD: [
      "Good BECE mock attempt; focus revision on weak topics to lower overall aggregate.",
      "Promising mock results; careful review of marking schemes will lift scores further.",
      "Steady exam readiness; extra practice on structured questions is advised.",
    ],
    AVERAGE: [
      "Moderate BECE mock outcome; step up timed past-question drills before the next mock.",
      "Fair foundation shown, though weak core topics require focused daily revision.",
      "Needs better exam pacing and careful reading of BECE instructions.",
    ],
    NEEDS_SUPPORT: [
      "Mock result signals urgent gaps; intensive remedial drills on core subjects are essential.",
      "Must adopt a strict daily BECE revision plan and seek teacher coaching immediately.",
      "Requires focused past-paper guidance to build exam confidence before finals.",
    ],
  },
  SHS: {
    OUTSTANDING: [
      "Exceptional WASSCE mock result; sustain this precision and pace into the final exam.",
      "Commanding mock performance across both core papers and specialized electives.",
      "Demonstrates strong WASSCE readiness with thorough, well-structured responses.",
    ],
    VERY_GOOD: [
      "Very strong WASSCE mock standing; refine essay depth to push every grade to A1.",
      "Commendable mock performance; keep practicing timed Section B questions.",
      "Well-positioned for strong WASSCE passes with continued disciplined revision.",
    ],
    GOOD: [
      "Good WASSCE mock performance; devote extra drills to lower-scoring elective topics.",
      "Encouraging mock outing; review chief examiners' expectations to avoid lost marks.",
      "Solid baseline established; sharper time management will boost final grades.",
    ],
    AVERAGE: [
      "Average WASSCE mock showing; intensify past-paper practice and topic-by-topic review.",
      "Needs stronger exam strategy and deeper coverage of challenging elective areas.",
      "Fair mock result, but greater consistency is needed to secure competitive grades.",
    ],
    NEEDS_SUPPORT: [
      "Mock scores highlight critical gaps; immediate remedial study in core subjects is vital.",
      "Requires structured past-paper coaching and strict daily study targets before finals.",
      "Must urgently review foundational concepts and practice answering full timed papers.",
    ],
  },
  GENERAL: {
    OUTSTANDING: [
      "Outstanding mock performance demonstrating strong examination readiness.",
      "Maintained high accuracy and disciplined pacing throughout the mock series.",
    ],
    VERY_GOOD: [
      "Very good mock results; targeted review of minor errors will yield top distinction.",
      "Strong exam readiness shown; continue timed practice to sustain momentum.",
    ],
    GOOD: [
      "Good mock attempt; steady revision on weaker papers will improve overall standing.",
      "Encouraging exam preparation; careful review of marked scripts is advised.",
    ],
    AVERAGE: [
      "Average mock performance; structured past-question drills are needed before finals.",
      "Fair showing; improved time management during papers will lift marks.",
    ],
    NEEDS_SUPPORT: [
      "Mock scores indicate urgent revision needs; seek guided support immediately.",
      "Must establish a daily study schedule and practice foundational questions consistently.",
    ],
  },
};

export const HEADMASTER_BANK = {
  GENERAL: {
    EXCELLENT: [
      "An outstanding academic performance. Keep up this high standard.",
      "Excellent results that reflect admirable dedication and discipline.",
      "A credit to the school; continue setting such a worthy example.",
      "Highly commendable performance across subjects. Well done.",
      "Consistently strong results; maintain this focus in the next term.",
      "Impressive achievement matched by exemplary conduct.",
    ],
    VERY_GOOD: [
      "Very good performance overall. Aim for top distinction next term.",
      "A commendable term's work showing strong commitment to learning.",
      "Well done; with sustained focus, even higher honors are within reach.",
      "Solid and encouraging results that reflect steady academic discipline.",
      "Impressive effort this term; keep pushing your standards higher.",
    ],
    GOOD: [
      "Good performance overall; keep building on this steady progress.",
      "Encouraging results this term. Stay focused and aim even higher.",
      "Satisfactory effort shown; consistent revision will unlock distinction.",
      "A respectable term's work; maintain a serious approach to studies.",
      "Good progress made; continue working steadily across all subjects.",
    ],
    AVERAGE: [
      "Average performance this term; greater consistency and focus are advised.",
      "Capable of stronger results with a more disciplined daily study routine.",
      "Fair attempt; please dedicate more time to revising challenging subjects.",
      "Room for clear improvement; closer home supervision will support growth.",
      "Satisfactory effort, though a stronger academic drive is expected next term.",
    ],
    NEEDS_SUPPORT: [
      "Results indicate a need for urgent academic support and closer supervision.",
      "Parents and teachers must work together to strengthen foundational study habits.",
      "More regular revision and guided practice are strongly recommended.",
      "Encouraged to seek help early and follow a structured daily timetable at home.",
      "With patient guidance, steady attendance, and renewed effort, better results will follow.",
    ],
    // Backward-compatible alias for any external caller expecting POOR key
    POOR: [
      "Results indicate a need for urgent academic support and closer supervision.",
      "Parents and teachers must work together to strengthen foundational study habits.",
      "More regular revision and guided practice are strongly recommended.",
      "Encouraged to seek help early and follow a structured daily timetable at home.",
      "With patient guidance, steady attendance, and renewed effort, better results will follow.",
    ],
  },

  KG_GENERAL: {
    EXCELLENT: [
      "A joyful, bright learner making wonderful progress in early development.",
      "Outstanding enthusiasm, lovely manners, and strong early learning skills.",
      "Delightful progress this term across early literacy, numeracy, and play.",
    ],
    GOOD: [
      "Making happy, steady progress in classroom activities and social skills.",
      "Good effort this term; continued reading and playful practice at home will help.",
      "A cheerful pupil developing nicely in confidence and classroom routines.",
    ],
    NEEDS_SUPPORT: [
      "Gentle encouragement and playful home practice with letters and numbers will help.",
      "Making gradual progress; close parent-teacher support will build confidence.",
      "Patient reinforcement of daily routines and fine motor play is warmly advised.",
    ],
  },

  PROMOTIONAL: {
    EXCELLENT: [
      "Excellent year-end performance. Promoted with highest commendation.",
      "Outstanding academic record across the year. Well-deserved promotion.",
      "Promoted with distinction; carry this exemplary standard into the next class.",
      "A remarkable year of discipline and achievement. Congratulations on your promotion.",
      "Exceptional results throughout the year. Ready to excel in the next class.",
    ],
    GOOD: [
      "Good academic progress throughout the year. Promoted to the next class.",
      "Satisfactory and steady work all year. Promoted; keep aiming higher.",
      "A commendable year's effort. Promoted with confidence in your continued growth.",
      "Well done on earning your promotion; maintain this discipline in the next class.",
      "Solid year-end standing. Promoted; strive for even greater excellence ahead.",
    ],
    SATISFACTORY: [
      "Promoted to the next class; consistent revision during the break is advised.",
      "Promoted; stronger daily focus will be essential for the new syllabus.",
      "Advanced to the next class; encouraged to strengthen weaker subjects early.",
    ],
    PROBATION: [
      "Promoted on probation. Consistent effort and close monitoring are required next year.",
      "Advanced on academic probation; targeted holiday revision is strongly advised.",
      "Placed on probation in the next class; serious dedication from day one is expected.",
    ],
    REPEATED: [
      "Advised to repeat the current class to build a stronger academic foundation.",
      "Retained in the current class for guided reinforcement and lasting confidence.",
      "Another year in this class with close support will solidify essential core skills.",
    ],
    WITHDRAWN: [
      "Best wishes as the student transitions from this institution.",
      "Formal record concluded; we wish the student every success ahead.",
    ],
    ENCOURAGING: [
      "Holiday remedial coaching and closer home supervision are strongly advised.",
      "Significant improvement is needed; structured holiday revision will build readiness.",
      "Parents are encouraged to arrange guided vacation study to address weak areas.",
      "With dedicated support over the break, core learning gaps can be bridged.",
    ],
    // Backward-compatible capitalized aliases
    Excellent: [
      "Excellent year-end performance. Promoted with highest commendation.",
      "Outstanding academic record across the year. Well-deserved promotion.",
      "Promoted with distinction; carry this exemplary standard into the next class.",
      "A remarkable year of discipline and achievement. Congratulations on your promotion.",
      "Exceptional results throughout the year. Ready to excel in the next class.",
    ],
    Good: [
      "Good academic progress throughout the year. Promoted to the next class.",
      "Satisfactory and steady work all year. Promoted; keep aiming higher.",
      "A commendable year's effort. Promoted with confidence in your continued growth.",
      "Well done on earning your promotion; maintain this discipline in the next class.",
      "Solid year-end standing. Promoted; strive for even greater excellence ahead.",
    ],
    Encouraging: [
      "Holiday remedial coaching and closer home supervision are strongly advised.",
      "Significant improvement is needed; structured holiday revision will build readiness.",
      "Parents are encouraged to arrange guided vacation study to address weak areas.",
      "With dedicated support over the break, core learning gaps can be bridged.",
    ],
  },

  MOCK: {
    EXCELLENT: [
      "Outstanding mock performance. Maintain this sharp preparation for the final exam.",
      "Impressive mock standing; you are firmly poised for national exam distinction.",
      "Excellent mock results reflecting thorough syllabus mastery and discipline.",
    ],
    GOOD: [
      "Encouraging mock performance. Intensify past-question drills to move even higher.",
      "Solid mock showing; focused attention on weaker papers will lift final results.",
      "Good exam readiness overall; keep practicing under timed conditions.",
    ],
    AVERAGE: [
      "Moderate mock result. A stricter revision timetable is needed before final exams.",
      "Fair mock showing; identify and drill weak core topics immediately.",
      "Needs greater urgency and consistent past-paper practice ahead of finals.",
    ],
    NEEDS_SUPPORT: [
      "Mock results call for urgent remedial intervention and structured exam coaching.",
      "Immediate parent-teacher collaboration is vital to improve readiness for finals.",
      "Intensive daily revision on foundational topics is strongly recommended.",
    ],
  },
} as const;

export const CONDUCT_ENTRIES: readonly ConductEntry[] = [
  // --- RESPECT & POLITENESS ---
  { text: "Very disciplined and respectful to teachers and peers.", category: "RESPECT", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Polite, humble, and takes correction in good faith.", category: "RESPECT", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Greets staff and visitors warmly and courteously.", category: "RESPECT", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Respects the views and feelings of classmates.", category: "RESPECT", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Demonstrates strong moral uprightness and good manners.", category: "RESPECT", tone: "POSITIVE", levels: PRIMARY_PLUS },
  { text: "Uses kind, polite words and plays gently with friends.", category: "RESPECT", tone: "POSITIVE", levels: KG_PRIMARY },
  { text: "Relates cordially with both teaching and support staff.", category: "RESPECT", tone: "POSITIVE", levels: JHS_SHS },
  { text: "Participates reverently during school morning devotion.", category: "RESPECT", tone: "POSITIVE", levels: ALL_LEVELS, schoolTypes: ["STANDARD", "PRIVATE"] },
  { text: "Shows reverence and exemplary manners during Islamic prayers and moral lessons.", category: "RESPECT", tone: "POSITIVE", levels: ALL_LEVELS, schoolTypes: ["ISLAMIC"] },

  // --- PUNCTUALITY & ATTENDANCE ---
  { text: "Always punctual to school and morning assembly.", category: "PUNCTUALITY", tone: "POSITIVE", levels: ALL_LEVELS, minAttendancePct: 85 },
  { text: "Prompt in returning to class after break periods.", category: "PUNCTUALITY", tone: "POSITIVE", levels: ALL_LEVELS, minAttendancePct: 80 },
  { text: "Maintains commendable attendance and reliability.", category: "PUNCTUALITY", tone: "POSITIVE", levels: PRIMARY_PLUS, minAttendancePct: 90 },
  { text: "Arrives happily on time and settles smoothly each morning.", category: "PUNCTUALITY", tone: "POSITIVE", levels: ["KG"], minAttendancePct: 85 },

  // --- NEATNESS & APPEARANCE ---
  { text: "Exceptionally neat in school uniform and personal appearance.", category: "NEATNESS", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Keeps desk, books, and learning space tidy and organized.", category: "NEATNESS", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Takes pride in keeping the classroom and compound litter-free.", category: "NEATNESS", tone: "POSITIVE", levels: PRIMARY_PLUS },
  { text: "Takes good care of classroom toys, crayons, and picture books.", category: "NEATNESS", tone: "POSITIVE", levels: ["KG"] },
  { text: "Smartly dressed and proud on Friday cultural wear days.", category: "NEATNESS", tone: "POSITIVE", levels: ALL_LEVELS },

  // --- CLASSROOM BEHAVIOR ---
  { text: "Calm, attentive, and actively engaged during lessons.", category: "CLASSROOM", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Cooperates wonderfully during group tasks and sharing time.", category: "CLASSROOM", tone: "POSITIVE", levels: KG_PRIMARY },
  { text: "Settles quickly when lessons begin and stays focused.", category: "CLASSROOM", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Participates constructively without disrupting others.", category: "CLASSROOM", tone: "POSITIVE", levels: PRIMARY_PLUS },
  { text: "Friendly, peacemaking, and supportive towards classmates.", category: "CLASSROOM", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Quiet and well-behaved; encouraged to speak up more in class.", category: "CLASSROOM", tone: "CONSTRUCTIVE", levels: ALL_LEVELS },
  { text: "Usually polite and manages classroom routines well with light reminders.", category: "CLASSROOM", tone: "CONSTRUCTIVE", levels: ALL_LEVELS },
  { text: "Friendly and energetic; benefits from gentle reminders to stay seated.", category: "CLASSROOM", tone: "CONSTRUCTIVE", levels: KG_PRIMARY },
  { text: "Respectful overall, though easily distracted by nearby peers.", category: "CLASSROOM", tone: "CONSTRUCTIVE", levels: PRIMARY_PLUS },

  // --- LEADERSHIP & RESPONSIBILITY ---
  { text: "Dependable and shows natural leadership among peers.", category: "LEADERSHIP", tone: "POSITIVE", levels: PRIMARY_PLUS },
  { text: "Takes classroom duties, rosters, and errands seriously.", category: "LEADERSHIP", tone: "POSITIVE", levels: PRIMARY_PLUS },
  { text: "Helpful classroom helper who assists teachers and peers willingly.", category: "LEADERSHIP", tone: "POSITIVE", levels: KG_PRIMARY },
  { text: "Organizes group members effectively and leads by example.", category: "LEADERSHIP", tone: "POSITIVE", levels: JHS_SHS },
  { text: "Shows great initiative and integrity in assigned duties.", category: "LEADERSHIP", tone: "POSITIVE", levels: JHS_SHS },

  // --- WORK ETHIC & INTEGRITY ---
  { text: "Hardworking, honest, and diligent in all assigned tasks.", category: "WORK_ETHIC", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Persistent on challenging tasks and rarely gives up.", category: "WORK_ETHIC", tone: "POSITIVE", levels: PRIMARY_PLUS },
  { text: "Truthful, trustworthy, and respectful of school property.", category: "WORK_ETHIC", tone: "POSITIVE", levels: ALL_LEVELS },
  { text: "Eager to try new tasks and takes pride in completed work.", category: "WORK_ETHIC", tone: "POSITIVE", levels: KG_PRIMARY },
  { text: "Works diligently during independent study and examination periods.", category: "WORK_ETHIC", tone: "POSITIVE", levels: JHS_SHS },
  { text: "Willing learner who responds steadily to guidance and encouragement.", category: "WORK_ETHIC", tone: "CONSTRUCTIVE", levels: ALL_LEVELS },

  // --- NEEDS ATTENTION (Explicit Picker Only — Never Auto-Picked) ---
  { text: "Needs to improve morning punctuality to school.", category: "NEEDS_ATTENTION", tone: "NEEDS_ATTENTION", levels: ALL_LEVELS },
  { text: "Talkative during lessons; needs closer seating and supervision.", category: "NEEDS_ATTENTION", tone: "NEEDS_ATTENTION", levels: PRIMARY_PLUS },
  { text: "Needs closer supervision to stay focused on classroom tasks.", category: "NEEDS_ATTENTION", tone: "NEEDS_ATTENTION", levels: ALL_LEVELS },
  { text: "Needs to pay greater attention to uniform and workbook neatness.", category: "NEEDS_ATTENTION", tone: "NEEDS_ATTENTION", levels: ALL_LEVELS },
  { text: "Requires closer guidance to manage temper and resolve peer disagreements calmly.", category: "NEEDS_ATTENTION", tone: "NEEDS_ATTENTION", levels: ALL_LEVELS },
  { text: "Needs to improve consistency in completing classwork and obeying class rules.", category: "NEEDS_ATTENTION", tone: "NEEDS_ATTENTION", levels: PRIMARY_PLUS },
];

export const CONDUCT_TRAITS: readonly string[] = CONDUCT_ENTRIES.map((entry) => entry.text);

export const INTEREST_ENTRIES: readonly InterestEntry[] = [
  // --- UNIVERSAL SPORTS & TRADITIONAL GAMES (ALL 16 REGIONS) ---
  { text: "Football", category: "SPORTS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Athletics (Track and Field)", category: "SPORTS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Netball", category: "SPORTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Volleyball", category: "SPORTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Table Tennis", category: "SPORTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Basketball", category: "SPORTS", levels: JHS_SHS, regions: "ALL" },
  { text: "Handball", category: "SPORTS", levels: JHS_SHS, regions: "ALL" },
  { text: "Badminton", category: "SPORTS", levels: JHS_SHS, regions: "ALL" },
  { text: "Chess and Strategy Games", category: "SPORTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Aerobics and Keep Fit", category: "SPORTS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Playing Ampe", category: "SPORTS", levels: KG_PRIMARY, regions: "ALL" },
  { text: "Playing Oware", category: "SPORTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Playing Ludo", category: "SPORTS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Playing Draughts", category: "SPORTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Playing Chaskele", category: "SPORTS", levels: KG_PRIMARY, regions: "ALL" },
  { text: "Playing Pilolo", category: "SPORTS", levels: KG_PRIMARY, regions: "ALL" },
  { text: "Sack Race and Fun Games", category: "SPORTS", levels: KG_PRIMARY, regions: "ALL" },
  { text: "Inter-House Sports and Relays", category: "SPORTS", levels: PRIMARY_PLUS, regions: "ALL" },

  // --- UNIVERSAL CULTURE, MUSIC & PERFORMING ARTS ---
  { text: "Singing and Action Rhymes", category: "CULTURE", levels: ["KG"], regions: "ALL" },
  { text: "School Choir", category: "CULTURE", levels: PRIMARY_PLUS, schoolTypes: ["STANDARD", "PRIVATE"], regions: "ALL" },
  { text: "Nasheed and Moral Recital", category: "CULTURE", levels: ALL_LEVELS, schoolTypes: ["ISLAMIC"], regions: "ALL" },
  { text: "Traditional Drumming", category: "CULTURE", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Cultural Dancing", category: "CULTURE", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Storytelling (Ananse Stories)", category: "CULTURE", levels: KG_PRIMARY, regions: "ALL" },
  { text: "Ghanaian Folklore and Proverbs", category: "CULTURE", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Drama and Acting", category: "ARTS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Poetry Recital and Spoken Word", category: "ARTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "School Brass Band", category: "ARTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Playing the Keyboard / Piano", category: "ARTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Choreography and Music", category: "ARTS", levels: PRIMARY_PLUS, regions: "ALL" },

  // --- UNIVERSAL ACADEMICS & INTELLECTUAL CLUBS ---
  { text: "Reading Storybooks", category: "ACADEMICS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Spelling Bee", category: "ACADEMICS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Debating Club", category: "ACADEMICS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Quiz Competitions", category: "ACADEMICS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Mathematics and Puzzles", category: "ACADEMICS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Science Experiments", category: "ACADEMICS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Science Club", category: "ACADEMICS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Creative Writing (Stories & Poems)", category: "ACADEMICS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Essay Writing and Journalism", category: "ACADEMICS", levels: JHS_SHS, regions: "ALL" },
  { text: "Learning Ghanaian Languages", category: "ACADEMICS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "French Club", category: "ACADEMICS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "National Science and Math Quiz (NSMQ) Prep", category: "ACADEMICS", levels: ["SHS"], regions: "ALL" },
  { text: "Civic Education and History Club", category: "ACADEMICS", levels: JHS_SHS, regions: "ALL" },
  { text: "Moral and Values Education", category: "ACADEMICS", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Quran Recitation and Memorization", category: "ACADEMICS", levels: ALL_LEVELS, schoolTypes: ["ISLAMIC"], regions: "ALL" },
  { text: "Islamic Studies Club", category: "ACADEMICS", levels: PRIMARY_PLUS, schoolTypes: ["ISLAMIC"], regions: "ALL" },

  // --- UNIVERSAL ARTS & CRAFTS ---
  { text: "Drawing and Coloring", category: "ARTS", levels: KG_PRIMARY, regions: "ALL" },
  { text: "Drawing and Sketching", category: "ARTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Painting and Poster Design", category: "ARTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Paper Crafts and Origami", category: "ARTS", levels: KG_PRIMARY, regions: "ALL" },
  { text: "Building Blocks and Puzzles", category: "ARTS", levels: ["KG"], regions: "ALL" },
  { text: "Calligraphy and Neat Penmanship", category: "ARTS", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Photography and School Media", category: "ARTS", levels: JHS_SHS, regions: "ALL" },

  // --- UNIVERSAL LEADERSHIP & UNIFORMED CLUBS ---
  { text: "Classroom Helper Duties", category: "LEADERSHIP", levels: KG_PRIMARY, regions: "ALL" },
  { text: "School Cadet Corps", category: "LEADERSHIP", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Red Cross Society", category: "LEADERSHIP", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Boys Scout / Girl Guides", category: "LEADERSHIP", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Girls' / Boys' Brigade", category: "LEADERSHIP", levels: PRIMARY_PLUS, schoolTypes: ["STANDARD", "PRIVATE"], regions: "ALL" },
  { text: "Scripture Union (SU)", category: "LEADERSHIP", levels: JHS_SHS, schoolTypes: ["STANDARD", "PRIVATE"], regions: "ALL" },
  { text: "Catholic Students Union (CASU)", category: "LEADERSHIP", levels: JHS_SHS, schoolTypes: ["STANDARD", "PRIVATE"], regions: "ALL" },
  { text: "Ghana Muslim Students Association (GMSA)", category: "LEADERSHIP", levels: JHS_SHS, schoolTypes: ["ISLAMIC"], regions: "ALL" },
  { text: "Library and Reading Prefect Duties", category: "LEADERSHIP", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Peer Mentoring and Counseling", category: "LEADERSHIP", levels: JHS_SHS, regions: "ALL" },

  // --- UNIVERSAL NATURE & ENVIRONMENT ---
  { text: "School Gardening", category: "NATURE", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Environmental Club", category: "NATURE", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Tree Planting and Nature Care", category: "NATURE", levels: ALL_LEVELS, regions: "ALL" },
  { text: "Recycling and Creative Upcycling", category: "NATURE", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Agricultural Science Club", category: "NATURE", levels: JHS_SHS, regions: "ALL" },

  // --- UNIVERSAL VOCATIONAL & TECHNICAL ---
  { text: "Beading and Craft Design", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Sewing and Needlework", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Baking and Culinary Arts", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Woodwork and Technical Drawing", category: "VOCATIONAL", levels: JHS_SHS, regions: "ALL" },
  { text: "Fabric Tie and Dye (Batik)", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Entrepreneurship Club", category: "VOCATIONAL", levels: JHS_SHS, regions: "ALL" },

  // --- UNIVERSAL DIGITAL & STEM ---
  { text: "Computing and Typing Practice", category: "DIGITAL", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Coding and Programming", category: "DIGITAL", levels: JHS_SHS, regions: "ALL" },
  { text: "Robotics Club", category: "DIGITAL", levels: PRIMARY_PLUS, regions: "ALL" },
  { text: "Graphic Design and Presentations", category: "DIGITAL", levels: JHS_SHS, regions: "ALL" },

  // --- REGION 1: GREATER ACCRA ---
  { text: "Kpanlogo Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["GREATER_ACCRA"] },
  { text: "Gome Drumming and Percussion", category: "CULTURE", levels: PRIMARY_PLUS, regions: ["GREATER_ACCRA"] },
  { text: "Ga-Dangme Storytelling and Folklore", category: "CULTURE", levels: ALL_LEVELS, regions: ["GREATER_ACCRA"] },
  { text: "Swimming and Coastal Sports", category: "SPORTS", levels: PRIMARY_PLUS, regions: ["GREATER_ACCRA"] },

  // --- REGION 2: ASHANTI ---
  { text: "Adowa Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["ASHANTI"] },
  { text: "Kete and Fontomfrom Drumming", category: "CULTURE", levels: PRIMARY_PLUS, regions: ["ASHANTI"] },
  { text: "Designing Kente Patterns", category: "ARTS", levels: ALL_LEVELS, regions: ["ASHANTI"] },
  { text: "Adinkra Symbol and Fabric Art", category: "ARTS", levels: PRIMARY_PLUS, regions: ["ASHANTI"] },

  // --- REGION 3: CENTRAL ---
  { text: "Apatampa Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["CENTRAL"] },
  { text: "Asafo Drumming and Folk Songs", category: "CULTURE", levels: PRIMARY_PLUS, regions: ["CENTRAL"] },
  { text: "Fante Storytelling and Drama", category: "CULTURE", levels: ALL_LEVELS, regions: ["CENTRAL"] },
  { text: "Coastal Heritage and Shell Crafts", category: "NATURE", levels: PRIMARY_PLUS, regions: ["CENTRAL"] },

  // --- REGION 4: WESTERN ---
  { text: "Kundum Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["WESTERN"] },
  { text: "Ahanta and Nzema Traditional Drumming", category: "CULTURE", levels: PRIMARY_PLUS, regions: ["WESTERN"] },
  { text: "Coastal Shell and Craft Art", category: "ARTS", levels: ALL_LEVELS, regions: ["WESTERN"] },
  { text: "Maritime and Beach Conservation Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["WESTERN"] },

  // --- REGION 5: WESTERN NORTH ---
  { text: "Sefwi Traditional Drumming and Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["WESTERN_NORTH"] },
  { text: "Agro-Forestry and Cocoa Science Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["WESTERN_NORTH"] },
  { text: "Wood Carving and Traditional Crafts", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: ["WESTERN_NORTH"] },
  { text: "Basketry and Cane Weaving", category: "VOCATIONAL", levels: ALL_LEVELS, regions: ["WESTERN_NORTH"] },

  // --- REGION 6: EASTERN ---
  { text: "Krobo Bead Making and Jewelry Design", category: "VOCATIONAL", levels: ALL_LEVELS, regions: ["EASTERN"] },
  { text: "Odwira and Adowa Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["EASTERN"] },
  { text: "Botanical and Mountain Nature Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["EASTERN"] },
  { text: "Wood Carving and Sculpture Art", category: "ARTS", levels: PRIMARY_PLUS, regions: ["EASTERN"] },

  // --- REGION 7: VOLTA ---
  { text: "Agbadza Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["VOLTA"] },
  { text: "Borborbor Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["VOLTA"] },
  { text: "Ewe Kente (Agbamevor) Pattern Design", category: "ARTS", levels: PRIMARY_PLUS, regions: ["VOLTA"] },
  { text: "Pottery and Lagoon Conservation Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["VOLTA"] },

  // --- REGION 8: OTI ---
  { text: "Borborbor and Guan Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["OTI"] },
  { text: "Volta Lake Nature and Environment Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["OTI"] },
  { text: "Traditional Basketry and Mat Weaving", category: "VOCATIONAL", levels: ALL_LEVELS, regions: ["OTI"] },
  { text: "Crop Science and School Farming Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["OTI"] },

  // --- REGION 9: BONO ---
  { text: "Bono Adowa and Akom Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["BONO"] },
  { text: "Bono Drumming and Oral Storytelling", category: "CULTURE", levels: ALL_LEVELS, regions: ["BONO"] },
  { text: "Cashew and Agro-Science Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["BONO"] },
  { text: "Traditional Bead and Craft Art", category: "ARTS", levels: PRIMARY_PLUS, regions: ["BONO"] },

  // --- REGION 10: BONO EAST ---
  { text: "Apoo Cultural Drumming and Folk Songs", category: "CULTURE", levels: ALL_LEVELS, regions: ["BONO_EAST"] },
  { text: "Kintampo Eco-Tourism and Nature Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["BONO_EAST"] },
  { text: "Calabash and Pottery Decoration", category: "ARTS", levels: ALL_LEVELS, regions: ["BONO_EAST"] },
  { text: "Yam and Agro-Science Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["BONO_EAST"] },

  // --- REGION 11: AHAFO ---
  { text: "Ahafo Adowa and Traditional Drumming", category: "CULTURE", levels: ALL_LEVELS, regions: ["AHAFO"] },
  { text: "Forest Conservation and Wildlife Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["AHAFO"] },
  { text: "Cocoa and Agro-Science Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["AHAFO"] },
  { text: "Woodwork and Traditional Craft Design", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: ["AHAFO"] },

  // --- REGION 12: NORTHERN ---
  { text: "Damba Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["NORTHERN"] },
  { text: "Bamaya Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["NORTHERN"] },
  { text: "Luna (Talking Drum) and Gonje Music", category: "CULTURE", levels: PRIMARY_PLUS, regions: ["NORTHERN"] },
  { text: "Smock (Fugu) Weaving and Embroidery", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: ["NORTHERN"] },
  { text: "Shea and Agro-Science Craft", category: "NATURE", levels: PRIMARY_PLUS, regions: ["NORTHERN"] },

  // --- REGION 13: SAVANNAH ---
  { text: "Gonja and Damba Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["SAVANNAH"] },
  { text: "Wildlife and Mole Eco-Conservation Club", category: "NATURE", levels: PRIMARY_PLUS, regions: ["SAVANNAH"] },
  { text: "Smock (Fugu) and Textile Weaving", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: ["SAVANNAH"] },
  { text: "Traditional Drumming and Praise Poetry", category: "CULTURE", levels: PRIMARY_PLUS, regions: ["SAVANNAH"] },

  // --- REGION 14: NORTH EAST ---
  { text: "Mamprugu Damba Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["NORTH_EAST"] },
  { text: "Takai Traditional Drumming and Dance", category: "CULTURE", levels: PRIMARY_PLUS, regions: ["NORTH_EAST"] },
  { text: "Smock (Fugu) and Leathercraft", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: ["NORTH_EAST"] },
  { text: "Calabash Art and Tree-Planting Club", category: "NATURE", levels: ALL_LEVELS, regions: ["NORTH_EAST"] },

  // --- REGION 15: UPPER EAST ---
  { text: "Nagla Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["UPPER_EAST"] },
  { text: "Bolga Basket and Straw Weaving", category: "VOCATIONAL", levels: ALL_LEVELS, regions: ["UPPER_EAST"] },
  { text: "Sirigu-Style Wall Motif and Clay Art", category: "ARTS", levels: ALL_LEVELS, regions: ["UPPER_EAST"] },
  { text: "Leathercraft and Traditional Flute Music", category: "CULTURE", levels: PRIMARY_PLUS, regions: ["UPPER_EAST"] },

  // --- REGION 16: UPPER WEST ---
  { text: "Bawa (Bawaa) Cultural Dance", category: "CULTURE", levels: ALL_LEVELS, regions: ["UPPER_WEST"] },
  { text: "Gyil (Xylophone) and Traditional Music", category: "CULTURE", levels: ALL_LEVELS, regions: ["UPPER_WEST"] },
  { text: "Traditional Pottery and Clay Molding", category: "ARTS", levels: ALL_LEVELS, regions: ["UPPER_WEST"] },
  { text: "Dagaaba Smock (Fugu) and Basketry Crafts", category: "VOCATIONAL", levels: PRIMARY_PLUS, regions: ["UPPER_WEST"] },
];

export const INTERESTS: readonly string[] = INTEREST_ENTRIES.map((entry) => entry.text);
