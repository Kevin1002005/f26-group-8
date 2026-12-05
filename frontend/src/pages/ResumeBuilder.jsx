// ResumeBuilder.jsx is the Resume builder (yoursite.com/resume).
// Type your details in the form on the left, and the resume on the right
// updates as you type. "Download PDF" saves it to your computer.
//   - Until you have a resume, it shows a made-up example (clearly labeled),
//     so you can see how a finished resume looks. The example can't be typed
//     in: "Start my resume" opens your own instead, with your profile's name,
//     city, school, and skills filled in. (Before, typing one
//     letter in the example saved ALL of it as yours, and its made-up school,
//     jobs, and skills then showed on your Profile and counted in Best fit.)
//   - "Start from scratch" empties the resume you're editing.
//   - "Upload a resume" reads a resume you already have (a PDF, a Word
//     file, or a text file) into a new one here, so you can keep editing
//     it (resume-import.js). The file is read in this browser and never sent
//     or saved. A note under its name asks you to check each box, and lists
//     anything that didn't fit one.
//   - You can keep up to 5 resumes (one for software jobs, one for
//     restaurant jobs...). The menu at the top picks which one you're
//     editing; "Copy this resume" and "New blank resume" make another.
//     "Your resumes" lists them all, each with a Delete button. Your
//     MAIN one is the one that matches My info, and the one Best fit reads.
//   - Everything saves to your account as you type, so it's there on any
//     device. It's kept in this browser too, for when the server can't be
//     reached (resume-storage.js).
//   - "Download PDF" opens the browser's print window, where you pick
//     "Save as PDF". index.css (under "Printing and Save as PDF") makes the
//     printed page only the resume, on a letter-size page.
// The layout follows Jake's Resume, a free template (MIT License) that many
// students use. We wrote our own code for it; the template's license notices
// are kept in frontend/public/resume-template-license.txt, and the note under
// the preview links to it. The styles are in index.css, under "Resume builder page".
//
// CHANGED 2026-12-04 (Anthony): added "Upload a resume" (the 3rd bullet above).
// Why: a student who already has a resume (from Word, Google Docs, or Jake's
// Resume in Overleaf) had to type all of it in again to use the builder. Now
// they can upload it, and it becomes one of their resumes, ready to edit.
// Reading the file and sorting it into the boxes is in resume-import.js (new).
// Each part marked "NEW" is the change; everything else was already here.
//
// CHANGED 2026-12-05 (Jayden): two new ways to rearrange a resume.
//   - Drag an entry (a school, project, job, or skills line) by the dotted
//     handle next to its name, and drop it on another entry in the SAME
//     section to move it there. The arrows still do the same thing, for
//     keyboards, screen readers, and phones (dragging can't be done with a
//     keyboard, so there always has to be another way, WCAG 2.5.7).
//   - Each section (Education, Projects, Experience, Skills) has its own up
//     and down arrows, to change the order the sections print in. The order is
//     saved with the resume, as "order" (orderOf in resume-storage.js).
// Each part marked "DRAG" or "SECTION ORDER" is this change.

// useState lets the page remember a value and redraw itself when it changes.
// useRef remembers a value WITHOUT redrawing (here: where the focus goes next).
// useEffect runs a bit of code right after the page has been redrawn.
import { useEffect, useRef, useState } from 'react';
// NavBar is the bar across the top of the page (components/NavBar.jsx).
import NavBar from '../components/NavBar.jsx';
// Your saved resumes, the example, and the empty one (resume-storage.js), and:
//   watchOtherTabs       keeps two open tabs showing the same resumes
//   watchAccountResume   gets your account's resumes (saved on another device, maybe)
//   useResumeSync        whether they're saved to your account yet
//   keepThisResume / takeOtherResume   the two answers when another device
//                        saved different ones first
//   mainSlotOf, nameOf, setOf, mostResumes, mostNameLetters   for keeping more
//                        than one resume (see "More than one resume" there)
//   mostLetters, mostEntries   how long each box, and each section, can get
import {
    blankResume,
    exampleResume,
    keepThisResume,
    loadResumes,
    mainSlotOf,
    mostEntries,
    mostLetters,
    mostNameLetters,
    mostResumes,
    nameOf,
    // SECTION ORDER: the order a resume's sections go in (see resume-storage.js)
    orderOf,
    saveResumes,
    setOf,
    takeOtherResume,
    useResumeSync,
    watchAccountResume,
    watchOtherTabs,
} from '../resume-storage.js';
// Copies your name, location, first school, and skills to your profile when you
// change them here, so My info matches (data/profile-resume-sync.js).
// copyProfileToResume goes the other way: "Start my resume" uses it to fill in
// your profile's details, the same way the welcome guide does
import { copyProfileToResume, copyResumeToProfile } from '../data/profile-resume-sync.js';
// Your profile (latestProfile asks the server if it hasn't answered yet), and an
// empty one to compare it with, for "Start my resume" (data/profile.js)
import { emptyProfile, latestProfile } from '../data/profile.js';
// Who's logged in, read before waiting for the server in "Start my resume", so
// your profile only goes onto YOUR resume (login-status.js)
import { loggedInId } from '../login-status.js';
// Your account's email, which also goes on a new resume, like in the welcome guide
import { useCurrentUser } from '../use-current-user.js';
// NEW: "Upload a resume": turns a file into a resume (resume-import.js).
//   fileTypes      the kinds of files the file window offers
//   UploadProblem  the kind of error that says, in plain words, what's wrong with the file
import { fileTypes, resumeFromFile, UploadProblem } from '../resume-import.js';

// ---------- The repeating sections ----------
// Education, Projects, and Experience all work the same way: a list of
// entries, each with a few boxes. This says which boxes each one has, so one
// piece of code (EntryEditor below) can draw all three.
//   singular   what one entry is called ("Job 2")
//   nameKey    the box whose words name the entry ("Remove Library Assistant")
//   fields     the boxes: key (where it's saved), label, and wide (whole row)
//              or bullets (a bigger box, one bullet point per line)
const sections = [
    {
        key: 'education',
        title: 'Education',
        singular: 'School',
        nameKey: 'school',
        fields: [
            { key: 'school', label: 'School' },
            { key: 'location', label: 'City, state' },
            { key: 'degree', label: 'Degree or program', wide: true },
            { key: 'dates', label: 'Dates', placeholder: 'Sep 2026 – Present' },
        ],
    },
    {
        key: 'projects',
        title: 'Projects',
        singular: 'Project',
        nameKey: 'name',
        fields: [
            { key: 'name', label: 'Project name' },
            { key: 'context', label: 'Where (class, club, hackathon)' },
            { key: 'dates', label: 'Dates', placeholder: 'Nov 2026' },
            { key: 'link', label: 'Link (optional)', placeholder: 'github.com/you/project' },
            { key: 'bullets', label: 'What you did', bullets: true },
        ],
    },
    {
        key: 'experience',
        title: 'Experience',
        singular: 'Job',
        nameKey: 'role',
        fields: [
            { key: 'role', label: 'Job title' },
            { key: 'organization', label: 'Where you worked' },
            { key: 'location', label: 'City, state' },
            { key: 'dates', label: 'Dates', placeholder: 'Jun 2025 – Present' },
            { key: 'bullets', label: 'What you did', bullets: true },
        ],
    },
];

// The contact boxes at the top of the form
const contactFields = [
    { key: 'name', label: 'Full name', autoComplete: 'name' },
    { key: 'location', label: 'City, state', autoComplete: 'address-level2' },
    { key: 'email', label: 'Email', autoComplete: 'email', type: 'email' },
    { key: 'phone', label: 'Phone (optional)', autoComplete: 'tel', type: 'tel' },
    { key: 'link', label: 'LinkedIn or website (optional)', autoComplete: 'url', wide: true },
];

// ---------- Small helpers ----------

// The next free id in a list: one more than the biggest id so far.
// (Each entry needs its own id, for React's "key" and for the boxes' ids)
function nextId(list) {
    return list.reduce((biggest, item) => Math.max(biggest, item.id), 0) + 1;
}

