// What the AI may tell us about a job post's requirements, checked against the post itself.
// ai-tags.ts asks the AI two things besides majors and skills (plan: AI experience and skills tags):
//   - years: the fewest years of WORK experience the post requires ("2+ years of experience")
//   - must:  the skills the post says are REQUIRED (not "preferred" or "a plus")
// The AI reads 10 posts at once, can make mistakes, and a post can try to talk it into saying
// things about the OTHER posts (security audit run-5). So nothing it says is kept unless the job's
// OWN post backs it up: a years number only if the post's own words say it (the AI copies the
// words, and they have to be there), and a must-have skill only if the post names it on a line
// that isn't about nice-to-haves. Anything else becomes "the post doesn't say" (null / none),
// and a job that "doesn't say" is never hidden or marked down for it.
// namesSkill: does a text name a skill, as a name (fit.ts, the "Can I apply?" checklist uses it too)
import { namesSkill } from './fit.js';

// The post's own words: its description and requirements (not the title or company name:
// "Swift Transportation" doesn't ask for Swift)
export type Post = { description: string | null; requirements: string[] | null };
export function postText(post: Post): string {
  return [post.description ?? '', ...(post.requirements ?? [])].join('\n');
}

// Sources whose "description" is only a line we wrote ("Listed on the SimplifyJobs internship
// list.") or nothing at all: the AI can't read requirements in a post that isn't there, so these
// are never asked about them (that saves most of the free AI requests: ai-tags.ts)
export const NO_POST_SOURCES = ['simplify', 'vanshb03', 'co0oper', 'speedyapply', 'smartrecruiters'];

// What the AI is sent from a post: at most MOST_EXCERPT letters. Requirements come first, then the
// description's lines that sound like requirements, then the rest from the top. (Just the start of
// the description used to be sent, and "Qualifications" are usually near the END of a post, so the
// AI never saw them)
const MOST_EXCERPT = 2500;
const SOUNDS_LIKE_REQUIREMENTS = /year|experience|requir|qualif|must|minimum|prefer|plus|bonus|skills?|knowledge|familiar|proficien/i;
export function excerptFor(post: Post): string {
  const requirements = (post.requirements ?? []).map((line) => line.trim()).filter(Boolean);
  const lines = (post.description ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  // each line once, in this order
  const ordered = [...new Set([...requirements, ...lines.filter((line) => SOUNDS_LIKE_REQUIREMENTS.test(line)), ...lines])];
  return ordered.join('\n').slice(0, MOST_EXCERPT).toWellFormed();
}

// Lower case, one kind of dash and quote mark, and single spaces, so the AI's copy of some words
// matches the post even if it wrote "–" for "-" or two spaces for one. New lines stay (see lineWith)
function plain(text: string): string {
  return text.toLowerCase().replace(/[‐‑‒–—−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}

// The line of the post that has these words in it (both made plain first), or null
function lineWith(text: string, words: string): string | null {
  const wanted = plain(words);
  if (wanted.length < 4) return null;
  return plain(text).split('\n').find((line) => line.includes(wanted)) ?? null;
}

// A line about nice-to-haves, or one where school can stand in for the experience
const NICE_TO_HAVE = /\b(prefer\w*|a plus|nice[- ]to[- ]have|bonus|ideally|desired|optional|helpful|an asset|or equivalent|in lieu|equivalent combination)\b/;
// Words that mean a number of years ISN'T years of work this job asks for: school ("2 years of
// college"), an age ("18 years or older"), or the company talking about itself ("we have 10 years
// of experience"). The years are thrown away then (null), which only ever shows MORE jobs
const NOT_WORK_YEARS = /\b(old|older|age|aged|degree|college|university|undergrad\w*|coursework|courses?|stud(?:y|ies|ying)|school|enrolled|remaining|graduat\w*|semesters?|class|program|founded|history|company|we|our|us)\b/;
// "N years", "N+ years", "N-M years", "N or more years", "N yrs", with N as a number or a word
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const N = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)';
const YEARS_PHRASE = new RegExp(`(?<![\\d.])${N}\\s*(?:\\+|plus)?\\s*(?:(?:-|to|or)\\s*${N}\\s*\\+?\\s*)?(?:or more\\s*)?(?:years?|yrs?)\\b`);
// "no experience required", "no prior experience needed", "experience not required"
const NO_EXPERIENCE = /\b(no (?:prior |previous |professional |work |formal )?experience (?:is )?(?:required|necessary|needed)|experience (?:is )?not (?:required|necessary|needed))\b/;
export const MOST_YEARS = 15;

// The AI's years and the words it copied, kept only if the post backs them up:
//   0  only if the post says no experience is needed
//   N  only if the copied words are really in one line of the post, say "N years" (the FIRST
//      number, so "1-3 years" is 1), and say "experience", on a line that isn't about nice-to-haves
//      or school, an age, or the company itself
// Anything else gives { years: null, quote: null }: "the post doesn't say"
export function checkYears(post: Post, years: number | null, quote: string | null): { years: number | null; quote: string | null } {
  const none = { years: null, quote: null };
  if (years === null || quote === null || !Number.isInteger(years) || years < 0 || years > MOST_YEARS) return none;
  const line = lineWith(postText(post), quote);
  if (line === null || NICE_TO_HAVE.test(line)) return none;
  const words = plain(quote);
  if (years === 0) return NO_EXPERIENCE.test(words) ? { years: 0, quote: quote.trim() } : none;
  // the copied words plus a few words around them in the post: "WE HAVE 10 years of experience"
  // and "MUST BE 18 years or older" are caught even if the AI only copied "10 years of experience"
  const at = line.indexOf(words);
  const around = line.slice(Math.max(0, at - 40), at + words.length + 20);
  const phrase = words.match(YEARS_PHRASE);
  if (!phrase || !/experien/.test(words) || NOT_WORK_YEARS.test(around)) return none;
  const first = phrase[1]!;
  const said = NUMBERS[first] ?? Number(first);
  return said === years ? { years: years, quote: quote.trim() } : none;
}

// A heading that starts a list of nice-to-haves, and one that starts a list of real requirements
const NICE_HEADING = /^(preferred|nice[- ]to[- ]have|bonus|pluses|desired|good to have)\b/;
const REQUIRED_HEADING = /^(required|requirements|minimum|basic|qualifications|what you('ll)? need|you have|must[- ]have)\b/;
export const MOST_MUST = 5;

// The AI's must-have skills, kept only if the post names each one (namesSkill: as a name, like
// "Excel", not "excel in a team") on a line that isn't about nice-to-haves (not on a "preferred"
// line, and not under a "Preferred qualifications" heading). Each once, at most MOST_MUST.
// A list longer than 10 means the AI copied the whole tech stack, so none of it counts
export function checkMustSkills(post: Post, must: string[]): string[] {
  if (must.length > 10) return [];
  // the post's lines, each marked: is it about nice-to-haves?
  let underNiceHeading = false;
  const lines = postText(post).split('\n').map((line) => {
    const low = plain(line);
    if (NICE_HEADING.test(low)) underNiceHeading = true;
    else if (REQUIRED_HEADING.test(low)) underNiceHeading = false;
    return { line, nice: underNiceHeading || NICE_TO_HAVE.test(low) };
  });
  const kept: string[] = [];
  for (const skill of must) {
    if (kept.length >= MOST_MUST) break;
    if (/\/\/|www\./i.test(skill) || kept.some((k) => k.toLowerCase() === skill.toLowerCase())) continue;
    if (lines.some(({ line, nice }) => !nice && namesSkill(line, skill))) kept.push(skill);
  }
  return kept;
}
