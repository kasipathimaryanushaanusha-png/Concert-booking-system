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

## 5. Told me to press F12, which turned on airplane mode
- **What the AI said:** To see the browser error, press the F12 key.
- **What went wrong:** On my HP laptop the top-row F12 key is also the airplane mode key. It switched on airplane mode and cut my Wi-Fi.
- **What I did:** I pressed the key again to turn airplane mode off, and opened the Inspect panel by right-clicking the page instead.
- **Lesson:** Keyboard shortcuts differ between laptops, so I check them before pressing.

## 6. Sent the page code as a file I could not use
- **What the AI did:** It gave me index.html as a downloadable file card.
- **What went wrong:** I was chatting on my phone and writing code on my laptop, so I could not copy the file into VS Code. I asked again, and it had to paste the full code in the chat.
- **What I did:** I copied the code from the chat and pasted it into index.html, then checked that it ended with the closing html tag.
- **Lesson:** I tell the AI which device I am using before it chooses how to give me code.s