# Video script: "I Built a 4D Construction App with Unreal Engine (Full Build, Free Code)"

Status: **draft for owner review.** Not voiced, not rendered, not published.
Format: one TYCJ long video, about 11 minutes 20 seconds, in 8 parts, opening with Astra's 41-second promo film with YouTube chapters. Real screen footage of Sitecast; lively female voice.
Rules: every term is explained before it is used; one idea at a time; synthetic plant only; no company or real project named.
Code: https://github.com/tycjdev/sitecast (said in Part 1 and Part 8, pinned comment, first line of the description).

TTS notes for voicing:
- PRON overrides: BIM, IFC, XER, P6, CPM, DCMA, GPU, WebRTC, JSON, UE (say "Unreal"), Primavera, IfcOpenShell. Phonemes, never spaced letters.
- Whisper-check every line before render.

---

## Part 1: The promo, then the reveal (0:00 to 1:00)
**Footage, 0:00 to 0:41:** Astra's promo film, used as is: `D:\youtube2\sitecast\promo\premiere\Sitecast-Film.mp4` (its own narration and CC0 music; no TYCJ voice over it).
**Footage, 0:41 to 1:00:** cut to the plain app window on the projects page, music out, then the 3D view with site surroundings on.

> That looked like a product launch. It isn't. Sitecast isn't for sale, and there's no company behind it. I built it from scratch, on one computer, as an open-source project.
>
> In this video I'll explain every part, step by step, and the full code is free on GitHub. Link in the description.

**Chapter:** 0:00 Sitecast in 40 seconds

## Part 2: What problem does this solve? (1:00 to 2:10)
**Footage:** a long Gantt chart scrolling; then the grey 3D model with no colours; then the two side by side.

> On a big construction project, there are two worlds.
>
> The first is the **3D model**. Designers draw every beam, wall and pipe in a computer model. The industry calls this **BIM**, short for Building Information Modelling. It just means: a 3D model where every piece also carries information, like its material and weight.
>
> The second world is the **schedule**. A list of every task, how long it takes, and which task has to finish before the next can start. That list is usually shown as a **Gantt chart**: one bar per task, along a calendar.
>
> Schedulers live in the schedule. Engineers live in the model. And it's hard to see both at once.
>
> **4D** means: 3D, plus time. You connect every piece of the model to the task that builds it. Then you can move through time and watch the job happen. That is what this app does.

**Chapter:** 1:00 The problem: model vs schedule

## Part 3: The data (2:10 to 3:20)
**Footage:** the projects page; the New project dialog; the three file boxes; a peek at the IFC file in a text editor, then the XER file.

> First, I needed a project. I can't use a real one, so I wrote a small program that designs a made-up plant: a reception hall for the rubbish trucks, a giant waste pit, the boiler house, the gas-cleaning plant, an eighty-metre chimney, a turbine hall and a huge air-cooled condenser. Three and a half thousand pieces.
>
> The model is saved as an **IFC** file. IFC is the open file format for building models. Almost every design program can export it, so if the app reads IFC, it can read models from anywhere.
>
> The schedule is saved as an **XER** file. That's the export format of **Primavera P6**, the scheduling program most large projects use. Mine has 130 tasks and 185 links between them.
>
> In the app, you click New project, give it a name, and drop the two files in. That's it.

**Chapter:** 2:10 The files: IFC and Primavera XER

## Part 4: Linking the model to the schedule (3:20 to 5:00)
**Footage:** the "Checking files" progress bar; the linking table at 0%; hover a suggestion; open the activity picker and type "fan deck"; click Accept all; the ring goes to 100%.

> Here's the hard part. A real model doesn't know which task builds which beam. Someone has to connect them. On big projects that can take days.
>
> So the app does most of it for you. First it groups the model: everything in the same building, on the same floor, of the same type. For example: boiler house, level fifteen, beams. Three and a half thousand pieces become 134 groups.
>
> Then, for each group, it looks for the task whose name matches best: the building, the type of work, the level. "Boiler house, steel, tier two." And it shows that as a suggestion, in yellow.
>
> I tested it on a model with no links at all. The suggestions were right for 96 percent of the pieces. This one is wrong: it thinks these condenser beams are piling. So I search, pick "fan deck", done. Then accept everything else in one click.
>
> The key idea: the computer does the boring 96 percent, and a person checks it. It never silently guesses.

**Chapter:** 3:20 Linking: 96% automatic

## Part 5: Checking the schedule (5:00 to 6:40)
**Footage:** the Build progress bar; the build summary tiles; in the viewer, open the health panel; click "High float" and the list of tasks.

> Next, Build. And before the app shows anything, it checks the schedule, because a 4D view is only as good as the schedule behind it.
>
> First it recalculates the whole schedule itself, using the **critical path method**. Here's the idea. Every task has links: this one can't start until that one finishes. Follow every chain of links from the start of the project to the end. The longest chain is the **critical path**. If anything on it slips a day, the whole project finishes a day later.
>
> Every task that's not on that path has **float**: spare days it can slip without moving the finish date.
>
> My own calculation matched Primavera's float on all 130 tasks. That's how I know the maths is right.
>
> Then it runs eleven health checks, based on a well-known checklist from a US defence agency, the DCMA. Questions like: does every task have something before and after it? Are there negative gaps between tasks? Is a lot of float hiding problems? This schedule passes seven of eleven, and every failure is something a scheduler should fix.

