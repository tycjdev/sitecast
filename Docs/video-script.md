# Video script: "I Built a 4D Construction App with Unreal Engine (Full Build, Free Code)"

Status: **draft v4 for owner review.** Not voiced, not rendered, not published.
Format: one TYCJ long video, about 16 minutes, in 10 parts with YouTube chapters. It opens with Astra's 41-second promo film, then uses real screen footage of Sitecast, code and diagrams. Lively female voice.
Rules: every term is explained before it is used; one idea at a time; synthetic plant only; no company or real project named.
Code: https://github.com/tycjdev/sitecast (said in Part 1 and Part 10, pinned comment, first line of the description).

TTS notes for voicing:
- PRON overrides: BIM, IFC, XER, P6, CPM, DCMA, GPU, CPU, WebRTC, JSON, API, C++ ("C plus plus"), UE (say "Unreal"), Primavera, IfcOpenShell, xerparser ("X E R parser"), NumPy, Node.js. Phonemes, never spaced letters.
- Whisper-check every line before render.

Diagrams (Cloud X Berry style, no characters): D1 the two worlds, D2 the critical path, D3 the workflow, D4 architecture, D5 one click end to end, D6 how the 3D stays fast, D7 a project folder.

---

## Part 1: The promo, then the reveal (0:00 to 1:00)
**Footage, 0:00 to 0:41:** Astra's promo film, used as is: `D:\youtube2\sitecast\promo\premiere\Sitecast-Film.mp4` (its own narration and music).
**Footage, 0:41 to 1:00:** music out; the plain app window on the projects page, then the 3D view with site surroundings on.

> That looked like a product launch. It isn't. Sitecast isn't for sale, and there's no company behind it. It's an open-source project I built on one computer.
>
> And I'm not a software developer. I built it with an AI coding assistant. I decided what it should do, how it should work and what it should look like, and I checked every result. The AI wrote the code.
>
> In this video I'll explain all of it: the problem it solves, how you use it step by step, and exactly how it's built, from the file formats to the game engine. The full code is free on GitHub. Link in the description.

**Chapter:** 0:00 Sitecast in 40 seconds

## Part 2: The problem (1:00 to 2:30)
**Footage:** D1: a 3D model on the left, a long Gantt chart on the right, a gap between them; then the Sitecast view joining them.

> Big construction projects live in two separate worlds.
>
> The first world is the **3D model**. Designers draw every beam, wall, pipe and piece of equipment in a computer model. The industry calls this **BIM**, short for Building Information Modelling. It just means a 3D model where every piece also carries information: what it's made of, how heavy it is, which building and which floor it belongs to.
>
> The second world is the **schedule**. A list of every task on the job, how long each one takes, and which tasks must finish before others can start. Planners usually show it as a **Gantt chart**: one bar per task, along a calendar.
>
> Here's the problem. Planners live in the schedule. Engineers live in the model. Site managers live on site. When someone asks "where will we be in March?" or "why are we late?", the answer is split across two programs that don't talk to each other.
>
> **4D** fixes that. 4D means 3D plus time. You connect every piece of the model to the task that builds it. Then you can move through time and watch the job happen, and see exactly which part of the building is late.
>
> That's what Sitecast does. And it does it in a web browser, so anyone on the project can open it without installing a heavy 3D program.

**Chapter:** 1:00 The problem: model vs schedule

## Part 3: The words you need (2:30 to 3:50)
**Footage:** D2: a small network of task boxes and arrows; the longest chain lights up red. Then the Sitecast Gantt with baseline bars and the data-date line.

> Five more words, and then you'll understand everything in this video.
>
> **Critical path.** Every task has links: this one can't start until that one finishes. Follow every chain of links from the start of the project to the end. The longest chain is the critical path. If anything on it slips by a day, the whole project finishes a day later.
>
> **Float.** Every task that's *not* on the critical path has spare days: it can slip that much without moving the finish date. Lots of float means relaxed. Zero float means critical.
>
> **Baseline.** The original approved plan. You keep it frozen, so you can compare reality against it.
>
> **Data date.** The day the schedule was last updated with real progress. Everything before it is history; everything after it is forecast.
>
> **Revision.** Designs change. A revision is a newer version of the model: some pieces added, some removed, some moved.
>
> That's it. Model, schedule, critical path, float, baseline, data date, revision.

**Chapter:** 2:30 Five words you need

