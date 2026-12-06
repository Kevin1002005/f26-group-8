// DataPolicy.jsx is the Privacy Policy (yoursite.com/privacy-policy).
// (The file is named so that ad and cookie-banner blockers leave it alone: their lists block
// files named like "PrivacyPolicy.js" or "CookiePolicy.js", which would stop the page loading.)
// Everything it says was checked against what the site really does (2026-11-16, the AI section again 2026-11-17,
// and the Feed, Network, Messages, and public profiles taken out 2026-11-22; employer accounts
// added 2026-12-05, from the employer-portal plan: what they give us, who sees it, and that
// employers still see nothing about students):
// weekly Apply press totals, no ads, no trackers, no cookies. The facts it's built from (who runs
// the site, the contact email, the services we use) are in data/legal.js; anything
// not decided yet shows as a highlighted [To fill in: ...].
// IMPORTANT: if the site starts collecting something new, or uses a new service,
// update this page AND data/legal.js (and bump policyVersion there).
// The layout is components/LegalPage.jsx; the styles are in index.css, "Legal pages".

// Link goes to another page of the site without reloading everything.
import { Link } from "react-router";
// The shared layout, a fact-or-placeholder, and "needs legal review" notes
import LegalPage, { Fill, Review } from "../components/LegalPage.jsx";
// The facts (who we are, contact, services)
import { legal, services } from "../data/legal.js";

// The contact email as a link, or a placeholder while it's not decided
function ContactEmail() {
  return legal.privacyEmail
    ? <a href={"mailto:" + legal.privacyEmail}>{legal.privacyEmail}</a>
    : <Fill value={null} what="the privacy contact email" />;
}