// Turns the bullet box's text into a list: one bullet per line, skipping
// empty lines. .split('\n') cuts the text at each new line
function toBullets(text) {
    return text.split('\n').map((line) => line.trim()).filter((line) => line !== '');
}

// Opens the browser's print window with the page named "title" for a moment:
// the page's name becomes the PDF file's name. It goes back to normal after
// the window closes. "afterprint" is the browser saying the print window
// closed. On computers, window.print() waits for that anyway, but on phones it
// comes back right away, before the PDF is made, so putting the name back on
// the next line would name the file "Resume builder | ScoutSearch".
// { once: true } stops listening after the first time.
// (It's out here, not inside the page, because it changes the browser tab's
// name, which belongs to the whole browser, not to React)
function printAs(title) {
    const oldTitle = document.title;
    document.title = title;
    window.addEventListener('afterprint', () => { document.title = oldTitle; }, { once: true });
    window.print();
}

// True if every box in an entry is still empty (empty entries aren't printed)
function isEmpty(entry) {
    return Object.entries(entry).every(([key, value]) => key === 'id' || String(value).trim() === '');
}

// ---------- Icons ----------
// Small drawings for the square buttons. aria-hidden: the button's
// aria-label already says what it does (WCAG)
function ArrowUpIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
    );
}

function ArrowDownIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M6 13l6 6 6-6" />
        </svg>
    );
}

// DRAG: six dots, the usual sign for "you can grab this and drag it"
function GripIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" />
            <circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" />
            <circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" />
        </svg>
    );
}

function TrashIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
        </svg>
    );
}

// ---------- Pieces of the page ----------

// One box you type in, with its label above it.
// props.id connects the label to the box (WCAG). props.bullets makes it a
// bigger box for bullet points, with a hint under it.
// props.maxLength: the browser stops at that many letters (mostLetters in
// resume-storage.js), since the backend won't save more. The short boxes'
// limits are far more than anyone types, so only the bullet box's hint says it
function Field(props) {
    const className = props.wide || props.bullets ? 'resume-field resume-field-wide' : 'resume-field';
    return (
        <div className={className}>
            <label htmlFor={props.id} className="resume-label">{props.label}</label>
            {props.bullets ? (
                <>
                    {/* aria-describedby makes screen readers read the hint with the box (WCAG).
                        toLocaleString writes 4000 as "4,000" */}
                    <textarea
                        id={props.id}
                        className="resume-input resume-textarea"
                        maxLength={props.maxLength}
                        value={props.value}
                        onChange={(event) => props.onChange(event.target.value)}
                        aria-describedby={props.id + '-hint'}
                    />
                    <p id={props.id + '-hint'} className="resume-hint">
                        One bullet point per line, up to {props.maxLength.toLocaleString('en-US')} letters.
                    </p>
                </>
            ) : (
                <input
                    id={props.id}
                    className="resume-input"
                    type={props.type || 'text'}
                    autoComplete={props.autoComplete || 'off'}
                    placeholder={props.placeholder}
                    maxLength={props.maxLength}
                    value={props.value}
                    onChange={(event) => props.onChange(event.target.value)}
                />
            )}
        </div>
    );
}

// DRAG: the dotted handle at the left of an entry. Grab it with the mouse and
// drop the entry on another one in the same section. Only the handle can be
// grabbed, not the whole entry, so selecting words in a box still works.
// aria-hidden and no Tab stop: keyboard and screen reader users move entries
// with the arrow buttons instead, which do the same thing (WCAG 2.5.7).
// props.name says which entry, for the little tip that shows on hover
function DragHandle(props) {
    return (
        <span
            className="resume-drag-handle"
            draggable="true"
            title={'Drag to move ' + props.name}
            aria-hidden="true"
            onDragStart={props.onDragStart}
            onDragEnd={props.onDragEnd}
        >
            <GripIcon />
        </span>
    );
}

// SECTION ORDER: the top of a section: its title on the left, and arrows on
// the right that move the whole section up or down on the resume.
//   props.sectionKey  "education", "skills", ... (for the ids)
//   props.title       "Education"
//   props.place, props.count   where it is in the order, and how many there are
//   props.onMove(-1 or 1)      moves it
function SectionHead(props) {
    const idStart = 'resume-' + props.sectionKey;
    return (
        <div className="resume-section-head">
            <h2 id={idStart + '-title'} className="resume-section-title">{props.title}</h2>
            {/* Each label says which section, since every section has the same
                two arrows (WCAG). The top one can't go up, the bottom one can't go down */}
            <div className="resume-entry-tools">
                <button type="button" id={idStart + '-section-up'} className="resume-icon-button" aria-label={'Move ' + props.title + ' section up'} disabled={props.place === 0} onClick={() => props.onMove(-1)}>
                    <ArrowUpIcon />
                </button>
                <button type="button" id={idStart + '-section-down'} className="resume-icon-button" aria-label={'Move ' + props.title + ' section down'} disabled={props.place === props.count - 1} onClick={() => props.onMove(1)}>
                    <ArrowDownIcon />
                </button>
            </div>
        </div>
    );
}

// One entry (one school, project, or job), with Move up, Move down, Remove.
// props.section is one of the "sections" above; props.entry is the entry.
// DRAG: props.drag holds what dragging needs (see dragProps in ResumeBuilder):
// the entry's class while it's dragged or dropped on, and what to do when
// the handle is grabbed, when another entry is dragged over it, and on a drop
function EntryEditor(props) {
    const section = props.section;
    const entry = props.entry;
    // What to call this entry in button labels: its name, or "Job 2" if it has none yet
    const number = section.singular + ' ' + (props.index + 1);
    const name = entry[section.nameKey].trim() || number;
    // The start of every id in this entry, like "experience-2". The boxes add
    // their key ("experience-2-role") and the buttons add up/down/remove, so the
    // page can find them again to put the keyboard focus back (see ResumeBuilder)
    const idStart = section.key + '-' + entry.id;

    const drag = props.drag;

    return (
        <div className={drag.className} onDragOver={drag.onDragOver} onDrop={drag.onDrop}>
            <div className="resume-entry-head">
                {/* DRAG: the handle, left of the entry's name */}
                <DragHandle name={name} onDragStart={drag.onDragStart} onDragEnd={drag.onDragEnd} />
                <h3 className="resume-entry-title">
                    {number}{entry[section.nameKey].trim() ? ': ' + entry[section.nameKey] : ''}
                </h3>
                {/* Each button says which entry it's for, because every entry
                    has the same three buttons (WCAG). disabled: the first one
                    can't move up, the last one can't move down */}
                <div className="resume-entry-tools">
                    <button type="button" id={idStart + '-up'} className="resume-icon-button" aria-label={'Move ' + name + ' up'} disabled={props.index === 0} onClick={() => props.onMove(-1)}>
                        <ArrowUpIcon />
                    </button>
                    <button type="button" id={idStart + '-down'} className="resume-icon-button" aria-label={'Move ' + name + ' down'} disabled={props.index === props.count - 1} onClick={() => props.onMove(1)}>
                        <ArrowDownIcon />
                    </button>
                    <button type="button" id={idStart + '-remove'} className="resume-icon-button" aria-label={'Remove ' + name} onClick={props.onRemove}>
                        <TrashIcon />
                    </button>
                </div>
            </div>

            <div className="resume-fields">
                {section.fields.map((field) => (
                    <Field
                        key={field.key}
                        // A unique id, like "experience-2-role", so each label finds its own box
                        id={idStart + '-' + field.key}
                        label={field.label}
                        placeholder={field.placeholder}
                        wide={field.wide}
                        bullets={field.bullets}
                        maxLength={mostLetters[section.key][field.key]}
                        value={entry[field.key]}
                        onChange={(value) => props.onChange(field.key, value)}
                    />
                ))}
            </div>
        </div>
    );
}

