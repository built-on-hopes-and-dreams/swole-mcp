# 0092 — A consent screen says what is kept and what for; the rest is one tap away

**Date:** 2026-12-30 · **Status:** accepted · **Changes:** 0057 (the notice's text, and what a build without contacts shows)

## Context
"these are requirements leak. soo much detail, i need almost none of these only whats needed from a user point of view" (the user, on the Lifestyle consent).
The Digital Personal Data Protection Rules 2025, rule 3 (Gazette of India, 13 November 2025, https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf; in force eighteen months later, so in May 2027) ask that a
notice can be understood on its own, in clear and plain language, with an itemised description of the data, its purposes and what they enable, and the link and other means by which one withdraws, uses one's rights and complains to the Board.

## Decision
- **On the screen**: each item of data with its purpose in a few words, one line on who else sees it and where to stop, and the button. **One tap away** ("Your rights"): what withdrawing does, seeing, correcting, exporting and erasing, and the Board.
- **What a build doesn't have, it doesn't mention.** The grievance contact and the privacy policy show once they are set (EXPO_PUBLIC_GRIEVANCE_CONTACT, EXPO_PUBLIC_PRIVACY_POLICY_URL). "Not set yet" told users about our work, not about their data. Both are
  needed before rules 3 and 9 are in force and before a Play listing.
- **A change of words doesn't ask again.** A notice's `covers` names earlier versions about the same data and purposes; a consent to one holds, on the phone and in `give_consent`. `give_consent` records the version the user was shown, so one given offline before an update still
  lands: that is the record being true, not an old way kept beside a new one (0031). A change of data or purpose leaves `covers` empty, and is asked.
- **Elsewhere**: a line that explains how a figure is worked out, what the app will do next or which rule applies goes, or becomes a few words. What someone needs so as not to lose something (the photo phrase, deleting an account) stays, as do licences that ask to be named.