## Part 4: Where the data comes from (3:50 to 5:30)
**Footage:**
- the IFC file in a text editor (scroll the readable lines);
- a title card listing the engineering design programs that export IFC (names only, no logos);
- `Data/generate.py` in the editor, scrolling past `frame()`, `cladding()` and `schedule()`;
- the XER file in a text editor, highlighting the `%T TASK` and `%T TASKPRED` lines.

> On a real project, the model comes from engineering design software. Architects might use Revit or Archicad. Steel detailers use Tekla Structures. Plant engineers use tools like AVEVA E3D or AutoCAD Plant 3D. Every one of them can export the model as an **IFC** file.
>
> IFC is the open, international file format for building models. That's why Sitecast reads IFC: it doesn't care which program drew the model. The steel from one team, the piping from another, the buildings from a third. Export each one to IFC, and Sitecast reads them all.
>
> Here's what an IFC file looks like inside. It's plain text: every line is one thing, like a project, a building, a floor, a beam, and they point to each other by number.
>
> The schedule comes from **Primavera P6**, the planning software most large projects use. It exports an **XER** file. That's plain text too: a set of tables. The task table, with every task's dates and durations. The links table, which says which task must finish before which. The calendar, which says the site works six days a week. And the work breakdown, which groups tasks into areas.
>
> For this video, I couldn't use a real project, so I had a program written that designs one. It's a made-up waste-to-energy plant: a power station that burns city rubbish to make electricity. It has a reception hall for the rubbish trucks, a giant waste pit, the boiler house, the gas-cleaning plant, an eighty-metre chimney, the turbine hall and a huge air-cooled condenser. Three and a half thousand pieces, about forty-six thousand tonnes of steel and concrete.
>
> The same program writes the schedule: 130 tasks and 185 links. And it writes what happened on site: some tasks finished, some running late, a late boiler delivery, a slow steel crew. It also writes a second version of the model, with design changes.
>
> It saves everything in the real formats, IFC and XER, and I check both files with independent tools. So Sitecast doesn't know that the data is made up. It reads them exactly like files from a real project.

**Chapter:** 3:50 The files: IFC model and Primavera XER

## Part 5: How you use it, step by step (5:30 to 8:00)
**Footage:** D3 (the workflow: Files, Link, Build, Explore, Update), then real app footage for every step: the desktop shortcut, the projects page, New project, the three file boxes, the "Checking files" bar, the linking table, the picker searching "fan deck", Accept all, the coverage ring at 100%, the Build bar, the build summary, Open in 4D.

> Here's the whole workflow. Five steps.
>
> **One: start it.** Double-click Sitecast. It opens in its own window. Behind the scenes it starts a small local server and the 3D engine. Nothing goes to the internet.
>
> **Two: create a project, and add the files.** The projects page shows every project on this computer, with a picture, the data date, the forecast finish and how many days it's slipping. Click New project, give it a name, and drop in the IFC model and the Primavera XER file. If you have a newer version of the model, drop that in too.
>
> **Three: link the model to the schedule.** This is the hard part, and it's where most 4D tools leave you on your own. A real model doesn't know which task builds which beam. On a big project, connecting them can take days.
>
> Sitecast groups the model first: everything in the same building, on the same floor, of the same type. For example, "boiler house, level fifteen, beams". Three and a half thousand pieces become 134 groups. Then, for each group, it finds the task whose name matches best, using the building, the type of work and the level, and shows it as a suggestion.
>
> I tested this on a model with no links at all. The suggestions were right for 96 percent of the pieces. This one is wrong: it thinks these condenser beams are piling. So I search, pick "fan deck", done. Then I accept everything else in one click. The ring shows a hundred percent.
>
> The rule is simple: the computer does the boring 96 percent, and a person checks it. It never silently guesses. And if the model already carries links, Sitecast just uses them.
>
> **Four: build.** One click. Sitecast turns the model into something the 3D engine can draw fast, recalculates the whole schedule from the data date, runs the health checks, and compares the two model versions. A progress bar shows each stage. Then: Open in 4D.
>
> **Five: keep it current.** Every week, the planner exports a new XER with the latest progress. You drop it onto the same project and build again. Your links are kept. New model revision? Same thing.

**Chapter:** 5:30 How to use it: files, link, build

## Part 6: Exploring in 4D (8:00 to 10:00)
**Footage:** the viewer at the data date with site surroundings on; press Play; click the boiler; press 2 (critical path); open "7/11 checks pass" and click "High float"; press 5 (revisions) and "Show all changes"; toggle site surroundings off and on; Ctrl K search.

