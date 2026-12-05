// NEW FILE 2026-12-04 (Anthony), for "Upload a resume" in pages/ResumeBuilder.jsx
// (search for "CHANGED 2026-12-04" there).
//
// resume-import.js turns a resume you already have (a PDF, a Word file, or a
// text file) into a resume for the Resume builder (pages/ResumeBuilder.jsx), so
// you can keep editing it there instead of typing it all in again.
// PDFs are read with pdf.js (the "pdfjs-dist" package, added to package.json
// for this). Word and text files need no package: the browser can read them.
//
// Everything happens in this browser. The file itself is never sent anywhere
// or saved: only the resume made from it is saved, the same way a resume you
// type is (resume-storage.js). No AI reads it either (the Data Policy promises
// that no AI sees your resume), so this file sorts the words itself, with the
// rules below.
//
// It works in two steps:
//   1. Read the file into lines of text (readPdf, readDocx, readText). Each line is
//        { parts, size, x, bullet }
//        parts   the line's words, cut where there's a big gap (a tab, or the
//                wide space before dates pushed to the right edge), so
//                "Cashier ......... Jun 2024 – May 2025" is ["Cashier", "Jun 2024 – May 2025"]
//        size    how tall the letters are (PDFs only, else 0). The biggest
//                words at the top are usually your name
//        x       how far from the left edge the line starts (PDFs only, else
//                null). It tells a bullet point that wrapped onto a second
//                line apart from the next job's title
//        bullet  true if the line is a bullet point (its dot is taken off)
//   2. Sort the lines into the builder's boxes (resumeFromLines): find the
//      section headings ("Education", "Work Experience"...), then, under each
//      one, which lines start a new school or job, and which part is the
//      dates, the city, the job title...
// Step 2 is a good guess, not a perfect one: everyone lays out a resume a
// little differently. So the builder asks you to check every box afterward,
// and lists anything that didn't fit a box, so nothing goes missing without
// you knowing.

// The empty resume (for each entry's boxes), and how long each box and list
// can be, so a resume made from a file can always be saved (resume-storage.js)
import { blankResume, mostEntries, mostLetters } from './resume-storage.js';

// ---------- Limits ----------

// The biggest file it opens: 10 MB. A resume is usually far under 1 MB, and a
// huge file would make the browser slow while it's read
export const mostFileMegabytes = 10;
// The most pages of a PDF it reads. A resume is 1 or 2; a long CV may be more
const mostPages = 10;
// The most a Word file's words can take up once unpacked (20 MB). A Word file
// is packed small, like a .zip, and a broken (or tricky) one could unpack into
// gigabytes and freeze the browser
const mostWordBytes = 20 * 1024 * 1024;

// The kinds of files the file window offers (ResumeBuilder.jsx puts this on
// its file box): by ending, and by the type name browsers use for each
export const fileTypes = '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

// A problem with the file itself, in words the page can show as they are
export class UploadProblem extends Error {}

// ---------- The one the Resume builder calls ----------

// The file -> { resume, leftOut }
//   resume    a resume in the builder's shape, ready to save
//   leftOut   what didn't fit any box, as [{ heading, lines }], like
//             [{ heading: 'Summary', lines: ['Computer science student who...'] }]
// If the file can't be read, it throws an UploadProblem that says why
export async function resumeFromFile(file) {
    if (file.size > mostFileMegabytes * 1024 * 1024) {
        throw new UploadProblem('That file is bigger than ' + mostFileMegabytes + ' MB. A resume is usually much smaller, so try saving it again as a PDF.');
    }
    const kind = kindOf(file);
    if (kind === 'doc') {
        throw new UploadProblem("Older Word files (.doc) can't be read here. In Word, use Save As and pick Word Document (.docx) or PDF, then upload that.");
    }
    if (kind === null) {
        throw new UploadProblem("That kind of file can't be read here. Upload a PDF, a Word file (.docx), or a text file (.txt).");
    }

    let read;
    try {
        if (kind === 'pdf') read = await readPdf(file);
        else if (kind === 'docx') read = await readDocx(file);
        else read = { lines: readText(await file.text()), links: [] };
    } catch (error) {
        // Our own problems already say what to do
        if (error instanceof UploadProblem) throw error;
        // pdf.js says this when the PDF needs a password to open
        if (error?.name === 'PasswordException') {
            throw new UploadProblem('That PDF is locked with a password. Save a copy without the password, then upload that.');
        }
        // Anything else: the file is broken, or made in a way this can't read.
        // The details go to the browser's console (F12) for whoever fixes it
        console.error('reading the resume file failed:', error);
        throw new UploadProblem("Couldn't read that file. It may be damaged, or saved in a way this can't open. Try saving it again as a PDF or a Word file (.docx).");
    }

    const lines = tidyLines(read.lines);
    if (lines.length === 0) {
        throw new UploadProblem(kind === 'pdf'
            ? 'That PDF has no words in it to read. It may be a scanned picture of a resume. Upload the Word or Google Docs file it was made from instead.'
            : 'That file has no words in it.');
    }
    return resumeFromLines(lines, read.links);
}

