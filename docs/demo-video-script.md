# Demo video script: 3D scenes inside Microsoft 365 Copilot

Target length: about 4 minutes. This is a concept video, not a tutorial. The point is "look what a
Copilot answer can be", with just enough of how it works to be credible. Developer mode stays off.
No terminals, no deploy, no code walkthrough.

---

## Run sheet

| # | Segment | Length | OBS scene | Prompt |
|---|---|---|---|---|
| 0 | Cold open | 0:20 | Copilot full | Solar system (B-roll) |
| 1 | Same prompt, two answers | 0:40 | Side-by-side | Solar system |
| 2 | How it works, one breath | 0:30 | VS Code | declarativeAgent.json |
| 3 | Move things by hand, Copilot keeps up | 1:00 | Copilot full | Arrange a room |
| 4 | Click a part and ask | 0:30 | Copilot full | Explore a cell |
| 5 | WebSearch + real photos | 0:45 | Copilot full | F1 podium |
| 6 | Close | 0:20 | Copilot full | Best orbit footage |

---

## Segment 0: Cold open (0:20)

**Capture:** A finished solar system already in the chat. Slow orbit, scroll to zoom into a planet,
press **Tour**, let it glide, click fullscreen. Narrate over it.

**Talk track:**

> This is Microsoft 365 Copilot. That is not a picture. It is a live 3D scene running in the chat.
> I can orbit it, zoom it, run a camera tour, go full screen. Copilot wrote it from one sentence.
> Here is what that opens up.

---

## Segment 1: Same prompt, two answers (0:40)

**Capture:** Two browser windows side by side. Left: regular Copilot chat, no agent. Right: the
**threejs-copilot dev** agent. Type the same prompt in both. Cut the waits.

**Prompt (both sides):**

```
Build a small solar system with the sun and a few planets orbiting it.
```

**Talk track:**

> Same prompt, two places. On the left, regular Copilot chat: a description, a list of planets,
> maybe an image. Useful, but flat.
>
> On the right, an agent I built called Scene Builder. Same words. Copilot writes Three.js code,
> an MCP server turns it into a card, and the card renders right in the conversation. I can orbit,
> zoom, pause the animation, click a planet.
>
> Chat is good at words. For objects, places, processes and data, this is a better answer.

---

## Segment 2: How it works, one breath (0:30)

**Capture:** VS Code on `appPackage/declarativeAgent.json`, scrolled so the description,
`conversation_starters`, `actions` and `capabilities` are all visible. Hover each as you name it.
Nothing else on screen.

**Talk track:**

> Three pieces, and only one of them has code. The agent is this JSON file: a description, some
> instructions, eight conversation starters, and a pointer to an MCP server. The server has one
> real tool: show a Three.js scene. And the card is an HTML page the server hands to Copilot, which
> Copilot drops into the chat in a sandboxed frame. The model never touches 3D. It just writes the
> code and the card does the rest.

---

## Segment 3: Move things by hand, Copilot keeps up (1:00)

The headline segment. Rehearse it. Restart the MCP server right before recording it so no
transforms from an earlier take are sitting in server memory.

**Capture:** New chat. Click the **Arrange a room** starter. Then:

1. Click the chair. Show the selection box and the move arrows.
2. Drag the chair across the room.
3. Press **E**, rotate it with the ring.
4. Point at the "Synced with Copilot" pill.
5. Type the plant prompt. Show the chair stays where you put it and the plant lands next to it.
6. Click the lamp, type "Make this red". Only the lamp changes.

**Prompts:**

```
Make a simple room with a table, a chair and a lamp that I can move and rotate myself.
```

```
Add a plant next to the chair.
```

```
Make this red.
```

**Talk track:**

> Here is the part that makes this more than a viewer. The table, chair and lamp are real objects
> in the card. I click the chair and get a handle. Drag to move, press E to rotate.
>
> See the pill: "Synced with Copilot". Every time I let go, the card tells Copilot where I put
> things. So when I ask for a plant next to the chair, the plant goes next to where I moved the
> chair, and the chair stays put. I arranged it by hand, Copilot built around it.
>
> Selection works too. I click the lamp and say "make this red". Only the lamp changes. I never
> typed the word lamp.