// The sections, in order. id is the "#..." that jumps to each one
const sections = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <>
        <p>
          ScoutSearch is a website where high school and college students find internships, co-ops,
          research positions, and programs, keep track of their applications, and build a resume. Employers
          can make an account too, to post positions for students. It's run
          by <Fill value={legal.operator} what="who runs ScoutSearch (a person, team, or organization)" />.
        </p>
        <p>Questions about this policy or your information: <ContactEmail />.</p>
      </>
    ),
  },
  {
    id: "what-we-collect",
    title: "What we collect",
    body: (
      <>
        <h3>What you give us</h3>
        <ul>
          <li><strong>Your account:</strong> you log in with Google ("Continue with Google"), which gives us your email address, name, and profile picture. We never see your Google password. (Accounts made with an email and password before we switched to Google-only log in still have that password kept by Supabase, our login service, only as a scrambled "hash" that can't be turned back into the password.)</li>
          <li><strong>Your profile:</strong> what you fill in on the welcome guide or on My info: your name, whether you're in high school or college, school, graduation year, major, city, what kind of position you're looking for, and your skills.</li>
          <li><strong>Your Application tracker:</strong> the jobs you save, which column each one is in, your notes and details on them (a link, a short status, the date you applied), and any jobs you add from other websites.</li>
          <li><strong>Your resumes:</strong> whatever you type into the Resume builder (you can keep up to 5, each with a name only you see), like your name, contact details, education, experience, projects, and skills. Please don't put very sensitive information (like a Social Security number) in it: a resume never needs it.</li>
          {/* (2026-12-05) employer accounts: the company profile (employer_profiles and
              profiles.company_name), the 18-or-older box's date, and our reviewers' notes */}
          <li><strong>If you have an employer account:</strong> your organization's name, website, industry, description, size, and headquarters (city and state); a contact name, and, if you give them, a business email and phone number; when you agreed to the rules for employers; and the listings you post. When our reviewers check your organization or a listing, we also keep their decision and any note (like what needs to change).</li>
        </ul>
        <h3>What's collected automatically</h3>
        <p>
          Like every website, the companies that host ours (see "Who handles your information") receive
          each request your browser sends: your IP address, your browser and device type, the page or
          feature asked for, and the time. They keep this in short-term logs, which help keep the site
          running and safe.
        </p>
        <p>
          We count how many times the Apply button is pressed on each employer listing in a week,
          starting Monday in Boston time. The count stores the listing, the week, and the total.
          It can include repeat presses and tells us nothing about who applied. We don't use
          advertising, tracking pixels, or session recording, and we don't collect your precise location.
        </p>
        <h3>What's saved in your browser</h3>
        <p>
          The site saves a few things in your own browser so it works (like staying logged in). It sets no
          cookies. The full list is in the <Link to="/cookie-policy">Cookie Policy</Link>.
        </p>
      </>
    ),
  },
  {
    id: "how-we-use-it",
    title: "How we use it",
    body: (
      <>
        <ul>
          <li>To run your account and the features you use: logging in, saving your profile, tracker, and resumes, and showing them on any device you log in on.</li>
          <li>For employer accounts: to check that your organization is real and that each listing follows our rules before students see it, to show your approved listings, and to contact you about your account or listings.</li>
          <li>To keep the site secure and working, for example by finding and stopping misuse.</li>
        </ul>
        <p>
          We don't sell your personal information, rent it, or share it for advertising. We don't build
          profiles of you for ads, and the site makes no automatic decisions about you.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "AI",
    body: (
      <>
        <p>
          ScoutSearch doesn't use AI on your profile, resume, or tracker, and none of them is sent to
          an AI service or used to train AI.
        </p>
        <p>
          We do use a free AI model (Google's Gemini) to read <strong>public job posts</strong>: it tags which
          majors each job fits and which skills it names, which helps sort jobs by best fit. Only the job post is
          sent (its title, company, and description, the same words anyone can read on the job site). Nothing
          about you is sent: matching jobs to your profile happens on our own server.
        </p>
        {/* (2026-12-05) employer listings go to the same tagging, but only once approved
            (backend/src/ai-tags.ts only reads open listings) */}
        <p>
          <strong>Listings employers post here</strong> are tagged the same way, once a reviewer has approved
          them: the listing's words (like its title, company name, and description) are sent to Gemini. Nothing
          else from an employer account is sent (not the contact name, email, or phone number). Because we use
          Gemini's free service, Google may use those words to improve its products, the same as for every
          public job post.
        </p>
        <p>
          <strong>"Search the web"</strong> on Opportunities is the one time words of yours go to an AI, and only
          when you press it. The words you typed in the search bar are sent to Google's Gemini, which looks for
          matching postings on the web. Nothing else is sent: not your profile, resume, name, or email. Because we
          use Gemini's free service, Google may use those search words to improve its products, and its reviewers
          may read them, so don't type personal details in the search bar. The postings it finds are checked on
          the hiring site, then added to ScoutSearch for everyone, without saying who searched. We use your profile
          only on our own server, to show how well each one fits you.
        </p>
        <p>
          If we ever add an AI feature that uses more of your information (like suggestions for your resume),
          we'll update this policy first and say exactly what's sent and to whom.
        </p>
      </>
    ),
  },
  {
    id: "who-handles-it",
    title: "Who handles your information",
    body: (
      <>
        <p>These companies run parts of ScoutSearch for us, and only handle your information to do that:</p>
        <ul>
          {services.map((service) => (
            <li key={service.name}>
              <strong>{service.name}:</strong> {service.what} Servers in: <Fill value={service.region} what={service.name + "'s region"} />.
              {/* most link to the service's privacy policy; one can name its own page (linkText) */}
              {" "}<a href={service.link} target="_blank" rel="noopener noreferrer">{service.linkText ?? service.name + "'s privacy policy"} (opens in a new tab)</a>
            </li>
          ))}
        </ul>
        <h3>Job listings</h3>
        <p>
          The jobs on Opportunities come from employers' public job boards (Greenhouse, Lever, Ashby, SmartRecruiters, and Workable), public lists (USAJOBS, the National Science Foundation's ETAP, precollege-finder, and the SimplifyJobs, vanshb03, CO0Oper, and SpeedyApply lists on GitHub), and job search services (JSearch and Adzuna).
          Our server downloads those listings; it doesn't send them anything about you. Employers can also post
          listings on ScoutSearch themselves, and a person on our team checks each one before students see it.
          When you press Apply, you go to the employer's own site or form, and their privacy policy applies there.
        </p>
        {/* The promise to students. Employer accounts (2026-12-05) don't change it: there's no
            route that gives an employer anything about a student. Before ANY count of saves,
            views, or Apply presses is shown to employers, this paragraph has to change first */}
        <p>
          <strong>Nothing you save is shown to other people, and employers never learn who you are from
          us.</strong> Other people on ScoutSearch, employers included, can't see your profile, your tracker, or
          your resumes. We never tell an employer which students looked at, saved, or applied to their listings.
          Employers can see their weekly Apply button press totals. We show "fewer than 5" for totals below five.
          Presses on a listing by its own employer are excluded when they're logged in.
          When you apply, you do it on the employer's own site or form, and only what you send there reaches
          them. We'd only share information if the law requires it, for example a valid court order.
        </p>
        {/* (2026-12-05) who sees what an employer account gives us (decision D12) */}
        <h3>Employer accounts</h3>
        <ul>
          <li><strong>Our reviewers</strong> (people on the ScoutSearch team) see everything in an employer account, including the email address it logs in with, so they can check that the organization is real.</li>
          <li><strong>Students and the public</strong> see your approved listings and, from your company profile, your organization's name and that it's verified, your website domain, description, and headquarters.</li>
          <li><strong>Never shown publicly:</strong> the contact name, business email, phone number, and the email address your account logs in with.</li>
        </ul>
        <p>
          ScoutSearch used to have a Feed, where students could post, comment, like posts, and follow each other.
          It was taken out in November 2026, and everything posted there (posts, comments, likes, and follows)
          was deleted from our database.
        </p>
      </>
    ),
  },
  {
    id: "legal-bases",
    title: "Legal bases (EU and UK)",
    body: (
      <>
        <p>Where the EU or UK GDPR applies, we use your information because:</p>
        <ul>
          <li>it's needed to give you the account and features you signed up for (a contract), or</li>
          <li>it's in our legitimate interest to keep the site secure (the hosting logs).</li>
        </ul>
        <Review>whether the GDPR applies to ScoutSearch at all, and whether these bases are the right ones.</Review>
      </>
    ),
  },
  {
    id: "how-long",
    title: "How long we keep it",
    body: (
      <ul>
        <li>Your account, profile, tracker, and resumes: until you delete them or your account. Deleting your account removes all of them from our database right away.</li>
        {/* (2026-12-05) employer accounts. The review record is the admin_actions table:
            its account link is cleared on delete, but the name and note stay. For a turned-down
            or suspended account only, the employer's login email stays too
            (admin_actions.employer_email, added after the security review so an account that
            deletes itself and signs up again can be recognized) */}
        <li>An employer account's company profile and listings: until the account is deleted. Deleting it removes the company profile and every listing it posted, right away.</li>
        <li>Our reviewers' records: when a reviewer checks an employer or a listing, we keep what they decided, when, and any note, with the organization's or listing's name. When we turn down or suspend an employer account, that record also keeps the email address the account logs in with. These stay after an account is deleted (no longer linked to it), so we can show who decided what, and so an organization we stopped for breaking our rules can't simply sign up again. Ask us to delete them (see "Contact us") and we will, unless we need them to keep students safe (for example, for an account we suspended).</li>
        <li>Hosting logs: for as long as each hosting company keeps them (see their privacy policies above).</li>
        <li>What's saved in your browser: until you log out, delete your account, or clear this site's data (the <Link to="/cookie-policy">Cookie Policy</Link> says which is which).</li>
      </ul>
    ),
  },
  {
    id: "security",
    title: "How we keep it safe",
    body: (
      <>
        <ul>
          <li>Every connection is encrypted (HTTPS).</li>
          <li>The database is locked: only our own server can change anything in it, nobody can read another person's information, and our server only ever touches the logged-in person's own.</li>
          <li>Our secret keys stay on our server, never in the website.</li>
          <li>Supabase handles passwords and stores them only as hashes.</li>
          <li>The website uses strict security settings that stop other sites' code from running on it.</li>
        </ul>
        <p>No system is perfectly secure, but we work to protect your information and fix problems quickly.</p>
        <Review>whether a written information security program is required under Massachusetts 201 CMR 17.00 for the information we hold, and what it must contain.</Review>
      </>
    ),
  },
  {
    id: "where-its-stored",
    title: "Where it's stored",
    body: (
      <>
        <p>
          Your information is stored on the servers of the companies listed above, in the regions shown there.
          If you use ScoutSearch from another country, your information goes to those servers.
        </p>
        <Review>what's needed for transfers from the EU or UK (for example, Standard Contractual Clauses in each company's data processing terms).</Review>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <>
        <p>
          ScoutSearch is for students {legal.minimumAge} and older. It isn't meant for children under{" "}
          {legal.minimumAge}, and we don't knowingly collect their information. If you think a child under{" "}
          {legal.minimumAge} has made an account, contact us (<ContactEmail />) and we'll delete it. Employer
          accounts are only for adults (18 or older).
        </p>
        <Review>COPPA (children under 13), and state laws with extra rules for teenagers' information, since many users are in high school.</Review>
      </>
    ),
  },
  {
    id: "your-rights",
    title: "Your rights and privacy requests",
    body: (
      <>
        <p>You can do most of this yourself, right away, on the <Link to="/settings#privacy">Settings page (Privacy &amp; data)</Link>:</p>
        <ul>
          <li><strong>See and take your information:</strong> "Download my data" gives you a file with everything saved with your account (for an employer account, that includes the company profile and listings). It also includes any reports you filed.</li>
          <li><strong>Delete it:</strong> "Delete my account" deletes your account, profile, tracker, and resumes (for an employer account: the company profile and its listings too).</li>
          <li><strong>Correct it:</strong> change your profile (on My info), resumes, and tracker any time. To change your account's email, contact us. Employers can change their company profile, except that once we've verified an organization, only we can change its name, website, description, and headquarters: contact us.</li>
        </ul>
        <p>
          For anything else (for example, if you can't log in, you object to how we use your information, or
          you have a question), email <ContactEmail />. We'll check it's really you, usually by replying to
          your account's email address, and answer within <Fill value={legal.requestResponseTime} what="how soon requests get an answer" />.
          You won't be treated differently for using any of these rights.
        </p>
      </>
    ),
  },
  {
    id: "california",
    title: "California residents",
    body: (
      <>
        <p>
          The information we collect is described in "What we collect": identifiers (like your email),
          education and work details you put in your resume, hosting logs, and, for employer accounts,
          business details and contact information. We don't sell or share personal
          information (as the California Consumer Privacy Act defines those words), and we don't use sensitive
          personal information for anything beyond running the site. You have the right to know, delete, and
          correct your information (see "Your rights"), and to not be treated differently for asking.
        </p>
        <Review>whether the CCPA applies to ScoutSearch (it covers businesses above certain size thresholds), and whether CalOPPA requires anything more.</Review>
      </>
    ),
  },
  {
    id: "global-privacy-control",
    title: "Global Privacy Control",
    body: (
      <p>
        Global Privacy Control (GPC) is a browser setting that asks websites not to sell or share your
        information. We already don't, so there's nothing for it to turn off. If that ever changes, we'll treat
        GPC as a request to opt out.
      </p>
    ),
  },
  {
    id: "eu-uk",
    title: "EU and UK residents",
    body: (
      <p>
        If the GDPR or UK GDPR applies to you, you also have the right to restrict or object to how we use your
        information, and to complain to your country's data protection authority. To use these rights, email{" "}
        <ContactEmail />.
      </p>
    ),
  },
  {
    id: "breaches",
    title: "If there's a data breach",
    body: (
      <>
        <p>
          If a security breach affects your personal information, we'll tell you and the authorities as the law
          requires (including Massachusetts General Laws chapter 93H).
        </p>
        <Review>who is responsible for sending notices, and the steps and deadlines to follow.</Review>
      </>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <p>
        Write to <Fill value={legal.operator} what="who runs ScoutSearch" /> at <ContactEmail />.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        When this policy changes, we'll update the version and date at the top. For big changes, we'll also tell
        you on the site before they take effect.
      </p>
    ),
  },
];

function DataPolicy() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro="What ScoutSearch collects, why, who handles it, and how you can see, take, or delete it. Short version: we only keep what the site needs to work for you, and we don't sell it or use it for ads."
      sections={sections}
    />
  );
}

export default DataPolicy;
