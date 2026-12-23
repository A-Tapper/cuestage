# What this repo does

CoreStudio helps a product manager prepare slides on a laptop, save an approved copy to a team workspace and run a live presentation. A personal agent uses a Skill (instructions and an offline checker) and MCP (a set of tools the agent can call). I assumed one Node process with a local SQLite database, two administrators, a few dozen authors and two meetings with tens of people each.

This is the audit of commit `f0e8bbe`. File and line references point to that version. The fixes and test results below belong to the follow-up work. The assumed load is a design target, not a measured capacity.

## Must fix

1. **Private attachments were available outside the presentation** (`apps/server/src/index.ts:283–343`)
   - **What this is** — The server sends the pictures and videos used on slides.
   - **Problem** — A signed-out browser could fetch a private picture by its file address. The response also allowed shared caches to keep it for a year.
   - **Fix** — Record who uploaded each file. Check the uploader, actual slide attachments, access to the deck and live status for full and partial requests. Prevent shared storage of the response.
   - **If we skip it** — Closing the meeting or removing a collaborator leaves a second way to read the file.

2. **A viewer could receive presenter data** (`apps/server/src/index.ts:365–377`, `apps/server/src/realtime/socketGateway.ts:255–269,466–477,553–562`)
   - **What this is** — Joining a room loads slides over HTTP. The open connection then receives changes.
   - **Problem** — In classic mode a viewer received speaker notes and quiz answers from the public page or a later update. The first live message and subsequent messages used different rules.
   - **Fix** — Apply the same audience view to the public page, initial connection and updates, including changes to the welcome screen. Keep the full version on authorized presenter connections.
   - **If we skip it** — A viewer can see private notes or the answer before voting.

3. **Two tabs could overwrite a draft** (`apps/web/src/local/storage.ts:45–64`, `apps/web/src/local/LocalEditor.tsx:165–180`)
   - **What this is** — The editor saves a draft to the browser automatically.
   - **Problem** — Open it twice. Add notes in one tab, then edit the title in the other. Both saves report success, yet the notes disappear.
   - **Fix** — Compare revisions during the same database operation as the write. If another tab has saved first, keep the second edit in a separate copy and tell the author.
   - **If we skip it** — Authors can lose work without a warning.

4. **Answers could change meaning after voting** (`apps/server/src/state/deckStore.ts:659–676,852–865,1139–1154`)
   - **What this is** — Votes store an option number. A quiz also uses the clock to award points.
   - **Problem** — Vote for the first option and reverse the order. The same vote now points to a different answer. Changing the question or scoring rules also changes the meaning of past results.
   - **Fix** — Check every save path before writing. Protect questions, choices, answer keys and scoring while results exist. Allow an explicit reset or a new activity.
   - **If we skip it** — The final report can say the audience chose something it never voted for.

5. **Room records survived deletion** (`apps/server/src/state/deckStore.ts:478–491`, `apps/server/src/index.ts:541–557`)
   - **What this is** — One presentation owns votes, questions, scores and live state.
   - **Problem** — Deleting a presentation left votes, names and questions in other database tables. Classic mode also kept an open room.
   - **Fix** — Remove the presentation and its exact room records in one transaction. Close the room and its connections after success. Preserve everything if a write fails.
   - **If we skip it** — Participant information remains after the author removes the presentation.

6. **The agent could send a personal key to the wrong address** (`apps/mcp/src/apiClient.ts:8–24`)
   - **What this is** — The agent needs a Studio address and a personal key.
   - **Problem** — With a key and no address, the client selected a default service on the laptop. That service would receive the key on the first request.
   - **Fix** — Require an explicit Studio address with a personal key. Keep the default for classic local use.
   - **If we skip it** — A configuration mistake could give a key to another local service.