// Which kind of file it is: 'pdf', 'docx', 'doc' (older Word), 'text', or null.
// By its ending (.pdf), or the type name the browser gives it (some phones
// leave the ending off)
function kindOf(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
    if (name.endsWith('.docx') || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
    if (name.endsWith('.doc') || file.type === 'application/msword') return 'doc';
    if (name.endsWith('.txt') || file.type === 'text/plain') return 'text';
    return null;
}

// ---------- Step 1: the file -> lines ----------

// Tidies one piece of text: odd letters made plain (the "ﬁ" some PDFs use for
// "fi" becomes two letters, a no-break space becomes a space: that's what
// "NFKC" does), invisible marks taken out, and spaces squeezed to one
function tidyText(text) {
    return String(text)
        .normalize('NFKC')
        .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// The dots resumes use for bullet points, and the "private" letters (\uE000 to
// \uF8FF) that Word's Symbol and Wingdings fonts often turn into in a PDF
const bulletDot = /^[•●○◦▪▫■□‣⁃∙·◆◇❖➢➤►▸▶✓✔\uE000-\uF8FF]\s*/u;
// A dash or star is only a bullet with a space after it ("- Built...", not "-5%")
const bulletDash = /^[-–—*]\s+/;
// Letters a bullet can turn into in a PDF made by Word ("o", and "§" for its
// square). They only count when they stand alone, before a gap
const bulletLetters = ['o', '§', 'Ø', 'ü', '-', '–', '—', '*'];

// Makes one line ({ parts, size, x, bullet }) from its parts, taking off the
// bullet dot if it starts with one
function makeLine(rawParts, size = 0, x = null) {
    const parts = rawParts.map(tidyText).filter((part) => part !== '');
    let bullet = false;
    if (parts.length > 1 && bulletLetters.includes(parts[0])) {
        parts.shift();
        bullet = true;
    } else if (parts.length > 0) {
        const dot = parts[0].match(bulletDot) || parts[0].match(bulletDash);
        if (dot) {
            bullet = true;
            parts[0] = parts[0].slice(dot[0].length).trim();
            if (parts[0] === '') parts.shift();
        }
    }
    return { parts: parts, size: size, x: x, bullet: bullet };
}

// Cleans up the lines from any kind of file: empty lines and page numbers
// ("2", "Page 2 of 3") go, and a bullet dot that ended up on a line of its own
// is given to the line after it (PDFs sometimes put the dot a bit higher up)
function tidyLines(lines) {
    const tidy = [];
    let dotWaiting = false;
    for (const line of lines) {
        if (line.parts.length === 0) {
            if (line.bullet) dotWaiting = true;
            continue;
        }
        if (line.parts.length === 1 && /^(page\s*)?\d{1,2}(\s*(of|\/)\s*\d{1,2})?$/i.test(line.parts[0])) continue;
        tidy.push(dotWaiting ? { ...line, bullet: true } : line);
        dotWaiting = false;
    }
    return tidy;
}

// ----- Text files (.txt) -----

// One line of the file is one line. A tab, or 3 or more spaces in a row, is a
// big gap (that's how dates get pushed right in a text file)
function readText(text) {
    return text.split(/\r\n|\r|\n/).map((row) => makeLine(row.split(/\t+| {3,}/)));
}

// ----- PDFs -----

// Reads a PDF with pdf.js, Mozilla's PDF reader (the one inside Firefox).
// Gives back { lines, links }: links are the web addresses of the PDF's links
// (a "LinkedIn" you can click often hides its address from the words)
async function readPdf(file) {
    // pdf.js is big (about 2 MB), so it's only downloaded now, the first time
    // someone uploads a PDF: no other page gets slower because of it. The
    // "legacy" copy also works on older browsers (school Chromebooks, older iPhones).
    // If the download fails (no internet), the message says so
    let pdfjs;
    let worker;
    try {
        pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        // pdf.js does the slow part in a "worker": a helper that runs beside the
        // page, so the page doesn't freeze while it reads. "?url" asks Vite for
        // the worker file's web address instead of its code
        worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
    } catch {
        throw new UploadProblem("Couldn't load the PDF reader. Check your internet connection and try again.");
    }
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

    const task = pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        // Never run code from inside the file, even in the ways pdf.js would
        // normally allow (safer, and the site's security rules block it anyway)
        isEvalSupported: false,
        // Only real errors in the console. pdf.js warns about fonts it would
        // need for DRAWING the pages, which reading the words doesn't need
        verbosity: pdfjs.VerbosityLevel.ERRORS,
    });
    try {
        const pdf = await task.promise;
        const lines = [];
        const links = [];
        for (let number = 1; number <= Math.min(pdf.numPages, mostPages); number++) {
            const page = await pdf.getPage(number);
            const content = await page.getTextContent();
            lines.push(...pdfLines(content.items));
            for (const note of await page.getAnnotations()) {
                if (note.subtype === 'Link' && typeof note.url === 'string') links.push(note.url);
            }
        }
        return { lines: lines, links: links };
    } finally {
        // Closes the file and stops the worker, so it doesn't keep using memory
        await task.destroy();
    }
}

// A PDF doesn't know about lines: it only says "put these letters at this
// spot". pdf.js gives back those pieces ("items"), each with its words and a
// "transform": 6 numbers, where [4] and [5] are the spot (x from the left, y
// from the BOTTOM) and [2], [3] give the letters' height. This puts pieces at
// about the same height together into lines, left to right, and starts a new
// part wherever there's a big gap
function pdfLines(items) {
    const pieces = [];
    for (const item of items) {
        // (some items only mark where a part of the page starts, with no words)
        if (typeof item.str !== 'string' || item.str.trim() === '') continue;
        const size = Math.hypot(item.transform[2], item.transform[3]) || item.height || 10;
        const text = item.str.normalize('NFKC');
        pieces.push({
            text: text,
            x: item.transform[4],
            y: item.transform[5],
            // A few PDFs leave out how wide the words are: guess half a letter's
            // height per letter, so the gap after them isn't mistaken for a big one
            width: item.width || text.length * size * 0.5,
            size: size,
        });
    }

    // Top of the page first (y counts up from the bottom), then left to right
    pieces.sort((one, two) => two.y - one.y || one.x - two.x);
    const rows = [];
    for (const piece of pieces) {
        const row = rows[rows.length - 1];
        // The same line if it sits at about the same height: less than half a
        // letter apart (a small bullet dot sits a little higher than the words)
        if (row && Math.abs(row.y - piece.y) < Math.max(row.size, piece.size) * 0.5) {
            row.pieces.push(piece);
            row.size = Math.max(row.size, piece.size);
        } else {
            rows.push({ y: piece.y, size: piece.size, pieces: [piece] });
        }
    }

    return rows.map((row) => {
        row.pieces.sort((one, two) => one.x - two.x);
        const parts = [''];
        // where the words so far end, to measure the gap before the next ones
        let end = null;
        for (const piece of row.pieces) {
            if (end !== null) {
                const gap = piece.x - end;
                // more than 1.5 letters of space: a big gap, so a new part.
                // A smaller one is the space between two words
                if (gap > row.size * 1.5) parts.push('');
                else if (gap > row.size * 0.15) parts[parts.length - 1] += ' ';
            }
            parts[parts.length - 1] += piece.text;
            end = Math.max(end ?? piece.x, piece.x + piece.width);
        }
        return makeLine(parts, row.size, row.pieces[0].x);
    });
}

