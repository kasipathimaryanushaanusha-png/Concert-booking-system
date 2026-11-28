# PROMPTS.md

Where the AI (Claude) was wrong, and what I did about it.

## 1. Wrong folder instruction
- **What the AI said:** To add the page, right-click "public" and choose New File.
- **What went wrong:** "public" had been created as a file, not a folder. A file has no "New File" option, so the step could not work. The AI first repeated the instruction before noticing.
- **What I did:** I sent a screenshot. I deleted the file "public", made a real folder with New Folder, and put index.html inside it.
- **Lesson:** I check the icon in the Explorer (file or folder) before following a step.

## 2. Button name clashed with the browser
- **What the AI wrote:** A page whose "Create event" button called a function named `createEvent`.
- **What went wrong:** Browsers already have a built-in `document.createEvent`. The click ran that one, so nothing happened and no message showed.
- **What I did:** I opened the browser Inspect panel and read the red error. I renamed the function to `makeEvent` in the HTML and tested again: "Event created." appeared.
- **Lesson:** I read the real browser error instead of guessing.

## 3. Guessing without seeing my code
- **What the AI did:** It wrote the page without seeing my route code, so it guessed field names (for example the event name and hold quantity).
- **What I did:** I tested every step in the page (sign up, create event, hold, confirm, cancel) locally and on the live link before trusting it.

## 4. Cancel button on already-cancelled bookings
- **What the AI wrote:** A "My bookings" list that shows a Cancel booking button on every booking.
- **What went wrong:** After I cancelled a booking, the page still showed the Cancel button next to "Status: cancelled".
- **What I did:** I noticed it while testing the cancel flow on my laptop. I will hide the button for cancelled bookings, and the server must still reject a second cancel, because the page alone can't be trusted.