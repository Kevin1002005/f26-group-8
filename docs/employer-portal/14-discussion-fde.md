# Discussion round: Forward Deployed Engineer on plan v1

A3/C1: side with Security but smaller build. Hiding a live listing while an edit waits makes it 404 by link: breaks students' saved tracker links and punishes fixing a pay typo. Smallest fix: one jobs column pending_changes (jsonb), not a shadow copy: owner edits go there; public column lists + openJobs cache never read it; admin approve applies it in one update checked against the version read (.eq); approved text stays live. Deadline, pause, close instant.

A4/C9: keep Pause (against the PM's cut; Kevin asked). Paused by link: "Not accepting applications right now" (approved content, same risk as closed), not 404. Accept Security H2: admin takedowns 404 and clear tracker links.

A6: fine, plus (1) show "3 of 3 waiting for review" before the cap; (2) banner with expected wait, what we check, team contact email; (3) change A14: admin page "Email this employer" button opening a prefilled email from the team inbox ($0, one click by a person); in-app only means a bakery owner who never logs back in never learns they were approved.

A8 too broad: first employers are Oasis founders and lab staff who already have student accounts (often Google) and can't make a separate account without a second Google account. Accept Security's minors concern: refuse conversion when the profile says high school; require the 18+ checkbox; allow college or empty profiles to convert with a warning that student pages go away.

A11/C4: a required https link shuts out the bakery. Accept banning phone numbers and typed emails in text (off-site contact with minors). Smallest fix: apply method = https link OR "Apply by email", where that email is the admin-checked business email stored once and shown as an email Apply button, never typed into listing text. "No website? Make a free Google Form" hint; Google Forms flagged, never blocked. PM: company website optional; any https page as proof (Google Maps, Yelp, Instagram, campus department page).

C2: agree: allow Gmail and flag; a flag means "an admin looks", never auto-reject.

A12: 20+ fields lose the bakery. One screen: title, type, level, description; paid + pay, location + setting, deadline, hours + start date; the apply method; minimum age whenever level includes high school (work-permit rules). Everything else under collapsed "More details (optional)"; co-op term only for co-ops. Browser draft copy as they type. "Duplicate" on closed listings.