**Chapter:** 5:00 Critical path and schedule health

## Part 6: The 4D view (6:40 to 8:40)
**Footage:** the viewer at the data date; orbit and zoom; press Play; click the boiler; switch to Critical path; then Revisions and "Show all changes".

> Here's the 3D view. Solid grey is built. Amber is being built right now. These faint ghosts are work that hasn't started yet. The white line on the timeline is the **data date**: the day the schedule was last updated. Press play, and the plant grows.
>
> And look around the site. The tower cranes stand wherever work is happening on this date, and they move as the job moves. Crews, trucks and traffic too. One switch turns all of it off when you just want the clean engineering view.
>
> Now the interesting part. The boiler parts are arriving four weeks late. On a real job, that's the thing everyone panics about.
>
> But click it. The boiler work still has 93 working days of float. It's late, but it's not the problem.
>
> Switch to critical path. The red steel is the real problem. One steel crew builds the gas-cleaning structure, then the turbine hall, then the condenser, then the pipe rack. It started late, and every day it loses moves the finish date. That's the fourteen days.
>
> One more thing. Designs change all the time. I gave the app a second version of the model. It compares both, piece by piece: green is added, red is removed, amber is changed. A site manager sees exactly what changed before the next crane lift.

**Chapter:** 6:40 The 4D view: the delay that matters

## Part 7: How it's built (8:40 to 10:30)
**Footage:** the architecture diagram; quick looks at compile.py, SitecastScene.cpp and shell.js on GitHub; the Unreal editor.

> Under the hood there are three parts.
>
> Part one is **Python**. It reads the IFC model with a free library called IfcOpenShell, and the Primavera file with another called xerparser. It does the grouping, the suggestions, the critical path and the health checks, then writes compact files for the other two parts.
>
> Part two is **Unreal Engine**, the engine behind many big video games. It draws the plant. To stay fast, it doesn't treat three and a half thousand pieces separately. It packs them into a few big shapes per building, and stores each piece's colour in the shape itself. When you change the date, it only repaints colours. It never rebuilds the geometry.
>
> Part three is the **web app**: the projects page, the linking table, the Gantt chart, every button. And here's the trick that ties it together. Unreal doesn't open a game window. It renders on the graphics card and streams the picture into the web page, like a video call. That's called **Pixel Streaming**. When you click a button, the web page sends a tiny message back to Unreal: "show the critical path", "go to this date".
>
> Everything runs on one computer, and only that computer can reach it. Nothing goes to the internet.

**Chapter:** 8:40 How it's built: Python, Unreal, web

## Part 8: Limits, and the code (10:30 to 11:20)
**Footage:** README "Honest limits" section; the GitHub page; slow orbit of the finished plant.

> To be honest about the limits: the plant is made up and simple. It's one computer, one viewer, with no logins. Progress comes from the schedule, not from site photos. And linking works per group, so you can't split half a floor between two tasks yet.
>
> The full code is free on GitHub: the Python, the Unreal project and the web app, with a setup script that builds everything. Link in the description.
>
> If you work in construction, tell me in the comments what you'd want to see in a 4D view. See you in the next one.

**Chapter:** 10:30 Limits and the free code

---

## Shorts (cut from the long video's footage; each links to the long video)

0. **Sitecast promo Short** (23 s, READY): Astra's `D:\youtube2\sitecast\promo\premiere\Sitecast-Short.mp4`. Optional fix before publishing: the line "controls your finish date" sounds like "finished date".

1. **"Watch a power plant build itself"** (25 s): Part 1 time-lapse at Month speed. One line at the end: "Two and a half years in twenty seconds. Full build on my channel."
2. **"This delivery is 4 weeks late. It doesn't matter."** (45 s): Part 6, boiler float then critical path. Ends: "That's the critical path."
3. **"What is the critical path?"** (40 s): Part 5's explanation over the red steel footage.
4. **"From two files to a 4D model in 60 seconds"** (55 s): Part 3 and 4 fast: new project, drop IFC and XER, accept suggestions, build, play.

## YouTube description (draft)

> I built a 4D construction app from scratch: drop in a 3D building model (IFC) and a Primavera P6 schedule (XER), link them, and watch the project get built day by day, with the critical path, schedule health checks and model revision compare. Unreal Engine renders it and streams it into a web app.
>
> Free code: https://github.com/tycjdev/sitecast
> Write-up: https://tycj.dev/blog/sitecast-4d-construction-app/
>
> (chapters from above)

## Owner decisions before voicing
- Title. Suggested: "I Built a 4D Construction App with Unreal Engine (Full Build, Free Code)". Thumbnail text: "THIS PLANT IS 14 DAYS LATE".
- Show code on screen in Part 7 briefly (as written), or only the app.
