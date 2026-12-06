// What a job post says that matters most to a high schooler, read straight from the post (no AI):
//   grades   the grades it's for ("In 9th to 11th grade when you apply", "grades 9-12")
//   age      the youngest age it takes, when it says one ("must be 18 or older")
//   cost     what it costs to attend, for a program ("Costs $5,793", "Free")
// and which grade a high schooler is in, from the class year on their profile ("2028", "Class of
// 2028", "11th grade", "Junior"). Opportunities uses these for high schoolers' filters (grade,
// "Free or paid only") and "Can I apply?" lines (fit.ts checklistFor). Anything a post doesn't say
// is null, and a job is never hidden for something it doesn't say.

// ---------- grades ----------
const GRADE = '(6|7|8|9|10|11|12)';
const NTH = '(?:st|nd|rd|th)';
// "9th to 11th grade", "9-12th grade", "9th through 12th graders"
const GRADE_RANGE = new RegExp(`\\b${GRADE}${NTH}?\\s*(?:-|–|to|through)\\s*${GRADE}${NTH}?\\s*grad(?:es?|ers?)\\b`, 'gi');
// "grades 9-12", "grade 9 to 11"
const GRADES_WORD_FIRST = new RegExp(`\\bgrades?\\s*${GRADE}\\s*(?:-|–|to|through)\\s*${GRADE}\\b`, 'gi');
// "11th grade", "10th and 11th graders", "9th, 10th, or 11th grade"
const GRADE_LIST = new RegExp(`\\b((?:${GRADE}${NTH}\\s*(?:,\\s*|\\s+(?:and|or)\\s+|,\\s*(?:and|or)\\s+)?)+)grad(?:es?|ers?)\\b`, 'gi');

// The grades (6 to 12) a post says it's for, smallest first, or null if it doesn't say
export function gradesIn(text: string): number[] | null {
  const grades = new Set<number>();
  const range = (from: number, to: number) => {
    for (let g = Math.min(from, to); g <= Math.max(from, to); g++) grades.add(g);
  };
  for (const m of text.matchAll(GRADE_RANGE)) range(Number(m[1]), Number(m[2]));
  for (const m of text.matchAll(GRADES_WORD_FIRST)) range(Number(m[1]), Number(m[2]));
  for (const m of text.matchAll(GRADE_LIST)) for (const n of m[1]!.matchAll(/\d{1,2}/g)) grades.add(Number(n[0]));
  const kept = [...grades].filter((g) => g >= 6 && g <= 12).sort((a, b) => a - b);
  return kept.length > 0 ? kept : null;
}

// "9th grade", "9th to 11th grade", "9th, 10th, and 12th grade": grades in words
const nth = (g: number) => `${g}th`;
export function gradesInWords(grades: number[]): string {
  const sorted = [...grades].sort((a, b) => a - b);
  const together = sorted.every((g, i) => i === 0 || g === sorted[i - 1]! + 1);
  if (sorted.length === 1) return `${nth(sorted[0]!)} grade`;
  if (together) return `${nth(sorted[0]!)} to ${nth(sorted[sorted.length - 1]!)} grade`;
  if (sorted.length === 2) return `${nth(sorted[0]!)} and ${nth(sorted[1]!)} grade`;
  return `${sorted.slice(0, -1).map(nth).join(', ')}, and ${nth(sorted[sorted.length - 1]!)} grade`;
}