// ----- Word files (.docx) -----
// A .docx file is really a .zip file: a folder of files packed into one. The
// words are in word/document.xml, written in XML (tags, a bit like HTML), and
// the web addresses of its links are in word/_rels/document.xml.rels.
// Browsers can unpack .zip files on their own (DecompressionStream) and read
// XML (DOMParser), so no extra code library is needed for Word files.

// The names XML uses for Word's own tags, and for the "copy for older
// programs" that repeats some words (it's skipped, so nothing shows twice)
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

async function readDocx(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const files = zipContents(bytes);
    const main = files.get('word/document.xml');
    if (!main) throw new UploadProblem("That doesn't look like a Word file. Try saving it again as a Word Document (.docx) or a PDF.");
    const page = parseXml(await unpack(bytes, main));
    const body = page.getElementsByTagNameNS(W, 'body')[0];
    const lines = body ? blockLines(body) : [];

    // The links' web addresses (only ones to other websites: "External")
    const links = [];
    const linkList = files.get('word/_rels/document.xml.rels');
    if (linkList) {
        const list = parseXml(await unpack(bytes, linkList));
        for (const link of Array.from(list.getElementsByTagName('Relationship'))) {
            if (link.getAttribute('TargetMode') === 'External' && /\/hyperlink$/.test(link.getAttribute('Type') || '')) {
                links.push(link.getAttribute('Target'));
            }
        }
    }
    return { lines: lines, links: links };
}

// Finds the files packed inside a .zip. The list of them is at the very end
// (the "central directory"), found by its signature, the number 0x06054b50.
// Gives back a Map: file name -> { method, packedSize, start }.
// (The numbers like +10 and +46 are where each fact sits, from the .zip rules.
// A broken file makes DataView read past the end, which throws, and
// resumeFromFile turns that into "Couldn't read that file")
function zipContents(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = -1;
    for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at--) {
        if (view.getUint32(at, true) === 0x06054b50) {
            end = at;
            break;
        }
    }
    if (end < 0) throw new Error('not a .zip file');
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const files = new Map();
    for (let place = 0; place < count; place++) {
        if (view.getUint32(at, true) !== 0x02014b50) throw new Error('broken .zip list');
        const nameLength = view.getUint16(at + 28, true);
        const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
        files.set(name, {
            method: view.getUint16(at + 10, true),
            packedSize: view.getUint32(at + 20, true),
            start: view.getUint32(at + 42, true),
        });
        // on to the next one: past this one's name, extra facts, and comment
        at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return files;
}

// Unpacks one file from the .zip, as text. Method 0 is "stored as is", and 8
// is "deflate", the usual packing. It stops (and says so) past mostWordBytes
async function unpack(bytes, entry) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(entry.start, true) !== 0x04034b50) throw new Error('broken .zip file');
    const dataStart = entry.start + 30 + view.getUint16(entry.start + 26, true) + view.getUint16(entry.start + 28, true);
    const packed = bytes.subarray(dataStart, dataStart + entry.packedSize);
    if (entry.method === 0) return new TextDecoder().decode(packed);
    if (entry.method !== 8) throw new Error('unknown .zip packing: ' + entry.method);

    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > mostWordBytes) {
            await reader.cancel();
            throw new UploadProblem('That Word file has too much in it to read here. Try saving it as a PDF instead.');
        }
        chunks.push(value);
    }
    // Put the pieces back together into one
    const all = new Uint8Array(total);
    let place = 0;
    for (const chunk of chunks) {
        all.set(chunk, place);
        place += chunk.length;
    }
    return new TextDecoder().decode(all);
}

// Reads XML text into tags the code can walk through
function parseXml(text) {
    // Word never writes a DOCTYPE. One can make a browser copy the same words
    // over and over ("entities"), so a file that has one isn't read
    if (/<!DOCTYPE/i.test(text)) throw new Error('XML with a DOCTYPE');
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.getElementsByTagName('parsererror').length > 0) throw new Error('broken XML');
    return xml;
}

// The tags right inside a tag (skipping the text and spaces between them)
function childTags(node) {
    return Array.from(node.childNodes).filter((child) => child.nodeType === 1);
}

// Is this one of Word's tags, with this name? ("p" is a paragraph)
function isWord(tag, name) {
    return tag.namespaceURI === W && tag.localName === name;
}

// The lines in part of the file (the whole page, or one table cell), in order.
// w:p is a paragraph and w:tbl a table. Anything else (a box Word groups some
// paragraphs in) is looked inside
function blockLines(parent) {
    const lines = [];
    for (const child of childTags(parent)) {
        if (isWord(child, 'p')) lines.push(...paragraphLines(child));
        else if (isWord(child, 'tbl')) lines.push(...tableLines(child));
        else if (!(child.namespaceURI === MC && child.localName === 'Fallback')) lines.push(...blockLines(child));
    }
    return lines;
}