> Here's the 4D view. Solid grey is built. Amber is being built right now. These faint ghosts are work that hasn't started yet. The white line on the timeline is the data date. Press play, and the plant grows.
>
> Look around the site. The tower cranes stand wherever work is happening on this date, and they move as the job moves. Crews, trucks and traffic too. One switch turns all of it off when you just want the clean engineering view.
>
> Now the interesting part. The schedule says this plant will finish fourteen days late. Everyone's worried about the boiler: its parts are arriving four weeks late. Click it. The boiler work still has 93 working days of float. It's late, but it's not the problem.
>
> Switch to critical path. The red steel is the problem. One steel crew builds the gas-cleaning structure, then the turbine hall, then the condenser, then the pipe rack. It started late, and every day it loses moves the finish date. That's the fourteen days. In seconds, not in an afternoon of reading Gantt charts.
>
> Variance mode compares every task with the baseline: red finishes late, green finishes early. Discipline mode colours by trade: civil, steel, mechanical, piping, electrical.
>
> Then the **health checks**. A 4D view is only as good as the schedule behind it, so Sitecast checks the schedule against a well-known checklist used in project controls, based on one from a US defence agency, the DCMA. Does every task have something before it and after it? Are there negative gaps between tasks? Hard date constraints that override the logic? Too much float hiding problems? This schedule passes seven of eleven. Click a failed check, and you get the exact list of tasks to fix.
>
> And **revisions**. I gave Sitecast the second version of the model. It compares both, piece by piece: green is added, red is removed, amber is changed. Here, four braces were added, two pipe spools removed, and the bag filter house moved. A site manager sees exactly what changed before the next crane lift.
>
> Click any piece, and the side panel shows what it is, which task builds it, its baseline and forecast dates, its float, and the tasks before and after it. Control K searches everything.

**Chapter:** 8:00 Exploring in 4D: the delay that matters

## Part 7: The tech stack, and how it fits together (10:00 to 12:30)
**Footage:** D4 architecture, built up one box at a time; then D5, one click traced end to end; short looks at the real code on GitHub for each part.

> Now, how it's built. There are four parts, and each one has one job.
>
> **Part one: the data pipeline, in Python.** Python is a popular programming language, great for working with data. It reads the IFC model with a free library called **IfcOpenShell**, and the Primavera file with another called **xerparser**. It does the grouping and the suggestions, cuts every piece of the model into triangles, which is the shape graphics cards draw, and packs them into one compact file. It also recalculates the schedule itself: its own critical path calculation, forward and backward through every link, with the six-day calendar, lags, and every link type Primavera uses. Sitecast's calculation matches Primavera's float on all 130 tasks, so I know the maths is right. Then it runs the health checks and compares the model revisions.
>
> **Part two: the 3D engine, Unreal Engine 5.9, in C++.** Unreal is the engine behind many big video games, and C++ is the fast programming language it's written in. The C++ code loads the packed model, colours every piece by date and mode, runs the camera, and works out which piece you clicked.
>
> **Part three: the web app.** Plain JavaScript, the language of web pages. The projects page, the file uploads, the linking table, the Gantt chart, drawn on a canvas so thousands of bars stay smooth, the side panels and every button.
>
> **Part four: a small local server, in Node.js.** Node runs JavaScript outside the browser. It stores the projects, receives the uploads, runs the Python pipeline in the background and reports its progress, and introduces the browser to the 3D engine.
>
> And here's the trick that ties it together: **Pixel Streaming**. Unreal doesn't open a game window. It renders on the graphics card and streams the picture into the web page as video, like a video call. That's WebRTC, the same technology video calls use. Next to the video runs a **data channel**, for small messages.
>
> Watch one click travel through the system. You press "Critical path" in the browser. The browser sends a tiny message down the data channel: mode, critical. Unreal recolours the pieces and sends the new picture back as video. The browser never draws a single 3D triangle, and the graphics card never draws a single button. Each side does what it's best at.
>
> This split matters for two reasons. The 3D needs a powerful graphics card, but the person viewing it doesn't: a laptop, or a tablet, can open the view. And because the whole interface is a normal web page, it can be redesigned without touching the engine.

**Chapter:** 10:00 The tech stack: Python, Unreal, web, Pixel Streaming

## Part 8: Keeping it fast, and keeping it honest (12:30 to 14:00)
**Footage:** D6 (thousands of separate pieces vs a few big shapes per building); the Unreal editor briefly; the FPS counter in the app; the health panel; D7 (a project folder).