// ---------- age ----------
// "18 or older", "18 years of age or older", "18+", "age 18 and over", "at least 18 years old",
// "must be 18 to apply". The number has to be an age: "at least 18 hours a week" isn't one
const AGE_AFTER = '(?:\\s*(?:years?|yrs?)(?:\\s+(?:old|of age))?)?\\s*(?:or older|and older|and over|or over|\\+|to apply|by\\b|at the time|[.,;)]|$)';
const MINIMUM_AGE = [
  new RegExp(`\\b(?:at least|must be(?: at least)?|minimum age(?: of| is)?|ages?|aged)\\s*(1[4-9]|2[01])${AGE_AFTER}`, 'im'),
  new RegExp(`\\b(1[4-9]|2[01])\\s*(?:years?|yrs?)?(?:\\s+(?:old|of age))?\\s*(?:or older|and older|and over|or over|\\+)`, 'i'),
];
// The youngest age a post takes, when it says one (14 to 21), or null
export function minimumAge(text: string): number | null {
  let youngest: number | null = null;
  for (const pattern of MINIMUM_AGE) {
    const m = text.match(pattern);
    if (m) youngest = Math.max(youngest ?? 0, Number(m[1]));
  }
  return youngest;
}

// ---------- cost ----------
// What a program costs, from the pay line the pre-college list gives ("Costs $5,793 · need-based
// financial aid", "Free · a stipend"): 0 for free, the dollars for one that costs money, or null
// if it doesn't say (most jobs: they pay YOU, see "paid")
export function costOf(payText: string | null | undefined): number | null {
  if (typeof payText !== 'string') return null;
  if (/^\s*free\b/i.test(payText)) return 0;
  const m = payText.match(/\bcosts \$([\d,]+)/i);
  return m ? Number(m[1]!.replace(/,/g, '')) : null;
}

// ---------- what each job says, worked out once ----------
export type Facts = { grades: number[] | null; age: number | null; cost: number | null };
type PostFields = {
  title: string; description?: string | null; requirements?: string[] | null;
  pay_text?: unknown; eligible_years?: unknown; min_age?: unknown;
};

// Employer forms have grade checkboxes alongside college years. Use the
// checked grades before looking for grade words in the rest of the posting.
export function listedGrades(years: unknown): number[] | null {
  if (!Array.isArray(years)) return null;
  const grades = [...new Set(years.flatMap((year) =>
    typeof year === 'string' && /^grade-(9|10|11|12)$/.test(year) ? [Number(year.slice(6))] : [],
  ))].sort((a, b) => a - b);
  return grades.length ? grades : null;
}
// Kept per job (the job list is loaded once every few minutes, and every request asks about the
// same jobs). A WeakMap forgets a job once the list it was in is gone
const known = new WeakMap<object, Facts>();
export function factsOf(job: PostFields): Facts {
  let facts = known.get(job);
  if (!facts) {
    const text = [job.title, job.description ?? '', ...(job.requirements ?? []).filter((r) => typeof r === 'string')].join('\n');
    const age = typeof job.min_age === 'number' && Number.isInteger(job.min_age)
      && job.min_age >= 13 && job.min_age <= 21 ? job.min_age : minimumAge(text);
    facts = {
      grades: listedGrades(job.eligible_years) ?? gradesIn(text),
      age,
      cost: costOf(typeof job.pay_text === 'string' ? job.pay_text : null),
    };
    known.set(job, facts);
  }
  return facts;
}

// ---------- the student's grade ----------
// Which grade (6 to 12) a high schooler is in now, from the class year on their profile, or null.
// A class year is the year they finish high school: in the school year that ends in June 2027,
// the class of 2027 is in 12th grade, the class of 2028 in 11th. (July to December count as the
// school year that ends next June.) The box is free text, so "11th grade" and "Junior" work too
const GRADE_WORDS: Record<string, number> = { freshman: 9, sophomore: 10, junior: 11, senior: 12 };
export function gradeOf(classYear: string, now: Date = new Date()): number | null {
  const text = classYear.toLowerCase();
  const said = text.match(/\b(6|7|8|9|10|11|12)(?:st|nd|rd|th)?\s*grade\b/);
  if (said) return Number(said[1]);
  const word = text.match(/\b(freshman|sophomore|junior|senior)\b/);
  if (word) return GRADE_WORDS[word[1]!]!;
  const year = text.match(/\b(20\d\d)\b/);
  if (!year) return null;
  const schoolYearEnds = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
  const grade = 12 - (Number(year[1]) - schoolYearEnds);
  return grade >= 6 && grade <= 12 ? grade : null;
}