// One paragraph's lines. Inside it, the words are in w:t tags; w:tab is a tab
// (a big gap: a new part) and w:br a line break. A paragraph in one of Word's
// own bullet lists has a w:numPr in its settings (w:pPr)
function paragraphLines(paragraph) {
    const settings = childTags(paragraph).find((child) => isWord(child, 'pPr'));
    const listed = settings ? settings.getElementsByTagNameNS(W, 'numPr').length > 0 : false;
    const lines = [];
    // text boxes inside this paragraph: their words become lines after it
    const boxes = [];
    let parts = [''];
    function endLine() {
        lines.push(makeLine(parts));
        parts = [''];
    }
    function walk(node) {
        for (const child of childTags(node)) {
            if (child.namespaceURI === W) {
                const name = child.localName;
                if (name === 't') parts[parts.length - 1] += child.textContent;
                else if (name === 'tab') parts.push('');
                // A line break in a bullet point is still the same bullet point
                else if (name === 'br' || name === 'cr') {
                    if (listed) parts[parts.length - 1] += ' ';
                    else endLine();
                }
                else if (name === 'noBreakHyphen') parts[parts.length - 1] += '-';
                else if (name === 'txbxContent') boxes.push(...blockLines(child));
                // Settings, deleted words (tracked changes), and the hidden code
                // behind fields have no words to show. Everything else is looked inside
                else if (!['pPr', 'rPr', 'del', 'moveFrom', 'delText', 'instrText'].includes(name)) walk(child);
            } else if (!(child.namespaceURI === MC && child.localName === 'Fallback')) {
                // pictures, links, and the like: their words (if any) are inside
                walk(child);
            }
        }
    }
    walk(paragraph);
    endLine();
    if (listed) lines[0].bullet = true;
    return [...lines, ...boxes];
}

// A table. Word resumes often use one to push the dates to the right: a row
// with "Cashier" in one cell and "Jun 2024 – May 2025" in the next. So each
// row's cells are put side by side, line by line, like a PDF's line with a
// big gap. A table used for two whole columns (lots of lines, or bullet points
// in a cell) goes one cell after another instead
function tableLines(table) {
    const lines = [];
    for (const row of childTags(table).filter((child) => isWord(child, 'tr'))) {
        const cells = childTags(row)
            .filter((child) => isWord(child, 'tc'))
            .map((cell) => blockLines(cell).filter((line) => line.parts.length > 0 || line.bullet));
        const sideBySide = cells.every((cell) => cell.length <= 3 && cell.every((line) => !line.bullet));
        if (!sideBySide) {
            for (const cell of cells) lines.push(...cell);
            continue;
        }
        const tallest = Math.max(0, ...cells.map((cell) => cell.length));
        for (let place = 0; place < tallest; place++) {
            lines.push(makeLine(cells.flatMap((cell) => (cell[place] ? cell[place].parts : []))));
        }
    }
    return lines;
}

// ---------- Step 2: lines -> the builder's boxes ----------

// ----- Section headings -----
// The headings it knows, for each kind of section. They're compared without
// capital letters or punctuation, and with "&" as "and", so "WORK EXPERIENCE",
// "Work Experience:", and "Skills & Interests" are all found
const headings = {
    education: [
        'education', 'academic background', 'academics', 'educational background', 'education and training',
        'education and certifications', 'academic history',
    ],
    // Leadership, volunteering, and activities are laid out like jobs
    // (a title, a place, dates, bullet points), so they go under Experience
    experience: [
        'experience', 'work experience', 'professional experience', 'relevant experience', 'employment',
        'employment history', 'work history', 'internships', 'internship experience', 'research experience',
        'research', 'leadership', 'leadership experience', 'leadership and involvement', 'leadership and activities',
        'involvement', 'campus involvement', 'activities', 'extracurricular activities', 'extracurriculars',
        'volunteer experience', 'volunteering', 'volunteer work', 'community service', 'community involvement',
        'teaching experience', 'work and leadership experience', 'other experience', 'additional experience',
    ],
    projects: [
        'projects', 'personal projects', 'academic projects', 'technical projects', 'selected projects',
        'relevant projects', 'side projects', 'project experience', 'class projects', 'school projects',
    ],
    skills: [
        'skills', 'technical skills', 'skills and interests', 'core skills', 'key skills', 'technologies',
        'technical proficiencies', 'computer skills', 'skills and certifications', 'skills and abilities',
        'languages and technologies', 'competencies', 'core competencies', 'programming languages',
        'tools and technologies', 'technical skills and interests', 'skill set', 'relevant skills',
    ],
    // These become one Skills line each, named after the heading
    // ("Certifications: CPR, First Aid"), since the builder has no section for them
    skillLine: [
        'certifications', 'certificates', 'licenses and certifications', 'certifications and licenses', 'awards',
        'honors', 'honors and awards', 'awards and honors', 'achievements', 'accomplishments', 'relevant coursework',
        'coursework', 'courses', 'interests', 'hobbies', 'hobbies and interests', 'languages', 'spoken languages',
        'publications', 'clubs', 'memberships', 'affiliations', 'organizations',
    ],
    // These have no place on the builder's resume, so they're listed as left out
    leftOut: [
        'summary', 'professional summary', 'objective', 'career objective', 'profile', 'about', 'about me',
        'personal statement', 'references', 'personal profile', 'career summary', 'summary of qualifications',
        'qualifications', 'highlights',
    ],
};