// The resume itself, drawn like the printed page. Only filled-in parts show,
// so an empty section doesn't leave a heading with nothing under it.
// props.resume is the whole resume
function ResumePaper(props) {
    const resume = props.resume;
    const contact = resume.contact;
    // The contact line: the filled-in pieces joined with " | "
    const contactLine = [contact.location, contact.email, contact.phone, contact.link]
        .map((item) => item.trim())
        .filter((item) => item !== '')
        .join(' | ');
    const education = resume.education.filter((entry) => !isEmpty(entry));
    const projects = resume.projects.filter((entry) => !isEmpty(entry));
    const experience = resume.experience.filter((entry) => !isEmpty(entry));
    const skills = resume.skills.filter((row) => row.items.trim() !== '');
    const nothingYet = !contact.name.trim() && !contactLine && !education.length && !projects.length && !experience.length && !skills.length;

    // SECTION ORDER: each section of the paper, by name, so they can be
    // drawn in the order the resume picked (orderOf). A section with nothing
    // filled in is false, and React draws nothing for false.
    // key: React needs one on each piece of a list (here, the list of sections)
    const blocks = {
        education: education.length > 0 && (
            <section key="education" className="resume-paper-section">
                <h3 className="resume-paper-heading">Education</h3>
                {education.map((entry) => (
                    <div key={entry.id} className="resume-paper-entry">
                        <div className="resume-paper-row">
                            <span className="resume-paper-strong">{entry.school}</span>
                            <span className="resume-paper-right">{entry.location}</span>
                        </div>
                        <div className="resume-paper-row resume-paper-italic">
                            <span>{entry.degree}</span>
                            <span className="resume-paper-right">{entry.dates}</span>
                        </div>
                    </div>
                ))}
            </section>
        ),

        projects: projects.length > 0 && (
            <section key="projects" className="resume-paper-section">
                <h3 className="resume-paper-heading">Projects</h3>
                {projects.map((entry) => (
                    <div key={entry.id} className="resume-paper-entry">
                        <div className="resume-paper-row">
                            {/* "Name | Where", like the template */}
                            <span className="resume-paper-strong">
                                {entry.name}{entry.context.trim() ? ' | ' + entry.context : ''}
                            </span>
                            <span className="resume-paper-right">{entry.dates}</span>
                        </div>
                        {toBullets(entry.bullets).length > 0 && (
                            <ul className="resume-paper-bullets">
                                {/* The line's place is its key: the lines are just text */}
                                {toBullets(entry.bullets).map((line, place) => <li key={place}>{line}</li>)}
                            </ul>
                        )}
                        {entry.link.trim() && <p className="resume-paper-link">{entry.link}</p>}
                    </div>
                ))}
            </section>
        ),

        experience: experience.length > 0 && (
            <section key="experience" className="resume-paper-section">
                <h3 className="resume-paper-heading">Experience</h3>
                {experience.map((entry) => (
                    <div key={entry.id} className="resume-paper-entry">
                        <div className="resume-paper-row">
                            <span className="resume-paper-strong">{entry.role}</span>
                            <span className="resume-paper-right">{entry.dates}</span>
                        </div>
                        <div className="resume-paper-row resume-paper-italic">
                            <span>{entry.organization}</span>
                            <span className="resume-paper-right">{entry.location}</span>
                        </div>
                        {toBullets(entry.bullets).length > 0 && (
                            <ul className="resume-paper-bullets">
                                {toBullets(entry.bullets).map((line, place) => <li key={place}>{line}</li>)}
                            </ul>
                        )}
                    </div>
                ))}
            </section>
        ),

        skills: skills.length > 0 && (
            <section key="skills" className="resume-paper-section">
                <h3 className="resume-paper-heading">Skills</h3>
                {skills.map((row) => (
                    <p key={row.id} className="resume-paper-skill">
                        <span className="resume-paper-strong">{row.label.trim() || 'Skills'}</span>: {row.items}
                    </p>
                ))}
            </section>
        ),
    };

    return (
        // <article>: one piece that makes sense on its own. The label tells
        // screen readers this is the preview (WCAG)
        <article className="resume-paper" aria-label="Resume preview">
            {nothingYet && <p className="resume-paper-empty">Your resume shows up here as you type.</p>}

            {contact.name.trim() && <h2 className="resume-paper-name">{contact.name}</h2>}
            {contactLine && <p className="resume-paper-contact">{contactLine}</p>}

            {/* SECTION ORDER: the sections, in the order the resume picked
                (blocks is right above the return) */}
            {orderOf(resume).map((key) => blocks[key])}
        </article>
    );
}

