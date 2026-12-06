// The posting form's fields use the API names so a server error can point
// straight to the right input. Blank boxes are never saved as empty strings.
const field = (name, label, kind = 'text', extra = {}) => ({ name, label, kind, ...extra });
const choices = (...pairs) => pairs.map(([value, label]) => ({ value, label }));
const years = choices(
    ['grade-9', 'Grade 9'], ['grade-10', 'Grade 10'], ['grade-11', 'Grade 11'], ['grade-12', 'Grade 12'],
    ['first-year', 'First year'], ['second-year', 'Second year'], ['third-year', 'Third year'],
    ['fourth-year', 'Fourth year'], ['fifth-year', 'Fifth year'],
);

export const listingFormSections = [
    {
        id: 'basics', title: 'Basics', fields: [
            field('title', 'Title', 'text', { required: true, maxLength: 150 }),
            field('type', 'Opportunity type', 'select', {
                reviewRequired: true,
                choices: choices(['internship', 'Internship'], ['co-op', 'Co-op'], ['research', 'Research'], ['program', 'Program']),
            }),
            field('level', 'Who can apply', 'select', {
                reviewRequired: true, choices: choices(['high-school', 'High school'], ['college', 'College'], ['both', 'High school and college']),
            }),
            field('description', 'Description', 'textarea', {
                reviewRequired: true, maxLength: 5000, hint: 'Describe what students will do. Keep links and contact information out of this box.',
            }),
        ],
    },
    {
        id: 'place-and-pay', title: 'Location and pay', fields: [
            field('setting', 'Setting', 'select', { choices: choices(['on-site', 'On-site'], ['hybrid', 'Hybrid'], ['remote', 'Remote']) }),
            field('location', 'Location', 'text', { maxLength: 200, hint: 'Use a city and state or region.' }),
            field('paid', 'Is it paid?', 'boolean', { reviewRequired: true }),
            field('pay_text', 'Pay details', 'text', { maxLength: 100, hint: 'For example, $25/hr.' }),
        ],
    },
    {
        id: 'application', title: 'How to apply', fields: [
            field('apply_url', 'Apply link', 'text', {
                reviewRequired: true, maxLength: 500, inputMode: 'url',
                hint: 'Use a secure link. A free Google Form or Microsoft Form works.',
            }),
            field('deadline', 'Application deadline', 'date'),
            field('min_age', 'Minimum age', 'number', { min: 13, max: 21, hint: 'Required for opportunities open to high school students.' }),
        ],
    },
    {
        id: 'work-details', title: 'Work details', optional: true, fields: [
            field('department', 'Department', 'text', { maxLength: 100 }),
            field('responsibilities', 'Responsibilities', 'list'),
            field('skills', 'Skills', 'list'),
            field('requirements', 'Requirements', 'list'),
            field('employment_type', 'Employment type', 'select', {
                choices: choices(['full-time', 'Full-time'], ['part-time', 'Part-time'], ['contract', 'Contract']),
            }),
            field('schedule', 'Schedule and hours', 'text', { maxLength: 200 }),
            field('start_date', 'Start date', 'date'),
            field('end_date', 'End date', 'date'),
            field('duration_weeks', 'Length in weeks', 'number', { min: 1, max: 104 }),
            field('coop_term', 'Co-op term', 'text', { maxLength: 50 }),
        ],
    },
    {
        id: 'compensation', title: 'Compensation', optional: true, fields: [
            field('pay_min', 'Lowest pay', 'number', { min: 0, max: 1000000, step: '0.01' }),
            field('pay_max', 'Highest pay', 'number', { min: 0, max: 1000000, step: '0.01' }),
            field('pay_period', 'Pay period', 'select', {
                choices: choices(['hour', 'Per hour'], ['week', 'Per week'], ['month', 'Per month'], ['year', 'Per year'], ['total', 'Total']),
            }),
            field('benefits', 'Benefits', 'list'),
        ],
    },
    {
        id: 'eligibility', title: 'Eligibility and application instructions', optional: true, fields: [
            field('eligible_years', 'Eligible grades and years', 'checks', { choices: years }),
            field('eligible_majors', 'Eligible majors', 'list'),
            field('min_experience_years', 'Years of experience', 'number', { min: 0, max: 15 }),
            field('apply_instructions', 'Application instructions', 'textarea', { maxLength: 2000 }),
            field('required_documents', 'What to send', 'checks', {
                choices: choices(['resume', 'Resume'], ['cover-letter', 'Cover letter'], ['transcript', 'Transcript'], ['portfolio', 'Portfolio'],
                    ['references', 'References'], ['writing-sample', 'Writing sample']),
            }),
        ],
    },
];

export const listingFormFields = listingFormSections.flatMap((section) => section.fields);

export function valuesFromListing(job) {
    return Object.fromEntries(listingFormFields.map(({ name, kind }) => {
        const value = job?.[name];
        if (kind === 'checks') return [name, Array.isArray(value) ? value : []];
        if (kind === 'list') return [name, Array.isArray(value) ? value.join('\n') : ''];
        return [name, value == null ? '' : String(value)];
    }));
}

function bodyValue(field, value) {
    if (field.kind === 'checks') {
        // Keep a fixed order so toggling boxes in a different order isn't an edit.
        return field.choices.filter((choice) => value.includes(choice.value)).map((choice) => choice.value);
    }
    const text = value.trim();
    if (field.kind === 'list') return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!text) return null;
    if (field.kind === 'boolean') return text === 'true';
    // Numbers are sent as text so the backend can reject an invalid amount
    // instead of quietly turning it into an empty field.
    return text;
}

// For edits, send only changed fields. The API can then distinguish a deadline
// extension from an edit that needs an admin to review the listing again.
export function listingFormBody(values, baseline) {
    const body = {};
    for (const field of listingFormFields) {
        const value = values[field.name];
        const after = bodyValue(field, value);
        if (baseline) {
            const before = bodyValue(field, baseline[field.name]);
            if (JSON.stringify(after) === JSON.stringify(before)) continue;
        } else if (after == null || (Array.isArray(after) && after.length === 0)) {
            continue;
        }
        body[field.name] = after;
    }
    return body;
}