// A heading's words, made easy to compare: "Skills & Interests:" -> "skills and interests"
function headingKey(text) {
    return text
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/&/g, ' and ')
        .replace(/[^a-z ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

// Every heading's key -> its kind. Also without spaces, for PDFs with spread-out
// letters ("E D U C A T I O N")
const headingKinds = new Map();
for (const [kind, names] of Object.entries(headings)) {
    for (const name of names) {
        headingKinds.set(name, kind);
        headingKinds.set(name.replace(/ /g, ''), kind);
    }
}

// The kind of section a line is the heading of, or null if it isn't a heading.
// A heading is a short line on its own (no bullet, no big gap)
function headingOf(line) {
    if (line.bullet || line.parts.length !== 1 || line.parts[0].length > 50) return null;
    const key = headingKey(line.parts[0]);
    return headingKinds.get(key) ?? headingKinds.get(key.replace(/ /g, '')) ?? null;
}

// A heading as you'd write it: "WORK EXPERIENCE:" -> "Work Experience"
function niceHeading(text) {
    const words = text.replace(/[:\s]+$/, '');
    if (words !== words.toUpperCase()) return words;
    return words.toLowerCase().replace(/(^|\s)(\p{L})/gu, (all, space, letter) => space + letter.toUpperCase());
}

// One line as plain text, for the "didn't fit" list: its parts with " | "
// between them, and a dot in front of bullet points
function lineText(line) {
    return (line.bullet ? '• ' : '') + line.parts.join(' | ');
}

// ----- Dates -----
// Dates on resumes look like "Jun 2025 – Present", "Aug. 2018 - May 2021",
// "2024–2028", "Summer 2025", "06/2024 to 08/2024", "Expected May 2030", or
// "Class of 2026". These patterns ("regular expressions") find them.
// "?:" only groups words together, and "\\d{4}" means 4 digits
const monthWord = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const seasonWord = '(?:spring|summer|fall|autumn|winter)';
const fullYear = '(?:19|20)\\d{2}';
// one date: "May 2024", "May '24", "2024", or "05/2024"
const oneDate = `(?:(?:${monthWord}|${seasonWord})\\s*,?\\s*(?:${fullYear}|'\\d{2})|${fullYear}|\\d{1,2}\\/(?:${fullYear}|\\d{2}))`;
// the end of a range can also be "Present"
const endDate = `(?:${oneDate}|present|current|now|ongoing|today)`;
const dateRange = `(?:(?:expected|anticipated|graduat\\w*|class of|since|starting|from)\\s*:?\\s*)*${oneDate}(?:\\s*(?:-+|–|—|to|until|through|thru)\\s*${endDate})?(?:\\s*\\(?(?:expected|anticipated)\\)?)?`;
// a part that's only dates (the right side of a line, usually)
const wholeDates = new RegExp(`^\\(?${dateRange}\\)?$`, 'i');
// dates at the end of a part: "Cashier, Harbor Street Bakery (Jun 2024 – May 2025)"
const endingDates = new RegExp(`[\\s,(|–—-]+\\(?(${dateRange})\\)?$`, 'i');

function hasDates(part) {
    return wholeDates.test(part) || endingDates.test(part);
}

// Takes the dates out of an entry's top lines. Gives back { dates, parts }:
// the dates (or '' if there are none), and all the other parts, in order
function takeDates(head) {
    const parts = head.flatMap((line) => line.parts);
    const whole = parts.findIndex((part) => wholeDates.test(part));
    if (whole >= 0) {
        return { dates: parts[whole].replace(/^\(|\)$/g, ''), parts: parts.filter((part, place) => place !== whole) };
    }
    for (let place = 0; place < parts.length; place++) {
        const found = parts[place].match(endingDates);
        if (found) {
            const rest = parts[place].slice(0, found.index).trim();
            return { dates: found[1], parts: parts.map((part, other) => (other === place ? rest : part)).filter((part) => part !== '') };
        }
    }
    return { dates: '', parts: parts };
}

// ----- Places -----
// "Boston, MA", "New York, New York", "Toronto, ON", "London, United Kingdom",
// or "Remote". Each word of the city starts with a capital letter (\p{Lu})
const stateNames = 'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|Puerto Rico|District of Columbia';
const countryNames = 'USA|U\\.S\\.A\\.|US|U\\.S\\.|United States|Canada|UK|United Kingdom|England|Ireland|India|China|Japan|South Korea|Korea|Mexico|Brazil|Germany|France|Spain|Italy|Netherlands|Singapore|Australia|Remote';
const cityWords = "(?:\\p{Lu}[\\p{L}.'-]*\\s?){1,4}";
// after the comma: a 2-letter state ("MA"), a state, or a country
const region = `(?:[A-Z]{2}|${stateNames}|${countryNames})`;
const placePattern = new RegExp(`^${cityWords},\\s*${region}\\.?(?:\\s+\\d{5})?(?:\\s*\\((?:[Rr]emote|[Hh]ybrid|[Oo]n-?[Ss]ite)\\))?$`, 'u');
// a place at the end of a part: "Harbor Street Bakery, Quincy, MA"
const endingPlace = new RegExp(`,\\s*(${cityWords},\\s*${region})$`, 'u');

// (Not a written-out degree: "Computer Science, Mathematics" isn't a place.
// Short degrees don't count here, since "MA" is Massachusetts, and school
// words don't either, since "College Station, TX" is a city)
function isPlace(text) {
    if (/^(remote|hybrid|online|virtual)$/i.test(text)) return true;
    return placePattern.test(text) && !degreeLong.test(text);
}

// Takes a place off the end of one of the pieces, if one has it. Gives back
// the place, or '' if none does
function takeEndingPlace(pieces) {
    for (let place = 0; place < pieces.length; place++) {
        const found = pieces[place].match(endingPlace);
        if (found) {
            pieces[place] = pieces[place].slice(0, found.index).trim();
            return found[1];
        }
    }
    return '';
}

// ----- Words that say what a piece is -----
const schoolWords = /universit|college|school|institute|academy|polytechnic|conservatory/i;
// Degrees, written out ("Bachelor of Science"), or short ("B.S."). The short
// ones only count in capital letters (no "i" at the end), so the word "as"
// isn't taken for "A.S."
const degreeLong = /\b(bachelor|master|associate|doctor|diploma|degree|major|minor|concentration|candidate|certificate)/i;
const degreeShort = /\b(B\.?S\.?|B\.?A\.?|B\.?Sc\.?|M\.?S\.?|M\.?A\.?|MBA|M\.?Eng\.?|B\.?Eng\.?|Ph\.?D\.?|A\.?A\.?|A\.?S\.?|GED)(?![\p{L}])/u;
// Job titles
const jobWords = /\b(intern|internship|co-?op|assistant|associate|engineer|developer|programmer|manager|analyst|lead|leader|coordinator|cashier|tutor|teacher|mentor|counsel+or|volunteer|researcher|president|treasurer|secretary|captain|member|director|specialist|consultant|designer|technician|server|host|hostess|barista|crew|cook|clerk|representative|officer|founder|co-founder|chair|fellow|scientist|instructor|lifeguard|coach|ambassador|editor|writer|organizer|aide|attendant|staff|worker|babysitter|nanny|caregiver|receptionist|administrator|operator|trainee|apprentice)\b/i;
// Places people work
const placeWords = /\b(inc|llc|ltd|corp|corporation|company|university|college|school|institute|academy|library|hospital|clinic|bank|labs?|laboratory|technologies|group|restaurant|cafe|café|bakery|store|market|shop|club|association|foundation|center|centre|department|agency|studio|church|camp|museum|government|systems|solutions|software|partners|services|county|district|ymca)\b/i;
// Web addresses: "linkedin.com/in/you", "https://github.com/you", "you.dev"
const linkPattern = /(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|me|app|co|edu|us|info|tech|ai|xyz|page|site|so|gg|sh|ly|tv)\b(?:\/[^\s,|()]*)?/i;
const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const phonePattern = /(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

function isDegree(text) {
    return degreeLong.test(text) || degreeShort.test(text);
}

function isLink(text) {
    const found = text.match(linkPattern);
    return found !== null && found[0].length === text.length;
}

// A web address as the builder shows it: "https://www.linkedin.com/in/you/" -> "linkedin.com/in/you"
function shortLink(address) {
    return address.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
}

// ----- Small helpers -----

// Takes the first piece that "test" says yes to out of the list, and gives it
// back (or null if none does). splice takes it out of the list
function take(pieces, test) {
    const place = pieces.findIndex(test);
    return place >= 0 ? pieces.splice(place, 1)[0] : null;
}

// Cuts parts into smaller pieces at " | ", " • ", and dashes with spaces
// around them, which resumes use between a title and a place
// ("Cashier | Harbor Street Bakery", "Study Buddy – Campus Hackathon")
function splitPieces(parts) {
    return parts
        .flatMap((part) => part.split(/\s*\|\s*|\s+[•·◆⋄]\s+|\s+[–—-]\s+/))
        .map(tidyText)
        .filter((piece) => piece !== '');
}

// Puts a sentence back together that was cut across two lines: the first one
// doesn't end like a sentence (. ! ?) and the next starts with a small letter
function joinBroken(list) {
    const joined = [];
    for (const text of list) {
        const last = joined.length - 1;
        if (last >= 0 && !/[.!?:;]$/.test(joined[last]) && /^[a-z]/.test(text)) joined[last] += ' ' + text;
        else joined.push(text);
    }
    return joined;
}

// ----- Name and contact details (the lines above the first heading) -----

// Which line has your name: one that looks like a name (letters, no @ or
// digits, at most 6 words), with the biggest letters (PDFs), or else the first.
// Gives back its place in the list, or -1
function nameLineOf(lines) {
    function looksLikeName(text) {
        return /\p{L}{2}/u.test(text) && !/[@\d/]/.test(text) && !linkPattern.test(text) && text.split(' ').length <= 6
            && !isPlace(text) && !/^(resume|résumé|curriculum vitae|cv)$/i.test(text);
    }
    let best = -1;
    lines.forEach((line, place) => {
        if (looksLikeName(line.parts[0]) && (best === -1 || line.size > lines[best].size)) best = place;
    });
    return best;
}

// Finds your name, email, phone, link, and city in the top lines.
// links: the file's own link addresses (a "LinkedIn" you can click).
// Gives back { contact, unused }: unused is anything up there that isn't one
// of those (a second link, a line about you), for the "didn't fit" list
function contactFrom(lines, links) {
    const contact = { ...blankResume.contact };
    const unused = [];
    const found = [];
    const nameAt = nameLineOf(lines);
    lines.forEach((line, place) => {
        let parts = line.parts;
        if (place === nameAt) {
            contact.name = parts[0];
            parts = parts.slice(1);
        }
        // "123-456-7890 | jake@example.com | linkedin.com/in/jake": one piece each
        for (const piece of parts.flatMap((part) => part.split(/\s*[|•·◆◇⋄∣]\s*/))) {
            let rest = piece;
            // The first email and phone number go in their boxes; a second one is "unused"
            for (const email of rest.match(emailPattern) ?? []) {
                if (!contact.email) contact.email = email;
                else unused.push(email);
                rest = rest.replace(email, ' ');
            }
            for (const phone of rest.match(phonePattern) ?? []) {
                if (!contact.phone) contact.phone = phone.trim();
                else unused.push(phone.trim());
                rest = rest.replace(phone, ' ');
            }
            let link;
            while ((link = rest.match(linkPattern)) !== null) {
                found.push(link[0]);
                rest = rest.replace(link[0], ' ');
            }
            // What's left, without labels ("Email:") and stray commas
            rest = rest
                .replace(/\b(e-?mail|phone|cell|mobile|tel|linkedin|github|website|portfolio|address|location|mailto)\s*:/gi, ' ')
                .replace(/^[\s,;:/-]+|[\s,;:/-]+$/g, '')
                .trim();
            // A word that only names a link ("LinkedIn" you click) isn't anything on its own
            if (rest === '' || /^(linkedin|github|portfolio|website|e-?mail|phone)$/i.test(rest)) continue;
            if (!contact.location && isPlace(rest)) contact.location = rest;
            else unused.push(rest);
        }
    });
    // The link box: a LinkedIn first, since that's what most resumes link to.
    // Any other link written on the resume is listed as unused, so it isn't lost.
    // From the file's hidden link addresses, only a LinkedIn or GitHub is used:
    // the others are usually a project's link, not yours
    const linkedIn = found.find((address) => /linkedin\.com/i.test(address));
    const chosen = linkedIn ?? found[0]
        ?? links.find((address) => /linkedin\.com/i.test(address))
        ?? links.find((address) => /github\.com/i.test(address));
    if (chosen) contact.link = shortLink(chosen);
    for (const address of found) {
        if (address !== chosen) unused.push(address);
    }
    return { contact: contact, unused: unused };
}

// ----- Entries (one school, job, or project each) -----

// Cuts a section's lines into entries: { head, bullets }. head is the entry's
// top lines (its title, place, and dates), and bullets its bullet points' words.
// A new entry starts at the first line that isn't a bullet point after some
// bullet points (unless that line is the end of a bullet point that wrapped)
function entriesOf(lines) {
    const entries = [];
    let entry = null;
    for (const line of lines) {
        if (line.bullet) {
            if (entry === null) {
                entry = { head: [], bullets: [] };
                entries.push(entry);
            }
            entry.bullets.push(line.parts.join(' '));
            continue;
        }
        if (entry !== null && entry.bullets.length > 0 && continuesBullet(line, entry)) {
            entry.bullets[entry.bullets.length - 1] += ' ' + line.parts.join(' ');
            continue;
        }
        if (entry === null || entry.bullets.length > 0) {
            entry = { head: [], bullets: [] };
            entries.push(entry);
        }
        entry.head.push(line);
    }
    return entries.flatMap(splitByDates);
}

// Is this line the rest of the bullet point above it (one that was too long
// for one line)? Never if it has dates or a big gap: those start something new.
// In a PDF: yes if it starts further right than the entry's title, the way a
// bullet point's words do. Otherwise: yes if it starts with a small letter, or
// the bullet point above stopped mid-sentence (on a comma, or "and")
function continuesBullet(line, entry) {
    if (line.parts.length > 1 || hasDates(line.parts[0])) return false;
    if (line.x !== null && entry.head.length > 0 && entry.head[0].x !== null) return line.x > entry.head[0].x + 3;
    const before = entry.bullets[entry.bullets.length - 1];
    return /^[a-z(]/.test(line.parts[0]) || /([,;&-]|\b(and|or|of|the|to|with|for|in|a|an|on|by))$/i.test(before);
}

// An entry with no bullet points can hold several schools or jobs in a row
// (two schools, each a name line and a degree-and-dates line). If its top lines
// have dates more than once, it's cut into one entry per dates, using where the
// dates sat in the first one (on its 1st line, or its 2nd...)
function splitByDates(entry) {
    const dated = [];
    entry.head.forEach((line, place) => {
        if (line.parts.some(hasDates)) dated.push(place);
    });
    if (dated.length < 2) return [entry];
    const offset = dated[0];
    const starts = [0];
    for (let place = 1; place < dated.length; place++) {
        starts.push(Math.max(starts[starts.length - 1] + 1, dated[place] - offset));
    }
    const pieces = starts.map((start, place) => ({ head: entry.head.slice(start, starts[place + 1] ?? entry.head.length), bullets: [] }));
    // The bullet points came after the last one's lines
    pieces[pieces.length - 1].bullets = entry.bullets;
    return pieces.filter((piece) => piece.head.length > 0 || piece.bullets.length > 0);
}

// One school: { school, location, degree, dates }. Schools have no bullet
// points in the builder, so anything else (a GPA, honors) goes after the
// degree, as long as it fits; what doesn't fit goes in "extra" (didn't fit)
function schoolFrom(entry, extra) {
    const { dates, parts } = takeDates(entry.head);
    const pieces = splitPieces(parts);
    const location = take(pieces, isPlace) ?? takeEndingPlace(pieces);
    const school = take(pieces, (piece) => schoolWords.test(piece)) ?? pieces.shift() ?? '';
    let degree = take(pieces, isDegree) ?? pieces.shift() ?? '';
    for (const more of joinBroken([...pieces, ...entry.bullets])) {
        const longer = degree ? degree + ', ' + more : more;
        if (longer.length <= mostLetters.education.degree) degree = longer;
        else extra.push(more);
    }
    return { school: school, location: location, degree: degree, dates: dates };
}

// One job: { role, organization, location, dates, bullets }. The job title is
// the piece with job-title words ("Assistant", "Intern"), the place the one with
// place words ("University", "Bakery"); if neither says, the title comes first
// (like Jake's Resume). Anything else on the top lines becomes a bullet point
function jobFrom(entry) {
    const { dates, parts } = takeDates(entry.head);
    const pieces = splitPieces(parts);
    const location = take(pieces, isPlace) ?? takeEndingPlace(pieces);
    // Both in one piece: "Cashier at Harbor Street Bakery", or "Cashier, Harbor Street Bakery"
    if (pieces.length === 1) {
        const both = pieces[0].match(/^(.+?)\s+(?:at|@)\s+(.+)$/i) || pieces[0].match(/^(.+?),\s+(.+)$/);
        if (both) pieces.splice(0, 1, both[1], both[2]);
    }
    let role = take(pieces, (piece) => jobWords.test(piece) && !placeWords.test(piece));
    let organization = take(pieces, (piece) => placeWords.test(piece) && !jobWords.test(piece));
    // Neither word list said: the title comes first, then the place. (This waits
    // until both have looked, so "Acme Software" / "Software Intern" still works:
    // the place is found by its words, and the title is what's left)
    if (role === null) role = pieces.shift() ?? '';
    if (organization === null) organization = pieces.shift() ?? '';
    return {
        role: role,
        organization: organization,
        location: location,
        dates: dates,
        bullets: joinBroken([...pieces, ...entry.bullets]).join('\n'),
    };
}

// One project: { name, context, dates, link, bullets }. "Gitlytics | Python,
// Flask" (Jake's Resume) is the name, then the context
function projectFrom(entry) {
    const { dates, parts } = takeDates(entry.head);
    const pieces = splitPieces(parts);
    const bullets = [...entry.bullets];
    // Its link: on the top lines, or a bullet point that's only a link
    const link = take(pieces, isLink) ?? take(bullets, isLink) ?? '';
    const name = pieces.shift() ?? '';
    const context = pieces.shift() ?? '';
    return {
        name: name,
        context: context,
        dates: dates,
        link: shortLink(link),
        bullets: joinBroken([...pieces, ...bullets]).join('\n'),
    };
}

// ----- Skills -----

// Skills lines: "Languages: Java, Python" is the kind "Languages" and its list.
// A line with a big gap and no colon ("Languages      Java, Python") is the same.
// "Python • Java • SQL" becomes "Python, Java, SQL" (the builder and My info
// split skills at commas). A line with no kind that comes right after one
// that ended on a comma (or that starts further right, in a PDF) is the rest
// of that one
function skillRowsFrom(lines) {
    const rows = [];
    for (const line of lines) {
        let label = '';
        let items;
        const text = line.parts.join(' ');
        const colon = text.indexOf(':');
        if (line.parts.length > 1 && !line.parts[0].includes(':') && line.parts[0].length <= 40) {
            label = line.parts[0];
            items = line.parts.slice(1).join(', ');
        } else if (colon > 0 && colon <= 40) {
            label = text.slice(0, colon).trim();
            items = text.slice(colon + 1).trim();
        } else {
            items = text;
        }
        items = commaList(items);
        const last = rows[rows.length - 1];
        const goesOn = last && label === '' && (/,$/.test(last.items) || /^[a-z]/.test(items)
            || (line.x !== null && last.x !== null && line.x > last.x + 3));
        if (goesOn) last.items = commaList(last.items + ' ' + items);
        else rows.push({ label: label, items: items, x: line.x });
    }
    return rows.map((row) => ({ label: row.label, items: row.items }));
}

// "Python • Java | SQL ," -> "Python, Java, SQL"
function commaList(text) {
    return text
        .replace(/\s*[•·|]\s*/g, ', ')
        .replace(/\s*,(\s*,)*\s*/g, ', ')
        .replace(/^,\s*/, '')
        .trim();
}

// A section like "Certifications" as one Skills line: "Certifications: CPR,
// First Aid". Gives back null if it's too long for one line (then the section
// is listed as left out instead, so none of it is cut off)
function skillLineFrom(section) {
    const items = commaList(section.lines.map((line) => line.parts.join(', ').replace(/[.;]$/, '')).join(', '));
    if (items.length > mostLetters.skills.items) return null;
    return { label: section.heading.slice(0, mostLetters.skills.label), items: items };
}

// ----- Putting it together -----

// The tidy lines -> { resume, leftOut } (see resumeFromFile at the top).
// links: the file's own link addresses
function resumeFromLines(lines, links) {
    // 1. Cut the lines into sections at each heading. The lines above the first
    //    heading are your name and contact details
    const top = [];
    const sections = [];
    for (const line of lines) {
        const kind = headingOf(line);
        if (kind) sections.push({ kind: kind, heading: niceHeading(line.parts[0]), lines: [] });
        else if (sections.length > 0) sections[sections.length - 1].lines.push(line);
        else top.push(line);
    }

    const leftOut = [];
    // 2. Name and contact details. With no headings at all, only the first few
    //    lines are looked at for them, and the rest is listed as left out
    const contactLines = sections.length > 0 ? top : top.slice(0, 6);
    const { contact, unused } = contactFrom(contactLines, links);
    if (sections.length === 0) {
        const rest = [...unused, ...top.slice(6).map(lineText)];
        if (rest.length > 0) leftOut.push({ heading: 'Everything else (no headings like Education or Experience were found, so it wasn\'t sorted)', lines: rest });
    } else if (unused.length > 0) {
        leftOut.push({ heading: 'Top of your resume', lines: unused });
    }

    // 3. Each section into its boxes
    const resume = { contact: contact, education: [], projects: [], experience: [], skills: [] };
    for (const section of sections) {
        if (section.lines.length === 0) continue;
        // lines in this section that didn't fit a box
        const extra = [];
        if (section.kind === 'education') {
            resume.education.push(...entriesOf(section.lines).map((entry) => schoolFrom(entry, extra)));
        } else if (section.kind === 'experience') {
            resume.experience.push(...entriesOf(section.lines).map(jobFrom));
        } else if (section.kind === 'projects') {
            resume.projects.push(...entriesOf(section.lines).map(projectFrom));
        } else if (section.kind === 'skills') {
            resume.skills.push(...skillRowsFrom(section.lines));
        } else if (section.kind === 'skillLine' && skillLineFrom(section) !== null) {
            resume.skills.push(skillLineFrom(section));
        } else {
            extra.push(...section.lines.map(lineText));
        }
        if (extra.length > 0) leftOut.push({ heading: section.heading, lines: extra });
    }

    return { resume: finished(resume, leftOut), leftOut: leftOut };
}

// The last step: every box is text no longer than the builder allows
// (mostLetters), each section has at most 30 entries (mostEntries; any more are
// listed as left out), and each entry gets an id. A section with nothing in it
// gets one empty entry, like a new resume, so the form shows boxes to fill in
function finished(resume, leftOut) {
    const done = { contact: {} };
    for (const key of Object.keys(blankResume.contact)) {
        done.contact[key] = resume.contact[key].slice(0, mostLetters.contact[key]);
    }
    const names = { education: 'Education', projects: 'Projects', experience: 'Experience', skills: 'Skills' };
    for (const list of ['education', 'projects', 'experience', 'skills']) {
        const boxes = Object.keys(mostLetters[list]);
        // entries with at least one box filled in
        const entries = resume[list].filter((entry) => boxes.some((key) => String(entry[key] ?? '').trim() !== ''));
        if (entries.length > mostEntries) {
            leftOut.push({
                heading: names[list] + ' (the builder keeps up to ' + mostEntries + ')',
                lines: entries.slice(mostEntries).map((entry) => boxes.map((key) => entry[key]).filter(Boolean).join(' | ')),
            });
        }
        done[list] = entries.slice(0, mostEntries).map((entry, place) => {
            const filled = { id: place + 1 };
            for (const key of boxes) filled[key] = String(entry[key] ?? '').slice(0, mostLetters[list][key]);
            return filled;
        });
        if (done[list].length === 0) done[list] = [{ ...blankResume[list][0] }];
    }
    return done;
}