// ResumeBuilder is the whole page. It puts the pieces above together and
// keeps the resume, so the form and the preview always match.
function ResumeBuilder() {
    // All your resumes ({ main, slots }, see resume-storage.js), as saved in
    // this browser, or null if you don't have one yet (then the example shows)
    const [resumes, setResumes] = useState(loadResumes);
    // Which one you're editing: its id. It opens on your main one
    const [openId, setOpenId] = useState(() => resumes?.main ?? null);
    // true while the made-up example is showing (it gets the "Example" tag)
    const showingExample = resumes === null;
    // The one you're editing ({ id, name, resume }), or null with the example.
    // If it's gone (deleted on another device), your main one opens instead
    const open = resumes ? resumes.slots.find((slot) => slot.id === openId) ?? mainSlotOf(resumes) : null;
    // What the form and the preview show
    const resume = open ? open.resume : exampleResume;
    // true if the one you're editing is your main one
    const isMain = open !== null && open.id === resumes.main;
    // true once the open one shouldn't change by itself anymore: you picked one
    // (the menu, Copy, New), or the page already caught up with your account once.
    // Until then, the builder opens your main one, even when your account (from
    // another device) says a different one is main now. useRef: remembering it
    // doesn't need the page to redraw
    const pickedOne = useRef(false);
    // Phones: which side is showing, "edit" or "preview". While the example
    // shows, it starts on the preview, so phone users see what a finished
    // resume looks like (the form side only explains the example)
    const [view, setView] = useState(() => (resumes === null ? 'preview' : 'edit'));
    // Your account's email, for "Start my resume"
    const me = useCurrentUser();
    // The short message next to the buttons ("Removed Cashier.", ...)
    const [message, setMessage] = useState('');
    // true when the last save didn't work (the browser's storage is full or
    // turned off), so the page can warn you before you lose your changes
    const [saveFailed, setSaveFailed] = useState(false);
    // NEW: "Upload a resume": true while a file is being read (the button waits)
    const [reading, setReading] = useState(false);
    // NEW: the note after an upload ({ slotId, fileName, leftOut }), or null.
    // Only kept while the page is open: it's a reminder, not part of the resume
    const [uploaded, setUploaded] = useState(null);
    // NEW: the hidden file box that "Upload a resume" opens (useRef: a way to
    // reach that box on the page, to "click" it from the button)
    const fileBox = useRef(null);
    // DRAG: the entry being dragged right now, or null.
    // { section: "experience", id: 2, overId: 3 }: overId is the entry it's
    // over, where it would land (null until it's over one)
    const [drag, setDrag] = useState(null);

    // Keyboard users: after Move, Remove, or Add, the button they pressed can
    // move or disappear, and the focus would jump back to the top of the page.
    // focusNext holds the id of where the focus should go instead, and the
    // useEffect below moves it there right after the page redraws (WCAG).
    // (No list at the end of useEffect means it runs after every redraw.)
    // It's up here, before the buttons' code that uses it
    const focusNext = useRef('');
    useEffect(() => {
        if (focusNext.current) {
            // "?." skips it if that id isn't on the page
            document.getElementById(focusNext.current)?.focus();
            focusNext.current = '';
        }
    });

    // The one you were editing is gone (deleted in another tab or on another
    // device): open your main one for real, and say so. Changing what's open
    // while the page is being drawn is fine for a change like this one: React
    // draws again right away, before anything shows. (No message the first
    // time, when nothing was open yet.) It's below setMessage on purpose: a
    // "const" can only be used after the line that makes it
    // (mainSlotOf: always one of the slots, so this can't keep happening)
    if (resumes !== null && !resumes.slots.some((slot) => slot.id === openId)) {
        setOpenId(mainSlotOf(resumes).id);
        if (openId !== null) setMessage('The resume you were editing was deleted in another tab or on another device. Now editing your main resume.');
    }

    // If the builder is open in another tab and you type there, show those
    // changes here too, so neither tab overwrites the other. (Runs once; the
    // "return" stops listening when you leave the page.) If the other tab
    // cleared everything, this one goes back to the example, like a first visit
    useEffect(() => {
        const stopWatching = watchOtherTabs((saved) => setResumes(saved));
        return stopWatching;
    }, []);

    // Your account's resume: when the page opens, and whenever you come back
    // to this tab. If it's different from this browser's (you edited it on
    // another device), show it. If you've typed here and it hasn't reached your
    // account yet, your typing wins instead, and nothing is replaced.
    // (Runs once; the "return" stops it when you leave the page)
    // The builder opens on your main one: if your account says a different one
    // is main now, that one opens. Only the first time, and only if you haven't
    // picked one yet: after that, coming back to the tab never switches the
    // one you're editing by itself
    useEffect(() => {
        return watchAccountResume((fromAccount) => {
            setResumes(fromAccount);
            if (!pickedOne.current) setOpenId(mainSlotOf(fromAccount).id);
            pickedOne.current = true;
        });
    }, []);

    // How saving to your account is going ({ state, message }, resume-storage.js)
    const sync = useResumeSync();
    // The line under the sentence at the top. It only changes when this really
    // changes (not on every letter), so screen readers aren't talked over
    let syncMessage = '';
    if (sync.state === 'saved') {
        syncMessage = 'Saved to your account.';
    } else if (sync.state === 'offline') {
        syncMessage = "Not saved to your account yet: the server can't be reached. It's kept in this browser and will be sent when the server is back.";
    } else if (sync.state === 'problem') {
        syncMessage = "Couldn't save to your account: " + sync.message;
    }

    // When another device saved a different resume first (sync.state "clash"),
    // a box asks which one to keep. Nothing is lost until you pick: this
    // browser has this one, and your account has the other.
    // "Keep this device's version": save this one over the other
    // (Either way the box goes away with the button you pressed, so the focus
    // goes to the menu of your resumes, WCAG)
    function keepMine() {
        keepThisResume(resumes);
        setMessage("Keeping this device's version.");
        focusNext.current = 'resume-picker';
    }
    // "Use the other version": show the other device's one instead
    function useOther() {
        const theirs = takeOtherResume();
        if (theirs) {
            setResumes(theirs);
            // NEW: the upload note was about this device's version, so it goes too
            setUploaded(null);
            // The one you had open isn't in the other version: open its main one
            // (here, so the page doesn't say "deleted in another tab" instead)
            if (!theirs.slots.some((slot) => slot.id === open.id)) setOpenId(mainSlotOf(theirs).id);
            setMessage("Switched to the version from your other device.");
            focusNext.current = 'resume-picker';
        }
    }
    // When the other one was saved, like "Nov 15, 3:42 PM"
    const otherSavedAt = sync.otherSavedAt
        ? new Date(sync.otherSavedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
        : '';

    // Every change to your resumes goes through here: it redraws the page and
    // saves all of them
    function changeResumes(next) {
        setResumes(next);
        // saveResumes gives back false if it couldn't save ("!" flips it to true)
        setSaveFailed(!saveResumes(next));
    }

    // Every change to the resume you're editing goes through here.
    // (The example never gets here: the form only shows after "Start my resume")
    // If it's your main one, it also sends what you changed to your profile,
    // except for "Start from scratch" (copyToProfile: false): clearing your
    // resume shouldn't clear your profile. Your other resumes never change your
    // profile: a restaurant resume with no coding skills shouldn't remove them
    function update(newResume, copyToProfile = true) {
        // open.id tells it which resume the change is in, so changes from two
        // different resumes are never compared with each other
        if (copyToProfile && isMain) copyResumeToProfile(resume, newResume, open.id);
        // .map copies the list, with this one changed
        changeResumes({ ...resumes, slots: resumes.slots.map((slot) => (slot.id === open.id ? { ...slot, resume: newResume } : slot)) });
    }

    // ----- More than one resume -----

    // The id for a new resume: one more than the biggest so far, so ids are
    // mostly not used again (only after deleting the newest one). The ids can
    // go up to 1000 (the backend's most); after that, the smallest one no
    // resume has. NEW: slots: the resumes to look at (the page's, unless you
    // pass others: "Upload a resume" passes the newest saved ones).
    // (BEFORE: it took nothing and always looked at resumes.slots)
    function nextSlotId(slots = resumes.slots) {
        const next = nextId(slots);
        if (next <= 1000) return next;
        let id = 1;
        while (slots.some((slot) => slot.id === id)) id++;
        return id;
    }

    // At most 5 (mostResumes): gives back true, and says so, if you're there
    function atTheMost() {
        if (resumes.slots.length < mostResumes) return false;
        setMessage('You have ' + mostResumes + " resumes, the most you can have. Delete one to make another.");
        return true;
    }

    // Opens another one of your resumes (the menu at the top). The focus stays
    // on the menu, so nothing moves under you (WCAG)
    function switchTo(id) {
        const slot = resumes.slots.find((item) => item.id === id);
        if (!slot) return;
        pickedOne.current = true;
        setOpenId(id);
        setMessage('Now editing "' + nameOf(slot) + '".');
    }

    // "Copy this resume": a new one with everything in this one, to change
    // for a different kind of job. The focus goes to its name box, so you can
    // name it right away (WCAG)
    function copyThisResume() {
        if (atTheMost()) return;
        const id = nextSlotId();
        // .slice keeps the name to the most letters a name can have
        const name = ('Copy of ' + nameOf(open)).slice(0, mostNameLetters);
        // structuredClone: a full copy, so changing one never changes the other
        changeResumes({ ...resumes, slots: [...resumes.slots, { id: id, name: name, resume: structuredClone(open.resume) }] });
        pickedOne.current = true;
        setOpenId(id);
        setMessage('Made a copy called "' + name + '". You\'re editing the copy now.');
        // Phones on Preview: switch to the form, so the name box can get the focus
        setView('edit');
        focusNext.current = 'resume-slot-name';
    }

    // "New blank resume": an empty one, but with your contact details (your
    // name and email are the same on every resume)
    function newBlankResume() {
        if (atTheMost()) return;
        const id = nextSlotId();
        const fresh = { ...structuredClone(blankResume), contact: { ...open.resume.contact } };
        changeResumes({ ...resumes, slots: [...resumes.slots, { id: id, name: '', resume: fresh }] });
        pickedOne.current = true;
        setOpenId(id);
        setMessage("Started a new resume with your contact details. You're editing it now.");
        setView('edit');
        focusNext.current = 'resume-slot-name';
    }

    // NEW: "Upload a resume": opens the browser's file window (by "clicking" the
    // hidden file box). At most 5 resumes: if you have 5 already, it says so
    // now, before you go looking for a file
    function chooseFile() {
        if (resumes !== null && atTheMost()) return;
        fileBox.current.click();
    }

    // NEW: after you pick a file, resume-import.js reads it into a resume, which
    // becomes a new one here (your first one becomes your main one). It opens,
    // and the note under its name says to check each box. Nothing goes on
    // your profile until you change something, like with any resume
    async function uploadResume(event) {
        const file = event.target.files[0];
        // Empty the file box, so picking the same file again still counts as a pick
        event.target.value = '';
        if (!file || reading) return;
        // whose: read now, before waiting for the file (like startMyResume)
        const account = loggedInId();
        setReading(true);
        setMessage('Reading "' + file.name + '"...');
        let made;
        try {
            made = await resumeFromFile(file);
        } catch (error) {
            setReading(false);
            // An UploadProblem says what's wrong with the file. Anything else
            // is a mistake in our code, so the message stays general
            setMessage(error instanceof UploadProblem ? error.message : "Couldn't read that file. Try saving it again as a PDF or a Word file (.docx).");
            focusNext.current = 'resume-upload';
            return;
        }
        setReading(false);
        // Someone else logged in while it was being read: it isn't theirs
        if (loggedInId() !== account) {
            setMessage('');
            return;
        }
        // Your newest resumes, as saved in this browser: another tab could
        // have changed them while the file was being read
        const current = loadResumes(account);
        if (current !== null && current.slots.length >= mostResumes) {
            setMessage('You have ' + mostResumes + " resumes, the most you can have. Delete one to make another.");
            focusNext.current = 'resume-upload';
            return;
        }
        // Named after the file: "Jamie_Rivera_Resume.pdf" becomes "Jamie Rivera Resume".
        // (The first .replace takes off the ending, the second turns _ into spaces)
        const name = file.name.replace(/\.[^.]*$/, '').replace(/_+/g, ' ').trim().slice(0, mostNameLetters) || 'Uploaded resume';
        const id = current ? nextSlotId(current.slots) : 1;
        const slot = { id: id, name: name, resume: made.resume };
        changeResumes(current ? { ...current, slots: [...current.slots, slot] } : { main: id, slots: [slot] });
        pickedOne.current = true;
        setOpenId(id);
        // Phones on Preview: switch to the form, where the note is
        setView('edit');
        setUploaded({ slotId: id, fileName: file.name, leftOut: made.leftOut });
        setMessage('Made a new resume from "' + file.name + '". Check it over: the note under its name says what to look for.');
        // The focus goes to its name box, right above the note (WCAG)
        focusNext.current = 'resume-slot-name';
    }

    // NEW: "Hide this note" (the note after an upload). Its button disappears, so
    // the focus goes back to the name box above it (WCAG)
    function hideUploadNote() {
        setUploaded(null);
        focusNext.current = 'resume-slot-name';
    }

    // The name box in "This resume" (only you see the name; it isn't printed)
    function renameResume(name) {
        changeResumes({ ...resumes, slots: resumes.slots.map((slot) => (slot.id === open.id ? { ...slot, name: name } : slot)) });
    }

    // "Make this my main resume": from now on, this is the one Best fit reads,
    // and the one that matches My info. The button disappears, so the focus
    // goes to the menu (WCAG)
    function makeMain() {
        changeResumes({ ...resumes, main: open.id });
        setMessage('"' + nameOf(open) + '" is your main resume now. Best fit uses it, and changes to it update My info.');
        focusNext.current = 'resume-picker';
    }

    // A Delete button in "Your resumes" deletes that one resume (after checking,
    // since it can't be undone). Any of them can go, even your main one, as
    // long as one is left: you always keep at least one (the backend checks
    // that too). "Start from scratch" empties the last one instead.
    //   - Your main one: the first of the others becomes your main one, and the
    //     question says which, before anything is deleted
    //   - The one you're editing: then your main one opens
    function deleteResume(slot) {
        if (resumes.slots.length < 2) return;
        const name = nameOf(slot);
        // .filter keeps every resume except this one
        const rest = resumes.slots.filter((item) => item.id !== slot.id);
        const wasMain = slot.id === resumes.main;
        const wasOpen = slot.id === open.id;
        // Your main one after this: the same one, or the first of the others
        const newMain = wasMain ? rest[0] : mainSlotOf(resumes);
        const question = wasMain
            ? 'Delete "' + name + '"? It\'s your main resume, so "' + nameOf(newMain) + '" will be your main resume instead. This can\'t be undone.'
            : 'Delete "' + name + '"? This can\'t be undone.';
        if (!window.confirm(question)) return;
        changeResumes({ ...resumes, main: newMain.id, slots: rest });
        if (wasOpen) setOpenId(newMain.id);
        // NEW: its upload note goes with it (a new resume could get the same id later)
        if (uploaded !== null && uploaded.slotId === slot.id) setUploaded(null);
        // The message says everything that changed (role="status" reads it out, WCAG)
        let said = 'Deleted "' + name + '".';
        if (wasMain) said += ' "' + nameOf(newMain) + '" is your main resume now. Best fit uses it.';
        if (wasOpen) said += ' Now editing "' + nameOf(newMain) + '".';
        setMessage(said);
        // Its Delete button is gone, so the focus goes to the Delete button that
        // took its place (or the one above, if it was last). With just one
        // resume left there are no Delete buttons, so it goes to the title (WCAG)
        const place = resumes.slots.findIndex((item) => item.id === slot.id);
        const nextOne = rest[place] ?? rest[place - 1];
        focusNext.current = rest.length > 1 ? 'resume-delete-' + nextOne.id : 'resume-all-title';
    }

    // Changes one contact box. { ...a, [key]: value } copies "a" with one piece changed
    function changeContact(key, value) {
        update({ ...resume, contact: { ...resume.contact, [key]: value } });
    }

    // Changes one box in one entry (section is "education", "projects", or "experience")
    function changeEntry(section, id, key, value) {
        update({
            ...resume,
            [section]: resume[section].map((entry) => (entry.id === id ? { ...entry, [key]: value } : entry)),
        });
    }

    // Adds an empty entry at the end of a section (sectionInfo is one of "sections").
    // At most 30 in a section (mostEntries), the most the backend saves: past
    // that, the message says so, and nothing is added
    function addEntry(sectionInfo) {
        const list = resume[sectionInfo.key];
        if (list.length >= mostEntries) {
            // "You can have at most 30 jobs."
            setMessage('You can have at most ' + mostEntries + ' ' + sectionInfo.singular.toLowerCase() + 's. Remove one to add another.');
            return;
        }
        // A copy of the blank entry (blankResume, resume-storage.js) with a new id
        const empty = { ...blankResume[sectionInfo.key][0], id: nextId(list) };
        update({ ...resume, [sectionInfo.key]: [...list, empty] });
        setMessage('Added one at the bottom.');
        // The focus goes into the new entry's first box, ready to type
        focusNext.current = sectionInfo.key + '-' + empty.id + '-' + sectionInfo.fields[0].key;
    }

    // Removes an entry. The message says what was removed, for screen readers too
    function removeEntry(sectionInfo, entry) {
        const name = entry[sectionInfo.nameKey].trim() || sectionInfo.singular.toLowerCase();
        update({ ...resume, [sectionInfo.key]: resume[sectionInfo.key].filter((item) => item.id !== entry.id) });
        setMessage('Removed ' + name + '.');
        // Its Remove button is gone, so the focus goes to the section's "+ Add" button
        focusNext.current = 'resume-' + sectionInfo.key + '-add';
    }

    // Moves an entry up (-1) or down (+1) by swapping it with its neighbor.
    // (DRAG: the Skills lines use it now too, with section "skills")
    function moveEntry(section, index, direction) {
        const list = [...resume[section]];
        const other = index + direction;
        [list[index], list[other]] = [list[other], list[index]];
        update({ ...resume, [section]: list });
        // The focus follows the entry to its new place, on the same arrow. If it
        // reached the top (or bottom), that arrow turns off, so use the other one
        let arrow = direction === -1 ? 'up' : 'down';
        if (direction === -1 && other === 0) arrow = 'down';
        if (direction === 1 && other === list.length - 1) arrow = 'up';
        focusNext.current = section + '-' + list[other].id + '-' + arrow;
    }

    // ----- DRAG: dragging an entry to a new place in its section -----

    // The handle was grabbed: remember which entry is moving.
    //   effectAllowed / dropEffect "move": the mouse shows a move arrow, not a "+"
    //   setData: Firefox won't start a drag without some data, so give it some
    //   setDragImage: the picture under the mouse is the whole entry, not just
    //                 the little handle
    // setTimeout(..., 0) marks it as dragged a moment later: if the entry faded
    // right away, the browser could take that faded look as the picture
    function startDrag(section, id, event) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', section + '-' + id);
        const entryBox = event.currentTarget.closest('.resume-entry');
        if (entryBox) event.dataTransfer.setDragImage(entryBox, 20, 20);
        setTimeout(() => setDrag({ section: section, id: id, overId: null }), 0);
    }

    // An entry is dragged over another one. Only an entry from the SAME section
    // can land here (a job can't turn into a school), so for the others this
    // does nothing, and the browser shows the "can't drop here" mouse.
    // preventDefault is how a box tells the browser "you can drop here"
    function dragOver(section, id, event) {
        if (drag === null || drag.section !== section) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        // Only redraw when it moves onto a different entry, not on every tiny move
        if (drag.overId !== id) setDrag({ ...drag, overId: id });
    }

    // Dropped on an entry: the dragged one takes that entry's place, and the
    // ones in between slide over by one. .splice(from, 1) takes it out of the
    // list, and .splice(to, 0, it) puts it back in at its new place.
    // name: what it's called, for the message ("Moved Cashier to place 1.")
    function dropOn(section, id, event) {
        event.preventDefault();
        if (drag === null || drag.section !== section) return;
        const list = [...resume[section]];
        const from = list.findIndex((item) => item.id === drag.id);
        const to = list.findIndex((item) => item.id === id);
        setDrag(null);
        if (from === -1 || to === -1 || from === to) return;
        const [moved] = list.splice(from, 1);
        list.splice(to, 0, moved);
        update({ ...resume, [section]: list });
        // Skills lines are named by their kind; the others by their name box
        const nameKey = section === 'skills' ? 'label' : sections.find((item) => item.key === section).nameKey;
        setMessage('Moved ' + (moved[nameKey].trim() || 'it') + ' to place ' + (to + 1) + '.');
    }

    // Everything one entry needs for dragging, in one bundle (EntryEditor's
    // props.drag). The entry's class changes while dragging:
    //   resume-entry-dragging     the one being moved (faded)
    //   resume-entry-drop-before  where it would land, above this one (a blue line on top)
    //   resume-entry-drop-after   where it would land, below this one (a blue line under it)
    // onDragEnd runs when the drag stops, dropped or not (Esc, or let go
    // somewhere else), so nothing stays faded
    function dragProps(section, entry, index) {
        let className = 'resume-entry';
        if (drag !== null && drag.section === section) {
            if (drag.id === entry.id) {
                className += ' resume-entry-dragging';
            } else if (drag.overId === entry.id) {
                // Coming from above, it lands under this one; from below, on top of it
                const from = resume[section].findIndex((item) => item.id === drag.id);
                className += from < index ? ' resume-entry-drop-after' : ' resume-entry-drop-before';
            }
        }
        return {
            className: className,
            onDragStart: (event) => startDrag(section, entry.id, event),
            onDragEnd: () => setDrag(null),
            onDragOver: (event) => dragOver(section, entry.id, event),
            onDrop: (event) => dropOn(section, entry.id, event),
        };
    }

    // ----- SECTION ORDER: moving a whole section up or down -----

    // The order of this resume's sections (orderOf in resume-storage.js)
    const order = orderOf(resume);
    // What each section is called, for the arrows' labels and the message
    const sectionTitles = { education: 'Education', projects: 'Projects', experience: 'Experience', skills: 'Skills' };

    // Moves a section up (-1) or down (+1) by swapping it with its neighbor,
    // like moveEntry. It's saved with the resume as "order"
    function moveSection(key, direction) {
        const list = [...order];
        const index = list.indexOf(key);
        const other = index + direction;
        [list[index], list[other]] = [list[other], list[index]];
        update({ ...resume, order: list });
        setMessage(sectionTitles[key] + ' moved ' + (direction === -1 ? 'up' : 'down') + '.');
        // The focus follows the section, like moveEntry: same arrow, or the
        // other one if it reached the top or bottom (WCAG)
        let arrow = direction === -1 ? 'up' : 'down';
        if (direction === -1 && other === 0) arrow = 'down';
        if (direction === 1 && other === list.length - 1) arrow = 'up';
        focusNext.current = 'resume-' + key + '-section-' + arrow;
    }

    // The Skills lines (each has a label like "Languages" and a list of skills)
    function changeSkill(id, key, value) {
        update({ ...resume, skills: resume.skills.map((row) => (row.id === id ? { ...row, [key]: value } : row)) });
    }

    // (At most 30 lines, like addEntry)
    function addSkill() {
        if (resume.skills.length >= mostEntries) {
            setMessage('You can have at most ' + mostEntries + ' skills lines. Remove one to add another.');
            return;
        }
        const newId = nextId(resume.skills);
        update({ ...resume, skills: [...resume.skills, { id: newId, label: '', items: '' }] });
        // The focus goes into the new line's first box, like addEntry
        focusNext.current = 'skill-' + newId + '-label';
    }

    function removeSkill(row) {
        update({ ...resume, skills: resume.skills.filter((item) => item.id !== row.id) });
        setMessage('Removed ' + (row.label.trim() || 'a skills line') + '.');
        // Like removeEntry: the focus goes to "+ Add skills line"
        focusNext.current = 'resume-skills-add';
    }

    // "Start my resume" (only while the example shows): your own resume, with
    // your profile's name, city, school, and skills already in it, filled in the
    // same way the welcome guide does it (copyProfileToResume). That saves it,
    // with only your own details. With none of those on your profile, it starts
    // empty, and nothing is saved until you type, like any change.
    // Then the form shows (phones switch to Edit), and the focus goes to the
    // first box, Full name, so you can start typing right away (the button you
    // pressed is gone) (WCAG)
    async function startMyResume() {
        setMessage('Starting your resume...');
        // whose: read now, before waiting for the server. If you log out and
        // someone else logs in meanwhile, your profile isn't put on their resume
        const account = loggedInId();
        const profile = await latestProfile(account);
        // .catch: if it can't be filled in (no internet), you still get an empty one
        if (profile) await copyProfileToResume(emptyProfile, profile, me.email, account).catch(() => {});
        // What copyProfileToResume saved, or an empty one (not saved until you type)
        const started = loadResumes() || setOf(blankResume);
        setResumes(started);
        setOpenId(started.main);
        setView('edit');
        setMessage('');
        focusNext.current = 'contact-name';
    }

    // "Start from scratch": empties the resume you're editing (after checking,
    // since it can't be undone). Its name, and your other resumes, stay
    function startOver() {
        if (!window.confirm('Clear everything in "' + nameOf(open) + '" and start from scratch?')) return;
        update(blankResume, false);
        // NEW: nothing from the file is left to check, so its note goes too
        if (uploaded !== null && uploaded.slotId === open.id) setUploaded(null);
        setMessage('Cleared. Start typing on the left.');
    }

    // "Download PDF": the browser's print window, where you pick "Save as PDF".
    // The file is named after you ("Jamie Rivera - Resume.pdf", see printAs)
    function download() {
        printAs((resume.contact.name.trim() || 'My') + ' - Resume');
    }

    // NEW: the "Upload a resume" button. It's in two places: next to "Start my
    // resume" while the example shows, and next to "New blank resume" after
    // that. Only one of them is ever on the page, so they share an id (for
    // putting the focus back on it). While a file is read, it waits and says so
    const uploadButton = (
        <button type="button" id="resume-upload" className="resume-button" onClick={chooseFile} disabled={reading}>
            {reading ? 'Reading your file...' : 'Upload a resume'}
        </button>
    );

    // SECTION ORDER: one of Education, Projects, or Experience, with its title,
    // its arrows, its entries, and "+ Add". It's a plain function that gives
    // back what to draw, not a piece like <EntryEditor />: a piece made inside
    // ResumeBuilder would be a brand-new piece on every redraw, so React would
    // throw away its boxes after every letter, and you'd lose your place typing.
    // (BEFORE: this was written right inside sections.map in the return)
    function entrySection(section, place) {
        return (
            <section key={section.key} className="resume-section" aria-labelledby={'resume-' + section.key + '-title'}>
                <SectionHead sectionKey={section.key} title={section.title} place={place} count={order.length} onMove={(direction) => moveSection(section.key, direction)} />
                {resume[section.key].map((entry, index) => (
                    <EntryEditor
                        key={entry.id}
                        section={section}
                        entry={entry}
                        index={index}
                        count={resume[section.key].length}
                        onChange={(key, value) => changeEntry(section.key, entry.id, key, value)}
                        onMove={(direction) => moveEntry(section.key, index, direction)}
                        onRemove={() => removeEntry(section, entry)}
                        // DRAG: what dragging this entry needs (dragProps above)
                        drag={dragProps(section.key, entry, index)}
                    />
                ))}
                <button type="button" id={'resume-' + section.key + '-add'} className="resume-add-button" onClick={() => addEntry(section)}>
                    + Add {section.singular.toLowerCase()}
                </button>
            </section>
        );
    }

    return (
        <>
            {/* <title> is the name shown on the browser tab (WCAG) */}
            <title>Resume builder | ScoutSearch</title>
            <NavBar />

            <main className="resume-page">
                <header className="resume-head">
                    <div>
                        {/* The page's one <h1> (WCAG) */}
                        <h1 className="resume-head-title">
                            Resume builder
                            {showingExample && <span className="resume-example-tag">Example</span>}
                        </h1>
                        {/* NEW: the last sentence, about uploading */}
                        <p className="resume-head-text">
                            Fill in the form and your resume updates as you type. It saves to your account.
                            When it's ready, download it as a PDF. Already have a resume? Upload it (a PDF,
                            Word, or text file) and keep editing it here.
                        </p>
                        {/* Which of your resumes you're editing, and the two ways to make
                            another. Not while the example shows (there's nothing of yours
                            yet). It's in the top part, so printing leaves it out */}
                        {!showingExample && (
                            <div className="resume-picker">
                                {/* The label is connected to the menu (WCAG) */}
                                <label htmlFor="resume-picker" className="resume-label">Resume you're editing</label>
                                <div className="resume-picker-row">
                                    {/* Number(...): the menu gives back text ("2"), and the ids are numbers */}
                                    <select
                                        id="resume-picker"
                                        className="resume-picker-select"
                                        value={open.id}
                                        onChange={(event) => switchTo(Number(event.target.value))}
                                    >
                                        {resumes.slots.map((slot) => (
                                            <option key={slot.id} value={slot.id}>
                                                {nameOf(slot)}{slot.id === resumes.main ? ' (main)' : ''}
                                            </option>
                                        ))}
                                    </select>
                                    <button type="button" className="resume-button" onClick={copyThisResume}>
                                        Copy this resume
                                    </button>
                                    <button type="button" className="resume-button" onClick={newBlankResume}>
                                        New blank resume
                                    </button>
                                    {/* NEW: "Upload a resume" (uploadButton, above the return) */}
                                    {uploadButton}
                                </div>
                            </div>
                        )}
                        {/* Whether it's saved to your account (see syncMessage above).
                            role="status" makes screen readers read it when it changes (WCAG) */}
                        <p className="resume-sync" role="status">{syncMessage}</p>
                        {/* Only when another device saved a different one first.
                            role="alert" makes screen readers read it right away,
                            since nothing more is saved until you pick (WCAG) */}
                        {sync.state === 'clash' && (
                            <div className="resume-clash">
                                <p role="alert">
                                    Your resumes were changed on another device ({otherSavedAt}) since this
                                    device last saved them. Which version do you want to keep?
                                    {/* What each version has: the one you keep replaces ALL of the
                                        other one's resumes, so this says what you'd lose. It's inside
                                        the alert, so screen readers read it with the question (WCAG) */}
                                    {resumes && sync.otherNames.length > 0 && (
                                        <span className="resume-clash-names">
                                            This device: {resumes.slots.map(nameOf).join(', ')}.
                                            The other device: {sync.otherNames.join(', ')}.
                                        </span>
                                    )}
                                </p>
                                <div className="resume-clash-actions">
                                    <button type="button" className="resume-button resume-button-main" onClick={keepMine}>
                                        Keep this device's version
                                    </button>
                                    <button type="button" className="resume-button" onClick={useOther}>
                                        Use the other version
                                    </button>
                                </div>
                            </div>
                        )}
                        {/* Only has words when saving failed (see "saveFailed" above)
                            AND your account doesn't have it either, since then your
                            changes would be lost on refresh. role="alert" makes screen
                            readers read it right away (WCAG) */}
                        <p className="resume-save-warning" role="alert">
                            {saveFailed && sync.state !== 'saved'
                                ? "This browser isn't saving your resume (its storage is full or turned off), and neither is your account right now. Download a PDF before you leave, so you don't lose your changes."
                                : ''}
                        </p>
                    </div>
                    <div className="resume-head-actions">
                        {/* role="status" makes screen readers read the message when it changes (WCAG) */}
                        <p className="resume-status" role="status">{message}</p>
                        {/* While the example shows, there's nothing of yours to clear
                            or download, so the buttons are the two ways to begin:
                            "Start my resume" and (NEW) "Upload a resume". They're up
                            here, not in the form's column, so phones (which open on
                            Preview then) can see them too.
                            (BEFORE: "Start my resume" was the only button here) */}
                        {showingExample ? (
                            <>
                                <button type="button" className="resume-button resume-button-main" onClick={startMyResume}>
                                    Start my resume
                                </button>
                                {uploadButton}
                            </>
                        ) : (
                            <>
                                <button type="button" className="resume-button" onClick={startOver}>
                                    Start from scratch
                                </button>
                                <button type="button" className="resume-button resume-button-main" onClick={download}>
                                    Download PDF
                                </button>
                            </>
                        )}
                    </div>
                    {/* NEW: the file box behind "Upload a resume". "hidden": it never shows and
                        Tab skips it, since the button opens it instead (a file box can't
                        be styled to match the other buttons). accept: the file window
                        shows only the kinds of files that can be read */}
                    <input ref={fileBox} type="file" accept={fileTypes} hidden onChange={uploadResume} />
                </header>

                {/* Phones only: switch between the form and the preview.
                    aria-pressed says which one is showing (WCAG) */}
                <div className="resume-switch" role="group" aria-label="Show">
                    <button type="button" className="resume-switch-button" aria-pressed={view === 'edit'} onClick={() => setView('edit')}>
                        Edit
                    </button>
                    <button type="button" className="resume-switch-button" aria-pressed={view === 'preview'} onClick={() => setView('preview')}>
                        Preview
                    </button>
                </div>

                {/* data-view tells index.css which side to show on phones */}
                <div className="resume-layout" data-view={view}>
                    {/* The form. Pressing Enter in a box shouldn't do anything, so
                        it's not a <form> that would try to send itself.
                        While the example shows, this column only explains it: with
                        no boxes, the example can't turn into your resume by accident */}
                    {showingExample ? (
                        <div className="resume-form">
                            <section className="resume-section" aria-labelledby="resume-example-title">
                                <h2 id="resume-example-title" className="resume-section-title">This is an example</h2>
                                {/* NEW: the end of the last sentence, about "Upload a resume" */}
                                <p className="resume-example-note">
                                    Jamie Rivera is made up, so you can see what a finished resume looks like.
                                    None of it is saved, and none of it goes on your profile. Press "Start my
                                    resume" at the top to begin yours, with your profile's details filled in,
                                    or "Upload a resume" to bring in one you already have.
                                </p>
                            </section>
                        </div>
                    ) : (
                        <div className="resume-form">
                            {/* Every resume you have, each with its own Delete button, so you
                                can delete any one of them without opening it first.
                                tabIndex={-1} lets the title take the focus after a delete
                                (see deleteResume) */}
                            <section className="resume-section" aria-labelledby="resume-all-title">
                                <h2 id="resume-all-title" className="resume-section-title" tabIndex={-1}>Your resumes</h2>
                                <ul className="resume-slot-list">
                                    {resumes.slots.map((slot) => (
                                        <li key={slot.id} className="resume-slot-row">
                                            {/* {' '} puts a space before each tag, so screen
                                                readers don't run the words together ("jobsMain") */}
                                            <span className="resume-slot-name">
                                                {nameOf(slot)}
                                                {slot.id === resumes.main && <>{' '}<span className="resume-slot-tag">Main</span></>}
                                                {slot.id === open.id && <>{' '}<span className="resume-slot-tag">Editing now</span></>}
                                            </span>
                                            {/* Only with 2 or more: you always keep one. The label says
                                                which resume, since every row has a Delete button. It
                                                starts with the word on the button, for voice control (WCAG) */}
                                            {resumes.slots.length > 1 && (
                                                <button
                                                    type="button"
                                                    id={'resume-delete-' + slot.id}
                                                    className="resume-button"
                                                    aria-label={'Delete ' + nameOf(slot)}
                                                    onClick={() => deleteResume(slot)}
                                                >
                                                    Delete
                                                </button>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                                {resumes.slots.length === 1 && (
                                    <p className="resume-slot-note">
                                        You always keep at least one resume. To empty this one, use "Start from scratch" at the top.
                                    </p>
                                )}
                            </section>

                            {/* Which resume this is: its name, and whether it's your main one */}
                            <section className="resume-section" aria-labelledby="resume-this-title">
                                <h2 id="resume-this-title" className="resume-section-title">This resume</h2>
                                <div className="resume-fields resume-entry">
                                    <div className="resume-field resume-field-wide">
                                        <label htmlFor="resume-slot-name" className="resume-label">Resume name (only you see it)</label>
                                        {/* maxLength: the browser stops at the most letters a name can
                                            have. aria-describedby reads the hint with the box (WCAG) */}
                                        <input
                                            id="resume-slot-name"
                                            className="resume-input"
                                            type="text"
                                            autoComplete="off"
                                            maxLength={mostNameLetters}
                                            placeholder="Like Software jobs or Restaurant jobs"
                                            value={open.name}
                                            onChange={(event) => renameResume(event.target.value)}
                                            aria-describedby="resume-slot-name-hint"
                                        />
                                        <p id="resume-slot-name-hint" className="resume-hint">Up to {mostNameLetters} letters. It isn't printed on your resume.</p>
                                    </div>
                                </div>
                                {isMain ? (
                                    <p className="resume-main-note">
                                        This is your main resume: it matches My info, and Best fit uses it.
                                        {resumes.slots.length === 1 && ' To make one for a different kind of job, use "Copy this resume" or "New blank resume" at the top.'}
                                    </p>
                                ) : (
                                    <>
                                        <p className="resume-main-note">
                                            Changes here stay on this resume and don't change My info. Best fit
                                            uses your main resume, "{nameOf(mainSlotOf(resumes))}".
                                        </p>
                                        {/* (Deleting it is in "Your resumes" above) */}
                                        <div className="resume-slot-actions">
                                            <button type="button" className="resume-button" onClick={makeMain}>
                                                Make this my main resume
                                            </button>
                                        </div>
                                    </>
                                )}
                                {/* NEW: right after "Upload a resume", on the resume made from the
                                    file: what to check, and what didn't fit any box (so nothing
                                    is lost without you knowing). It's right under the name box,
                                    where the focus goes after an upload, so screen readers reach
                                    it next (WCAG) */}
                                {uploaded !== null && uploaded.slotId === open.id && (
                                    <div className="resume-upload-note">
                                        <p>
                                            This resume was made from "{uploaded.fileName}". Reading a file isn't
                                            perfect, so check each box below against your file, and move anything
                                            that landed in the wrong one.
                                        </p>
                                        {uploaded.leftOut.length > 0 && (
                                            <>
                                                <p className="resume-upload-note-gap">
                                                    These parts of your file didn't fit any box, so they aren't on
                                                    this resume. Copy anything you want to keep into a box below:
                                                </p>
                                                <ul className="resume-upload-left">
                                                    {/* The place in the list is the key: this list never
                                                        changes order. join('\n') puts each line of the file
                                                        on its own line (index.css: white-space: pre-line) */}
                                                    {uploaded.leftOut.map((part, place) => (
                                                        <li key={place}>
                                                            <span className="resume-upload-left-heading">{part.heading}:</span>{' '}
                                                            {part.lines.join('\n')}
                                                        </li>
                                                    ))}
                                                </ul>
                                            </>
                                        )}
                                        <button type="button" className="resume-button resume-upload-hide" onClick={hideUploadNote}>
                                            Hide this note
                                        </button>
                                    </div>
                                )}
                            </section>

                            <section className="resume-section" aria-labelledby="resume-contact-title">
                                <h2 id="resume-contact-title" className="resume-section-title">Contact</h2>
                                <div className="resume-fields resume-entry">
                                    {contactFields.map((field) => (
                                        <Field
                                            key={field.key}
                                            id={'contact-' + field.key}
                                            label={field.label}
                                            type={field.type}
                                            autoComplete={field.autoComplete}
                                            wide={field.wide}
                                            maxLength={mostLetters.contact[field.key]}
                                            value={resume.contact[field.key]}
                                            onChange={(value) => changeContact(field.key, value)}
                                        />
                                    ))}
                                </div>
                            </section>

                            {/* SECTION ORDER: Education, Projects, Experience, and Skills, in
                                the order this resume picked (order). "place" is where each
                                one is, so the top one's up arrow and the bottom one's down
                                arrow turn off. Skills lines have different boxes, so Skills
                                is drawn its own way; the other three use the same piece.
                                (BEFORE: always Education, Projects, Experience, then Skills) */}
                            {order.map((key, place) => key === 'skills' ? (
                                <section key="skills" className="resume-section" aria-labelledby="resume-skills-title">
                                    <SectionHead sectionKey="skills" title="Skills" place={place} count={order.length} onMove={(direction) => moveSection('skills', direction)} />
                                    {resume.skills.map((row, index) => {
                                        const rowName = row.label.trim() || 'skills line ' + (index + 1);
                                        // DRAG: the same bundle the other entries get
                                        const rowDrag = dragProps('skills', row, index);
                                        return (
                                            <div key={row.id} className={rowDrag.className} onDragOver={rowDrag.onDragOver} onDrop={rowDrag.onDrop}>
                                                <div className="resume-entry-head">
                                                    <DragHandle name={rowName} onDragStart={rowDrag.onDragStart} onDragEnd={rowDrag.onDragEnd} />
                                                    <h3 className="resume-entry-title">Skills line {index + 1}</h3>
                                                    {/* DRAG: up and down arrows here too, the keyboard's way
                                                        to do what dragging does (WCAG 2.5.7). The ids are
                                                        like the other entries', so the focus can follow */}
                                                    <div className="resume-entry-tools">
                                                        <button type="button" id={'skills-' + row.id + '-up'} className="resume-icon-button" aria-label={'Move ' + rowName + ' up'} disabled={index === 0} onClick={() => moveEntry('skills', index, -1)}>
                                                            <ArrowUpIcon />
                                                        </button>
                                                        <button type="button" id={'skills-' + row.id + '-down'} className="resume-icon-button" aria-label={'Move ' + rowName + ' down'} disabled={index === resume.skills.length - 1} onClick={() => moveEntry('skills', index, 1)}>
                                                            <ArrowDownIcon />
                                                        </button>
                                                        <button type="button" className="resume-icon-button" aria-label={'Remove ' + rowName} onClick={() => removeSkill(row)}>
                                                            <TrashIcon />
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="resume-fields">
                                                    <Field id={'skill-' + row.id + '-label'} label="Kind (like Languages)" maxLength={mostLetters.skills.label} value={row.label} onChange={(value) => changeSkill(row.id, 'label', value)} />
                                                    <Field id={'skill-' + row.id + '-items'} label="Skills, with commas" maxLength={mostLetters.skills.items} value={row.items} onChange={(value) => changeSkill(row.id, 'items', value)} />
                                                </div>
                                            </div>
                                        );
                                    })}
                                    <button type="button" id="resume-skills-add" className="resume-add-button" onClick={addSkill}>
                                        + Add skills line
                                    </button>
                                </section>
                            ) : (
                                // .find gets this section's info (title, boxes...) from "sections" at the top
                                entrySection(sections.find((item) => item.key === key), place)
                            ))}
                        </div>
                    )}

                    {/* The preview, and the note about the template under it.
                        The note is on the website only: printing shows nothing
                        but the paper, so it never appears on the resume */}
                    <div className="resume-preview-column">
                        <ResumePaper resume={resume} />
                        {/* Plain <a> links, not <Link>: <Link> is only for pages of
                            our app. One goes to another website (Jake's GitHub), and
                            the other is a text file in frontend/public.
                            {' '} keeps the space before a link (JSX drops it at a line break) */}
                        <p className="resume-credit">
                            ScoutSearch's resume layout is based on{' '}
                            <a href="https://github.com/jakegut/resume">Jake's Resume</a> by Jake Gutierrez,
                            a free template shared under the{' '}
                            <a href="/resume-template-license.txt">MIT License</a>.
                        </p>
                    </div>
                </div>
            </main>
        </>
    );
}

// Lets App.jsx import this page.
export default ResumeBuilder;