7. **A team prompt bypassed local review** (`apps/mcp/src/index.ts:155–185,264–287,449–471`)
   - **What this is** — The agent offers a built-in command for starting a presentation.
   - **Problem** — The first instruction created a server presentation. The team tools also accepted a request to open it to everyone without the separate confirmation used for starting a show.
   - **Fix** — Start with a local file and preview. Require confirmation for open creation, public import and access changes in team mode. Check the request in Studio as well.
   - **If we skip it** — A draft can leave the laptop or reach other people before review. Confirmation is an explicit tool input. It cannot prove a person approved the request.

8. **Accepting one edit also changed another title** (`apps/web/src/local/review.ts:27–43,67–76`)
   - **What this is** — The review dialog assigns a key to each proposed edit.
   - **Problem** — A slide can have the ID `project`. Its title and the presentation title both received the key `project:title`.
   - **Fix** — Use a separate prefix for presentation properties that a slide ID cannot contain.
   - **If we skip it** — Accepting one change can apply an unchecked edit too.

9. **Reading an image could undo typing** (`apps/web/src/local/Fields.tsx:171–177`, `apps/web/src/local/LocalEditor.tsx:235–246`)
   - **What this is** — The browser finishes reading a selected image after the file picker closes.
   - **Problem** — Start reading a file and change the title before it finishes. The old title came back when the image appeared.
   - **Fix** — Apply only the image to the current slide by ID. Ignore earlier reads after switching drafts or choosing another file.
   - **If we skip it** — Editing during a slow read silently loses changes.

10. **Studio ignored valid question edits** (`apps/server/src/state/deckStore.ts:1039–1047`)
    - **What this is** — Studio saves questions in a collection keyed by question ID.
    - **Problem** — Saving an edited collection passed the correct object, but the server only accepted arrays. It reported success with the old questions.
    - **Fix** — Accept the keyed format for polls and quizzes and apply the vote protection before saving.
    - **If we skip it** — An author can rehearse one question and show a different one.

11. **A failed check did not stop publishing** (`apps/mcp/src/index.ts:501–513,580–600`)
    - **What this is** — The checker and publisher are separate agent tools.
    - **Problem** — A quiz with options “A” and “a” failed the checker. The publisher could still create a copy of that project.
    - **Fix** — Run the same check just before sending. Report the slide number and error. Keep warnings advisory.
    - **If we skip it** — A malformed quiz can reach a live meeting.

12. **An unreadable image passed rehearsal** (`packages/shared/src/framework/preflight.ts:59–68`, `apps/web/src/local/ProjectImport.tsx:17–25`, `skills/cuestage/scripts/rehearse.py:50–54`)
    - **What this is** — A local project can hold a picture directly in the slide.
    - **Problem** — A single byte labeled as a PNG passed both agent checks. Chrome could not display it.
    - **Fix** — Check the picture header in the Skill and shared checker. Have the browser decode the whole image before importing or accepting it. Identify the affected slide.
    - **If we skip it** — An author can discover the missing picture during the talk. A header check alone cannot catch every damaged file.

13. **One person appeared twice in the room** (`apps/server/src/state/liveSessionStore.ts:223–249`, `apps/server/src/realtime/socketGateway.ts:494–500,596–602`)
    - **What this is** — Each open browser tab has its own connection.
    - **Problem** — Opening a second tab in the same profile increased attendance. Voting in one tab left the other tab showing an old choice.
    - **Fix** — Count distinct participant IDs and send a choice to that participant's tabs in the same room. Preserve separate results across rooms.
    - **If we skip it** — Attendance is overstated. A participant may try to answer twice. Independent browser profiles still count separately.

14. **The first connection check could fail after a successful install** (`apps/server/src/team/access.ts:226–237`)
    - **What this is** — Studio watches for a new authenticated request from an agent.
    - **Problem** — The installer contacted Studio just before the connection check. A second request within one second left the timestamp unchanged and the page kept waiting.
    - **Fix** — Advance the timestamp on every accepted request, even when the clock returns the same millisecond.
    - **If we skip it** — A new employee can replace a working key or repeat installation needlessly.

