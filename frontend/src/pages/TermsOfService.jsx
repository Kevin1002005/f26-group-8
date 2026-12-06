// TermsOfService.jsx is the Terms of Service (yoursite.com/terms-of-service): the rules
// for using ScoutSearch. It's a structured draft: the facts it needs (who runs the site,
// which laws apply) are in data/legal.js, and the parts marked "Needs legal review"
// must be checked by someone who knows the law before anyone relies on them.
// 2026-12-05: employer accounts were added, so "Job listings" now tells the two kinds of
// listings apart, and the new "For employers" section has the rules for employers and their
// listings. (The Report button and Apply-button counts come later, each with its own wording)
// The layout is components/LegalPage.jsx; the styles are in index.css, "Legal pages".

// Link goes to another page of the site without reloading everything.
import { Link } from "react-router";
// The shared layout, a fact-or-placeholder, and "needs legal review" notes
import LegalPage, { Fill, Review } from "../components/LegalPage.jsx";
// The facts (who runs the site, the contact email, which laws apply, the youngest age)
import { legal } from "../data/legal.js";

const sections = [
  {
    id: "about",
    title: "About these terms",
    body: (
      <p>
        These terms are an agreement between you and <Fill value={legal.operator} what="who runs ScoutSearch" />,
        which runs ScoutSearch. By making an account or using the site, you agree to them. Our{" "}
        <Link to="/privacy-policy">Privacy Policy</Link> explains how we handle your information.
      </p>
    ),
  },
  {
    id: "who-can-use-it",
    title: "Who can use ScoutSearch",
    body: (
      <>
        <p>You must be at least {legal.minimumAge} years old to make an account.</p>
        {/* <a href="#..."> jumps to a section further down this same page */}
        <p>
          An employer account is only for someone 18 or older who is allowed to post positions for the
          organization they name (see <a href="#for-employers">For employers</a>).
        </p>
        <Review>whether users under 18 need a parent's or guardian's permission, and how to ask for it.</Review>
      </>
    ),
  },
  {
    id: "your-account",
    title: "Your account",
    body: (
      <ul>
        <li>Give accurate information, and keep the Google account you log in with secure.</li>
        <li>One person per account. You're responsible for what happens on yours.</li>
        <li>If you think someone else got into your account, secure your Google account (change its password) and tell us.</li>
      </ul>
    ),
  },
  {
    id: "using-the-site",
    title: "Using the site",
    body: (
      <>
        <p>Please don't:</p>
        <ul>
          <li>pretend to be someone else;</li>
          <li>harass, threaten, or harm other people;</li>
          <li>try to get into other people's accounts or information, or around the site's security;</li>
          <li>overload, break, or copy the site in bulk (for example with automated scraping);</li>
          <li>use the site for anything illegal.</li>
        </ul>
      </>
    ),
  },
  {
    id: "job-listings",
    title: "Job listings",
    body: (
      <>
        <p>ScoutSearch has two kinds of listings:</p>
        <ul>
          <li>
            <strong>Listings we collect</strong> from employers' public job boards and other public lists (and
            examples we made up to show how the site works). We can't check these one by one.
          </li>
          <li>
            <strong>Listings employers post here.</strong> A person at ScoutSearch checks the employer, and then
            each listing, before students can see it (see <a href="#for-employers">For employers</a>).
          </li>
        </ul>
        <p>
          Either way, we don't employ you, and a check isn't a guarantee: we can't promise a listing is accurate,
          safe, or still open. You apply on the employer's own site or form, under their terms.
        </p>
        {/* Safety tips for students. "To apply" matters: once someone is really hired, an
            employer does need some of these, for tax and payroll forms */}
        <p><strong>Stay safe.</strong> A real employer will never ask you to:</p>
        <ul>
          <li>pay anything to apply or to get the job (like a fee for training, equipment, or a background check);</li>
          <li>give your Social Security number, bank details, or ID to apply (once you're really hired, an employer needs some of these for tax and payroll forms);</li>
          <li>move to WhatsApp, Telegram, or another chat app to talk about the job.</li>
        </ul>
        <p>
          If a listing or an employer asks for any of these, stop, don't send anything, and tell us
          (see <a href="#contact">Contact us</a>).
        </p>
      </>
    ),
  },
  {
    // (2026-12-05) The rules for employer accounts and their listings (decisions D10-D15 and
    // D22 in the employer-portal plan). A person checks every listing against these before
    // students see it
    id: "for-employers",
    title: "For employers",
    body: (
      <>
        <p>
          Organizations can make an employer account to post positions for students. A person at ScoutSearch
          checks every employer, and then every listing, before students can see it.
        </p>
        <h3>Your employer account</h3>
        <ul>
          <li>You must be 18 or older, and allowed to post positions for the organization you name.</li>
          <li>Keep your company profile accurate: your organization's real name, a real website or public page for it, and true details about it.</li>
          <li>Nothing you post is shown to students until we've checked your organization, and then that listing.</li>
        </ul>
        <h3>Rules for listings</h3>
        <p>Many students on ScoutSearch are under 18. Every listing must:</p>
        <ul>
          <li>be for a real, lawful position with your organization;</li>
          <li>follow child labor laws and pay laws for students under 18 (like limits on hours and on kinds of work, and minimum wage where it applies);</li>
          <li>follow equal opportunity laws: never turn people away because of race, color, religion, sex, national origin, disability, or anything else the law protects;</li>
          <li>never charge students or cost them money: no fees to apply, train, or start, no deposits, and nothing they have to buy;</li>
          <li>never ask students for a Social Security number, bank or payment details, or ID documents to apply;</li>
          <li>leave out contact details: no email addresses, phone numbers, or ways to talk off the site (like WhatsApp or Telegram). Students apply through your own apply link: your website, or a free online form.</li>
        </ul>
        <p>
          When students apply through your link, what they send goes to you, not to us. Handle it lawfully and
          carefully, keeping in mind that many of them are under 18.
        </p>
        <h3>What we may do</h3>
        <ul>
          <li>Reject, edit, hide, or remove any listing, for example if it breaks these rules or could put students at risk. A listing you change may be checked again before students see it.</li>
          <li>Suspend or close an employer account that breaks these terms. Its listings are taken down.</li>
        </ul>
        <h3>Your listings are public</h3>
        <p>
          Once we approve a listing, anyone can see it on ScoutSearch, with or without an account, along with
          your organization's name and verified status, website domain, description, and headquarters. You keep the rights to what you
          post. You let us show it on ScoutSearch, and send its words to an AI service (Google's Gemini) to tag
          which majors and skills it fits, the same way we tag the listings we collect from other sites.
        </p>
        <p>
          We never share students' information with you: you can't see their profiles, resumes, or trackers,
          and we never tell you which students looked at, saved, or applied to your listings. You only hear from
          a student who applies through your link. The Applicants page shows weekly Apply button presses
          for your listings and displays "fewer than 5" for totals below five. A press does not confirm an application.
        </p>
        <Review>
          the rules for employers and listings, the permission employers give us to show and tag their
          listings, and whether employers should agree to anything more about handling applicants' information.
        </Review>
      </>
    ),
  },
  {
    id: "your-content",
    title: "Your content",
    body: (
      <>
        <p>
          Your profile, resumes, notes, and tracker are yours. You let us store them and show them to you so the
          site can work, and nothing more: no other ScoutSearch user sees them. You're responsible for what you put in them. You
          can download or delete all of it any time on the <Link to="/settings#privacy">Settings page</Link>.
        </p>
        {/* (2026-12-05) the one exception: what employers post is meant to be seen */}
        <p>
          With an employer account, your approved listings and the public parts of your company profile are the
          exception: they're shown to everyone (see <a href="#for-employers">For employers</a>).
        </p>
      </>
    ),
  },
  {
    id: "our-content",
    title: "Our content",
    body: (
      <p>
        The ScoutSearch name, logo, design, and code belong to <Fill value={legal.operator} what="who runs ScoutSearch" />.
        Parts of the site use free, open-source work under their own licenses, like the resume layout (based
        on Jake's Resume, MIT License), the fonts (SIL Open Font License), and the code libraries listed
        in the <a href="/third-party-licenses.txt">open-source licenses</a>.
      </p>
    ),
  },
  {
    id: "ending-your-account",
    title: "Ending your account",
    body: (
      <>
        <p>
          You can delete your account any time on the Settings page. Deleting an employer account also deletes
          its company profile and its listings. We may suspend or close accounts that break these terms.
        </p>
        <Review>when and how accounts may be suspended, and whether users get notice first.</Review>
      </>
    ),
  },
  {
    id: "disclaimers",
    title: "No guarantees",
    body: (
      <>
        <p>
          ScoutSearch is provided "as is". It may sometimes be unavailable, and it may have mistakes. Keep your own
          copy of anything important (the Resume builder downloads a PDF, and Settings downloads all your data).
        </p>
        <Review>the exact wording of this disclaimer.</Review>
      </>
    ),
  },
  {
    id: "liability",
    title: "Limits on liability",
    body: (
      <Review>
        whether and how far liability is limited, and the exact wording. Nothing should be written here until
        that's decided.
      </Review>
    ),
  },
  {
    id: "disputes",
    title: "Disputes and which laws apply",
    body: (
      <>
        <p>
          These terms follow the laws of <Fill value={legal.governingLaw} what="which place's laws apply" />. If
          there's a problem, please contact us first so we can try to sort it out.
        </p>
        <Review>the governing law, and how disputes are resolved (and where).</Review>
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        When these terms change, we'll update the version and date at the top, and tell you on the site before
        big changes take effect.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <p>
        Questions about these terms:{" "}
        {legal.privacyEmail
          ? <a href={"mailto:" + legal.privacyEmail}>{legal.privacyEmail}</a>
          : <Fill value={null} what="the contact email" />}
        .
      </p>
    ),
  },
];

function TermsOfService() {
  return (
    <LegalPage
      title="Terms of Service"
      intro="The rules for using ScoutSearch: who can use it, what's expected of you, and what we can and can't promise."
      sections={sections}
    />
  );
}

export default TermsOfService;