> Big models are heavy, so speed was designed in from the start.
>
> First: Unreal doesn't treat three and a half thousand pieces as three and a half thousand objects. Each building becomes a few big shapes, and every piece's colour is stored inside the shape itself. When you change the date, Sitecast only repaints colours. It never rebuilds the geometry. Scrubbing through two and a half years stays smooth.
>
> Second: future work is drawn as a ghost using a dither pattern, so it doesn't need expensive see-through sorting.
>
> Third: clicking. Sitecast works out which piece you clicked on the processor, directly from the triangles, so picking stays instant even on big models.
>
> Fourth: the site around it. Cranes, trucks, trees and houses are all drawn as copies of a few simple shapes, so the whole surroundings cost the graphics card almost nothing.
>
> And honesty: the schedule is never trusted blindly. Sitecast recalculates it, compares with Primavera's numbers, and tells you where the schedule itself is weak.
>
> Each project lives in its own folder: the original files, the links you made, and the built data. Replace a file, build again, and nothing you did is lost.

**Chapter:** 12:30 Keeping it fast and honest

## Part 9: How I built it (14:00 to 15:10)
**Footage:** the GitHub commit history; PLAN.md milestones; before and after of the graphite UI; the projects page.

> As I said at the start, I'm not a software developer. I built Sitecast with an AI coding assistant, and my job was the parts a project manager does. I set the requirements: what problem it solves, who uses it, and what "done" looks like for each step. I made the design decisions: Unreal for the 3D, the browser for everything else, and Primavera and IFC files because that's what real projects use. I reviewed every screen. And I made the AI prove every result.
>
> We worked in milestones. First the data: the plant generator and the schedule, checked with independent tools, because everything else depends on them. Then the 3D viewer. Then the browser interface. Then packaging, testing, and finally the linking step and the project workflow that turned a demo into a real app.
>
> The rule I kept: every number on screen has to be checked against something independent. Primavera's float for the critical path. A model with no links for the 96 percent. A second model version for the comparisons.
>
> Everything runs on one computer, and only that computer can reach it. Nothing is sent to the internet.

**Chapter:** 14:00 How I built it

## Part 10: Limits, and the code (15:10 to 16:00)
**Footage:** README "Honest limits"; the GitHub page; slow orbit of the finished plant with site surroundings.

> To be honest about the limits. The plant is made up and simple. It's one computer, one viewer, with no logins. Progress comes from the schedule, not from site photos or drones. Linking works per group, so you can't split half a floor between two tasks yet. And the site around the plant is stylised, not photo-real.
>
> Next on the list: running the 3D on a cloud graphics card behind a login, so a whole team can open it from anywhere. And "what if": drag a task and see the new finish date straight away.
>
> The full code is free on GitHub: the Python, the Unreal project and the web app, with one setup script that builds everything. Link in the description.
>
> If you work in construction, tell me in the comments what you'd want to see in a 4D view. See you in the next one.

**Chapter:** 15:10 Limits and the free code

---

## Shorts (each links to the long video)

0. **Sitecast promo Short** (23 s, READY): Astra's `D:\youtube2\sitecast\promo\premiere\Sitecast-Short.mp4`. Optional fix before publishing: the line "controls your finish date" sounds like "finished date".
1. **"This delivery is 4 weeks late. It doesn't matter."** (45 s): Part 6, boiler float, then critical path.
2. **"What is the critical path?"** (40 s): Part 3's explanation over the red steel.
3. **"How 96% of a 3D model links itself"** (50 s): Part 5, the linking step.
4. **"How a game engine streams into a web page"** (45 s): Part 7, one click traced end to end.

## YouTube description (draft)

> I built a 4D construction app from scratch. Drop in a 3D building model (IFC) and a Primavera P6 schedule (XER), link them with suggested matches, and watch the project being built day by day. It shows the critical path, slippage against the baseline, schedule health checks and model revision compare. Unreal Engine 5.9 renders it and streams it into a web app with Pixel Streaming.
>
> Free code: https://github.com/tycjdev/sitecast
> Write-up: https://tycj.dev/blog/sitecast-4d-construction-app/
>
> (chapters from above)

## Owner decisions before voicing
- Title. Suggested: "I Built a 4D Construction App with Unreal Engine (Full Build, Free Code)". Thumbnail text: "THIS PLANT IS 14 DAYS LATE".