---

## Segment 4: Click a part and ask (0:30)

**Capture:** New chat. Click the **Explore a cell** starter. Orbit so the labels read. Click the
Mitochondria label. Type the question. Show the answer.

**Prompts:**

```
Show a plant cell with its main parts labeled so I can click a part and ask what it does.
```

```
What does this part do?
```

**Talk track:**

> Same idea, pointed at learning. Every part is labeled, and clicking a label selects it. I click
> Mitochondria and ask "what does this part do?" without naming it. Copilot knows what I have
> selected and answers about that part. Think training content, product teardowns, anatomy,
> anything you would rather point at than describe.

---

## Segment 5: WebSearch + real photos (0:45)

**Capture:** New chat. Type the prompt. Show the reply's web citations briefly, then the podium.
Orbit it. Click a driver's photo and nudge it to show it is an object.

**Prompt:**

```
Look up the current top three drivers in the Formula 1 drivers' championship and put them on a 3D podium with their photos, names and points.
```

**Fallback prompt** if it does not search:

```
Search the web for the current Formula 1 drivers' standings, then build a 3D podium of the top three with their photos and points.
```

**Talk track:**

> The agent can also look things up. I added web search to it with one line in the manifest. Now I
> ask for the current top three F1 drivers on a podium with their photos.
>
> Copilot searches the web for the standings, writes the podium with 3D names and points, and the
> card pulls each driver's photo from Wikipedia. Live facts, real pictures, and geometry, in one
> card I can turn around.

---

## Segment 6: Close (0:20)

**Capture:** Best orbit footage from the session, probably the podium or the solar system. Slow
drift, then fullscreen.

**Talk track:**

> So that is the concept. A Copilot agent with no code of its own, an MCP server with one tool, and
> a card that turns Copilot's words into something you can pick up and turn around. Every scene you
> saw started as a sentence in the chat.

---

## OBS setup

### Scenes

| Scene | Source | Notes |
|---|---|---|
| Copilot full | Window Capture: browser at https://m365.cloud.microsoft/chat | 1920x1080, browser zoom 110 to 125% so the card fills the frame |
| Side-by-side | Two Window Captures at half width | Left plain chat, right the agent |
| VS Code | Window Capture: VS Code on declarativeAgent.json | Font 16+, one file, no terminal panel |

### Settings

- 1920x1080 at **60 fps**. Orbiting at 30 fps looks like stutter.
- Window Capture method "Windows 10 (1903 and up)". The older method can capture the WebGL
  canvas as black. If it still happens, use Display Capture.
- Microphone on its own track so narration can be re-recorded over the footage.
- A cursor highlight so viewers can follow clicks and drags.

### Before recording

1. Server running (`npm run start:copilot`), tunnel hosted, provision current.
2. Open the agent, keep developer mode **off**.
3. Dry-run every prompt once. Pick the take with the best-looking scene.
4. Restart the server before Segment 3.
5. New chat for every segment.
6. Focus Assist on, Teams and Outlook closed.

### Blur or crop

- The Copilot header with the signed-in account.
- Anything showing the dev tunnel URL. It is anonymous access.

### Edit notes

- Cut every generation wait to under 3 seconds or speed it 4x with a small "generating" label.
- Time the narration so "click the chair" lands on the click.
- End card: repo link.

---

## Prompt cheat sheet

```
Build a small solar system with the sun and a few planets orbiting it.
Make a simple room with a table, a chair and a lamp that I can move and rotate myself.
Add a plant next to the chair.
Make this red.
Show a plant cell with its main parts labeled so I can click a part and ask what it does.
What does this part do?
Look up the current top three drivers in the Formula 1 drivers' championship and put them on a 3D podium with their photos, names and points.
```