15. **The classic deployment script accepted unsafe defaults** (`scripts/deploy.ps1:19–42,85–118`)
    - **What this is** — A PowerShell script copies the classic build to a server.
    - **Problem** — Missing settings could select the example PIN and trust a fingerprint read from the same connection. The password and encoded service settings appeared in process arguments.
    - **Fix** — Require an independently checked fingerprint and a private PIN. Use a temporary password file outside the bundle and pipe the remote commands to the SSH client. Remove temporary files on exit.
    - **If we skip it** — A configuration mistake can expose the presentation controls or credentials.

## Should fix

16. **The agent could start a show but could not close it** (`apps/mcp/src/index.ts:474–499`, `apps/server/src/index.ts:473–490`)
    - **What this is** — The product manager runs the meeting without a helper.
    - **Problem** — A client could call the start tool. Ending that same show required switching to the director page or calling the HTTP API separately.
    - **Fix** — Expose the existing stop action through MCP. In team mode check confirmation for each action and return the new live state.
    - **If we skip it** — Leaving the agent window can leave a session open to viewers.

17. **A green build skipped the team and live paths** (`.github/workflows/ci.yml:16–36`)
    - **What this is** — Continuous integration runs checks when a change targets the main branch.
    - **Problem** — The workflow only ran the older routing and MCP tests after the build. A broken team package, attendance regression or editor conflict would be missed.
    - **Fix** — Run the local, packaged team, room, collaboration and browser checks on the main branch workflow.
    - **If we skip it** — The checks that caught these regressions depend on someone remembering to run them locally.

## Nice to have

18. **Comparison values were hard to read** (`apps/web/src/handoff/HandoffSlide.tsx:120–131,157–172`)
    - **What this is** — Two cards compare changes for phone and desktop users.
    - **Problem** — The numbers appeared in the same small line as each label with most of the card empty. At presentation size the most important comparison was easy to miss.
    - **Fix** — For two short label and value pairs, use an explicit line break to enlarge the comparison. Give short metric captions more room.
    - **If we skip it** — The speaker has to read the values aloud for the comparison to be clear.

19. **An unused second loader and a duplicate database read** (`apps/web/src/store/presentationStore.ts:94–104`, `apps/server/src/realtime/socketGateway.ts:255–269`)
    - **What this is** — The browser joins through the room hook. The server sends a presenter view and an audience view.
    - **Problem** — A repository search found no caller of the older browser loader. Every team update read and parsed the same deck once for each view.
    - **Fix** — Remove the unused loader. Generate both views from one read.
    - **If we skip it** — The unused path can drift and a large deck is parsed twice for every live change.

## Verification

- Two shows used a private database, synthetic input, a director, a stage and three browser profiles. Each recorded two correct answers, one incorrect answer, a question and a reaction. A third session verified agent-controlled shutdown.
- The browser tests cover two-tab editing, delayed image reads, broken imports, onboarding, both roles, file imports, live controls, audience interaction, exports and revocation. The database tests include an injected write failure and a neighboring room with a similar ID.
- Clean builds used Node 22 and 24. The agent installer ran against temporary Codex and Claude profiles. The full product exercise used the Codex registration and a local MCP client. The classic deployment script ran with fake transfer commands and synthetic settings.

**Verdict** — The tested local team workflow passes after the fixes. Validate deployment and capacity on the target infrastructure before opening it to the team.

**Lean** — 11 lines of unused browser code removed. No dependencies removed. One fewer database read per live deck update.

**Not checked** — No production deployment, real company files, model quality benchmark, physical phones, native Microsoft PowerPoint, Windows host, real SSH transfer, load test or hosted CI run. I traced the main data paths and did not read every style rule, illustration, generated file or third-party dependency. Old unlinked files with no recorded owner require the author to upload a fresh copy.
