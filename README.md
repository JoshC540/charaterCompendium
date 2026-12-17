# Player’s Handbook

A searchable reference for the campaign's races, classes, subclasses and spells, hosted on GitHub Pages.

## Editing content

All content lives in plain markdown files in `content/`. Edit them on GitHub (pencil icon) and the site updates on the next Pages build, usually within a minute. No build step is needed. The DM can also edit on the site itself (**DM → Edit content**, see below).

| File | What's in it |
|---|---|
| `content/races.md` | Playable races |
| `content/lore/` | Race lore: one file per race, shown on each race page's Lore tab (see Race lore below) |
| `content/classes.md` | Classes, grouped by Melee / Ranged / Magic / Other |
| `content/subclasses.md` | Subclasses, grouped by class |
| `content/spells.md` | Every spell, grouped by school and tier |
| `content/spell-changes.json` | Which spells each update made new or reworded (for the seals, see Spellbook below) |
| `content/starting-gear.md` | The starting gear the character builder recommends: the pack, each class's weapon choices, armour by class type, and shields |

Each file has a short comment at the top explaining its format. In short:

```markdown
# Group heading
## Entry name
hp: 12                  <- "key: value" lines directly under the heading are stats
hit die: 1d8

Description in normal markdown. Use ### for named traits/abilities and - for lists.
```

Spells use one line each:

```markdown
- Fireball | 3d6 AoE fire | | Create a ball of fire and throw it at your opponent.
- Cinderbrand | 1d10 + 1d4/turn | Mage (Fire) – Hellfire | Set a target alight...
```

The fields are: name | dice/effect | who gets it | description. Leave "who gets it" empty for school spells, which every caster of the school gets with their class-wide benefits. A spell for subclasses of two elements (say `Mage (Air) – Sand; Mage (Earth) – Sand`) only needs writing once: the site lists it under both schools and marks it "Shared with".

- Classes can also have `role:` and `complexity:` (1 simple, 2 moderate, 3 involved) lines, and a `### Guide` section at the end of the entry (how it plays, races that suit it, sample builds at levels 1 and 20). The class page shows the guide in its own box, the class list shows the role and complexity and can be filtered by complexity, and the builder shows them beside each class.
- To link a subclass to its spells, give the subclass a `spells:` line that matches the spell's source exactly (e.g. `spells: Mage (Fire) – Hellfire`).
- To mark a subclass as announced but not yet written, add `status: upcoming` under its heading.

## Spellbook

`spellbook.js` adds these to the spell pages. None of them change the content files; they read them.

- **Roll from a spell.** A spell's page has a **Roll** button for each set of dice in its dice column or its text (`6d10 force`, `1d4 turns`). Signed in, with a character in a campaign, the roll goes into the table's dice log as the character the player last opened. Otherwise it's rolled on the device and only they see it. Statuses aren't applied there; the note under the button says to roll from Play mode when they matter.
- **Game terms explained.** On spell, subclass, class and race pages, in the comparison, on character sheets, in the Play quick reference and in crafting, game terms get a dotted underline; hover, focus or tap one to read what the rules say, word for word, with a link to where it's defined. That covers every status, the core rules' terms (advantage, +X, improving a stat, Defence, Min hit, temp HP, saves, stats, combat stats, reactions, per rest and per day, arcs, I.M.P., Renown, hard control), each school's and class's own mechanics (Kindled, Foothold, Light and Dark, Essence, Seven Colours, Pressure, Strain, Fear and Resolve Stacks, Soul Shards, Wisps, Rungs, Foresight, Seasons, Rites, Parry, Challenge, Pin stacks, Tells, Beats, the Ledger, Cycle and Confluence, Held and the rest) and every class trait. A word that means something else elsewhere only counts on its own group's pages ("stance" is Light and Dark's on theirs, and the Monk's Stances on the Monk's). The quotes are read from the content when the page loads, so editing the rules updates them.
  - **Adding a term:** list it under the core rules' **Stats and terms** as `- **Bonus action:** what it means.` and it's explained everywhere it's used, with nothing else to change. A new class trait (`### Name` in a class) is picked up the same way. Mechanics inside a subclass are listed in `GLOSS` in `spellbook.js`, with the sentence that defines each; one whose sentence can't be found is left out.
  - **Spells named in the rules:** a spell named as a spell ("can cast Comprehend", "a Light spell") shows its card, with a link to its page. A bare name isn't linked, since many spell names are also feats, traits or gods' titles, and a one-word name that's part of the page's own school ("a Light spell" on a Light and Dark page) means that school's spells, so it's left alone.
  - **Defined for this:** bonus action, concentration, boss, non-boss, AoE, resistance, immunity, crit, short rest, long rest, hidden and invisible are in the core rules' **Stats and terms**, so they're explained everywhere (as are "resistant", "immune", "critical", "invisibility" and "area of effect"). Berserk points to the Berserker's own trait, on Berserker pages.
- **Spell types.** The **Any type** menu beside the school and source menus: **Damage**, **Healing**, **Control**, **Utility**, **Reaction** and **Bonus action**, with a **New & changed** button next to it and the **Tier** switch (All, 1–6) below. They're worked out from each spell's name, dice and wording, so a few will sit in a type you wouldn't pick; the rules for it are `RX` and `kinds()` at the top of `spellbook.js`.
- **New and Changed seals.** `content/spell-changes.json` lists, for each update, the spells it made new and the ones it reworded. A spell from an update since a player's last visit gets a small wax seal in lists, and the date on its page; the seal clears once they open the spell, and unread ones clear when the next update arrives. The **New & changed** button beside the type menu shows them all. When you change spells, add an entry at the top of `updates` with the date, a label and the spell ids (`spell/<school>/<tier>/<name>`, as in the page's address).
- **Compare subclasses.** **Compare subclasses** on a school's spell list (or its overview, or a magic subclass's page) shows two or three of that school's subclasses side by side: their introduction and feat, then their spells tier by tier. The tier switch and type menu narrow the comparison too.
- **Spell uses in Play mode.** Classes whose shared benefits give daily limits (`Tier 2: 10/day · Tier 3: 6/day…`) get a **Spell uses** row of pips per tier the character has bought, with **New day** to bring them back. Deep Well adds a tier 2 use; Archmagus adds one to every tier and makes tiers 1 and 2 at will. Classes whose text gives no limits (Summoner, and Hemomancer, whose Rites cost HP) get none.

## Starting gear

The character builder's **Gear** step opens with **Recommended starting gear** for every character, from `content/starting-gear.md`:

- **Pack:** backpack, bedroll, waterskin, tinderbox, torches, rope, trail rations, traveller's clothes, a belt pouch and a healing salve. Players take whichever suit their backstory, one at a time or all at once.
- **Weapon:** two or three choices for each class, from its weapons line (a bow comes with its arrows). Pick one.
- **Armour:** a choice for the class's type (Melee, Ranged, Magic, Other), or for the class itself where it differs (Monk, Bard). Pick one.
- **Shield:** offered as well to the classes trained in shields.

Everything comes from the item list, so weapons arrive with their dice and become attacks, and armour adds its Defence, Min hit and temp HP; the weapon and armour picked are equipped straight away. Each choice disappears once taken (remove the item to choose again), and **Hide** puts the box away for that character. To change the lists, edit the file: the names must match the item list exactly; `×5` gives five, and `A + B` is one choice that gives both.

## Starter spells

A magic path's group-wide spells (a `spells:` line on the group, like `spells: Mage (Mind)`) are its **starter spells**: buying the class-wide benefits gives them straight away, with no subclass needed. The site calls them that everywhere: on every subclass page of the path (under **Shared by all … subclasses**), in a **Starter spells** section on the class page (one fold-out per path, its spells named in the heading), on spell cards and spell pages ("Mage (Mind): starter spell, no subclass needed"), as **Starter spells (no subclass needed)** in the spell list's **Available to** menu and the school overview, and under **What you get** in the character builder. Every mage path has six: three at tier 1, two at tier 2 and one at tier 3. The same purchase also gives every **school spell** (the spells with no "who gets it", usually twelve per school), and the builder lists both under **What you get**, in the attack suggestions and on the sheet. A path's school is where its starter spells are.

A path can build its own list instead, with a settings line on its group in `content/subclasses.md`: the Shaman has `school spells: pick 12 from Fire Magic, Water Magic, Earth Magic, Air Magic, Nature Magic` (and a **Spell list** line saying so for players). Once its class-wide benefits are bought, the builder shows those schools' spells to choose from, counts them ("7 of 12 chosen"), locks the rest when the list is full, and keeps a to-do until it is. The chosen ones go on the sheet as "Shaman chosen spells" and into the attack suggestions.

## Previewing locally

```
python -m http.server
```

Then open http://localhost:8000. Opening `index.html` directly from disk won't work, because browsers block the content files from loading that way.


## Handbook chapters (Advancement and Gods)

`content/advancement.md` and `content/gods.md` are plain markdown, converted from the Google Docs
*Character Advancement* and *The Book of Gods*. Each `#` heading is a chapter and each `##` heading is a
section players can open and search. Inside a section you can use `###` sub-headings, `-` bullet lists,
`1.` numbered lists and `|` tables (the first row of a table is its header; a one-column table becomes a
highlighted callout box).

The rules of the game live at the top of `advancement.md`: **Core rules** (How rolls work, Attacks and armour, Renown, Keywords, Status effects) and **Rules of play** (Your turn, Initiative and rounds, Dodging and disengaging, Ranges and cover, Dropping to 0 HP, Resting, Light and vision, Travel). Every `- **Word:** meaning` line under **Keywords** becomes an underlined term with a popup across the site; other spellings of the same keyword go in `CORE_ALIAS` in `spellbook.js`, and keywords too common to underline everywhere go in `CORE_ONLY_ALIAS`. The underlined terms that point at How rolls work, Attacks and armour and Keywords find their text by the section names and the bold phrases in `GLOSS` (also `spellbook.js`), so rename those together.

A rule or guide still waiting for the DM's sign-off carries a one-line callout that starts `| **Draft`. **Edit content → Drafts waiting for sign-off** lists them, and **Approve** takes the callout out (as an edit you can undo).

Some DM-only passages of the Book of Gods were left out on purpose — keep DM-only material out of
these files, since everything in `content/` is visible to players.

## Session notes and sign-in (Supabase)

The handbook itself is open to anyone with the link. Signing in is only needed for the **Notes** tab,
where players share notes organised by campaign and session. The sign-in button is in the top bar on
every page.

Files: `notes.js` (sign-in and notes), `vendor/supabase.js` (the Supabase library, kept here so the site
doesn't depend on another CDN), `supabase/setup.sql` (the database). The project address and its public
"anon" key are at the top of `notes.js`. The anon key is meant to be public; never put the
`service_role` key in this repo.

### One-time setup

1. **Create the tables.** Supabase dashboard → **SQL Editor** → New query → paste all of
   `supabase/setup.sql` → **Run**. It's safe to run again whenever this file is updated.
2. **Stop strangers signing up.** Authentication → **Sign In / Providers** → turn off
   **Allow new users to sign up**. Leave the Email provider itself switched on.
3. **Create your own account.** Authentication → **Users** → **Add user** → **Create new user**, with
   the admin email set in `supabase/setup.sql` and a password, and tick **Auto Confirm User**.

### Adding a player

Authentication → Users → Add user → Create new user → their email and a password you choose → tick
**Auto Confirm User**. Send them the details. They can change their password and the name shown on their
notes from the account button once signed in.

**Resetting a forgotten password:** sign in as yourself, click your name in the top bar, and use
**Admin · reset a player's password**. No email is involved. Avoid Supabase's "Send password recovery"
emails: they expire quickly, some mail apps use them up by previewing them, and they only work once the
Site URL below is set.

**If you're locked out of your own account,** run this in the SQL Editor:

```sql
update auth.users
set encrypted_password = extensions.crypt('NEW-PASSWORD-HERE', extensions.gen_salt('bf'))
where email = 'YOUR-EMAIL-HERE';
```

**Site URL:** Authentication → **URL Configuration** → set **Site URL** to the GitHub Pages address
(e.g. `https://YOUR-USERNAME.github.io/charaterCompendium/`) and add the same address under
**Redirect URLs**. Supabase defaults to `http://localhost:3000`, which is why email links go nowhere.

### Who can do what

| | Players | Admin (you) |
| --- | --- | --- |
| Read all notes | ✓ | ✓ |
| Add sessions and notes | ✓ | ✓ |
| Edit a session | the ones they added | any |
| Edit / delete notes | their own | any |
| Add, rename or delete campaigns | – | ✓ |
| Delete sessions | – | ✓ |
| Move battle map tokens | their own character's | any |
| Add maps, tokens and fog; hide enemies | – | ✓ |
| Place and remove spell templates | their own | any |
| Plan downtime | their own characters' (until answered) | any; approves, changes, closes the break |
| See faction standing | revealed factions the DM hasn't hidden | all |
| Change standing and guild tiers | – | ✓ |

These rules are enforced by the database (row-level security in `setup.sql`), not just hidden in the page.


## Patch notes

`content/patch-notes.md` holds the changelog players see under **Patch notes**, newest first. The top
update is also shown on the home page as "Latest update". Add a new `## D Mon YYYY` block at the top
(under the current year's `#` heading, or start a new `# 2027`), with one line per change:
`- **Thing:** from → to` (use — when something is new or removed).


## Character builder

The **Characters** tab (`creator.js`) builds characters from the handbook content itself, so new races,
classes, subclasses, spells, drawbacks and quirks show up in it automatically.

- Anyone can build a character and download it as a PDF (the browser's print → Save as PDF) or a Word
  document. Signed-in players can also save characters to their account. Players see only their own;
  the admin sees everyone's, read-only.
- Unsaved work is kept in the browser as a draft until it's saved.
- **Max HP** adds race, class, hit dice, class-wide HP rolls, and any feat, drawback or quirk whose text says "+N max HP" or "−N max HP" (Iron Skinned also adds its "+5 more each time your Renown increases", counted from the level it was taken at). The **Extra HP** box lists what's already counted. The live sheet's max HP is only set from the character's own page, the one place that counts feats the DM gave; the session page, fight tracker and battle map card just show it.
- **Plan ahead** (on a saved character's sheet): **Start a plan** takes a copy to a target level and opens it in the full editor, with a bar saying it's a plan. Make the choices you'd make, then **Save the plan**; the real sheet doesn't change. Up to six plans are kept on the character. Tick one to compare it with the sheet, or two to compare them with each other (HP, stats, Subclass points, subclasses, feats, skills, spells known; differences are highlighted). **Apply…** is offered once the character reaches the plan's level: the plan's level-ups, skills, feats, boons, Subclass points and school spells replace the sheet's, keeping the real hit die and HP rolls. While levelling up, the level-up panel shows **Follow your plan** for any plan at that level or higher: it fills in that level's stat, boon and feat, the plan's soft skill ranks that the rules allow, and spends the SP on what the plan bought and the sheet hasn't (class-wide benefits, then each subclass's feat, abilities and spell tiers, in order, saving SP when the next buy costs more), or takes the point as FP if the plan has more FP. Hit dice stay the player's to roll. **Undo** puts the level back as it was. If the plan's classes differ from the sheet's, SP is left to the player.
- **Print spell cards** (the sheet's **⋯** menu): every spell the character knows as cut-out cards, nine to an A4 page, with the spell's school, tier, dice, concentration and text.
- **Quick build:** pick a race, a class (and path), a level and a name (or **Roll a name** from the race's lore), then **Build it**. Stats are rolled and placed on the class's main stats, level-ups, hit dice, boons, soft skills, feats, Subclass points, school spells and starting gear are all chosen, and it opens as an unsaved draft to change and save. Every choice goes through the editor's own checks. The picks for each class are in `content/quick-build.md` (stat order, combat stats, skills, the order Subclass points go into subclasses, path, weapon, feats), marked as a draft for the DM to check.
- **Characters for players (DM):** the DM's own characters are pregens, allies and stand-ins. On one's sheet, **DM: hand this character to a player** gives it to a player (and a campaign they're in); **Keep a copy for myself** leaves one to hand out again. Once handed over it's the player's like any other. Needs the latest `supabase/setup.sql` (`character_hand_over`).
- New characters start in a step-by-step setup (it can be skipped). Saved characters open on their sheet;
  **Edit** shows every section, with a side panel of what's left to do.
- **Level up** raises the character one level and lists what that level gives, with each choice in one
  place (stat, hit die, soft skill ranks, feat, milestone boon, SP or FP). **Cancel level-up** puts
  everything back. Earlier levels can still be changed in the Level-ups section.
- **From the DM:** the DM (signed in, looking at a player's character) opens **DM: give this character something** above the sheet. It gives:
  - **a feat** outright, or an extra pick up to a tier (the player chooses; Renown doesn't hold it back);
  - **soft skill ranks** in a named skill (on top of the player's own), or extra ranks to spend;
  - **a drawback or quirk** (Drawbacks, Mythic Drawbacks or Quirks). A drawback the DM gives doesn't use the player's two picks and gives no SP back unless **Gives its SP back** is ticked (Advancement says play-acquired and Mythic drawbacks refund SP, so tick it when that applies);
  - **a Mark** from the Marks or Mythic Marks lists, or one the DM writes, with the deed that earned it;
  - **something else** with a name and what it does, and **extra SP**.
  - **a weapon or armour** the DM makes up, with any numbers: damage dice of any size (1d30, 2d50+3, 1d75; up to 50 dice of 1000 sides, as the dice log rolls), Melee, Ranged or Casting, and for armour the place it's worn, Defence, Min hit, temp HP and a note. It shows in Attacks and armour marked *from the DM* and counts like worn gear (DM armour takes its place first);
  - **an item's numbers** (*Set an item's numbers*): pick a weapon or armour the character carries and set its dice, what it hits with, Defence, Min hit or temp HP. A box left empty keeps the item's own number; what the DM sets is final (quality and material aren't added on top). *Back to its own numbers* undoes it;
  - **extra Defence, Min hit and temp HP**, added to the armour totals.

  They're kept in their own table (`character_grants`): only the DM writes it and only the character's owner (and the DM) reads it, so a player can't change or remove them and an open sheet can't overwrite them. The player sees them on the sheet (Feats, Soft skills, Marks, From the DM, Drawbacks and quirks), in the exports, and in a **From the DM** section in Edit. Ranks the DM gives in a soft skill count as the bottom of that skill's rank: the player can spend their own ranks on top (shown as one row, e.g. "1 from the DM, 1 yours" = Expert), the rank limits are checked on the total, and only the player's own ranks can be taken back. Run the latest `supabase/setup.sql` to switch it on.
- **Inventory** is a list of items with quantity, notes, quality and an Equipped tick. Older characters' gear text
  is turned into items, one per line, when they're opened. Weapons and armour from the item list come with their fighting numbers (shown under each one); anything else can be given its own with **Use as a weapon or armour** (damage, the stat it hits with, its type and two-handed; or Defence, Min hit, temp HP and where it's worn). Editing the numbers makes them the item's own; **Use the item list's numbers** goes back. Your class's starting weapons and equipment (from its subclass page) are offered as one-tap picks.
- Saving needs the `characters` table: run the latest `supabase/setup.sql` once more.
- **Play** (on a saved character) is the live sheet for the table: see *Live character sheets* below.
- **Stats** are rolled the way the DM sets for the campaign (Session screen → Character rules): roll a set and place each number (the default, no rerolls) or roll each stat in order, with none, one, two or unlimited rerolls. Every set rolled, reroll and number typed in by hand is listed under **Stat rolls** on the sheet.
- **Attacks and armour** work from what's equipped in the inventory:
  - **Weapons** become attacks with their damage dice and the stat they hit with. A weapon your classes aren't trained in (from each class's weapons line, e.g. Soldier: swords, spears, polearms, shields) is marked, and its To hit rolls with disadvantage in the dice roller. Weapons from your class's starting kit always count as trained.
  - **Spells and other attacks** (unarmed, anything that isn't a weapon you carry) are added by hand, as before; spells with dice can be added in one tap.
  - **Armour:** one piece counts for each place (body, shield, head, hands, arms, legs, neck); a second body armour is listed as not counting. Their Defence adds to the class's, the highest Min hit counts, and their temp HP adds up. Barding is for a mount and doesn't count for the character.
  - **Quality:** Great +1, Masterwork +2, Legendary +3, Artifact +4 to a weapon's damage, and to Defence for body armour and shields. Broken gear doesn't count until it's repaired.
  - **Made of:** the material, from the item list's metals, woods, hides and cloths; a better or worse one scales the numbers (see *Item list* below).
  - The old typed-in armour box is turned into an equipped item when a character is opened.
  - The rules are in Core rules → Attacks and armour.
- **The sheet** reads in table order (At a glance and Attacks first, background and notes last), with a bar to jump to each part; tap a long section's heading to fold it.

The rules it applies are at the top of `creator.js` (`RULES`), so they're easy to change:

| Rule | Value |
| --- | --- |
| Stats | 6d4, add the lowest 5 (roll-under) |
| HP | race HP + class HP + the hit dice rolled on levelling (+ any extra). Class-wide benefits no longer give HP or stats; HP rolled for them on older characters stops counting once the text is gone |
| SP | 1 on every level ending 1, 3, 5, 7, 9 and 0; 0 at level 0; plus drawbacks (max 2, max 3 SP) |
| Extra classes (multiclassing) | 1 SP each, no limit; each class then has its own class-wide benefits, abilities, feats and spells to buy. Every class adds its class HP; hit dice are the highest of your classes' |
| Class-wide subclass benefits | 1 SP per class, before anything else in that class |
| Non-magic classes | any ability from any of the class's subclasses, 1 SP each |
| Magic classes | a subclass's feat, 1 SP, before its spells; any three tiers of its spells, 2 SP |
| Level-ups | from Advancement's Each decade table: stat improvements at X1 (not below 10) and X4 (not below 5), class hit die at X2 and X10, soft skill ranks at X4 and X6, a Tier I–III feat at X8, a milestone boon at X10 |
| Renown | 1 + level ÷ 10; opens feat tiers (II at 3, III at 6, IV at 8, V at 11) and soft skill ranks (Master 2, Grandmaster 6, Legendary 9) |
| Soft skills | one Master per family until Renown 5, one Legendary until Renown 11; ranks past Master only from the milestone boon |
| FP (Final Points) | from level 11, any SP level can be taken as FP instead; spent on final classes |
| Sixth subclasses, Prime races, race Feat 3 and 4 | locked until the DM unlocks them for the character (see *Unlocks* below) |

## Class finder

**Not sure? Find a class for me** sits at the top of the builder's Class step (both layouts). Five questions (where
you like to be in a fight, how many choices you want each turn, how much magic, what you do for the party and how you
win) give three classes, each with a reason, one or two subclasses to look at, and a race or two that suit it (taken
from the class guide's **Races that suit it** line). **Make me a …** puts the class on the character, and **Use …**
the race. The questions and each class's tags are in `content/finder.json`; complexity comes from the class's own
`complexity` line. A class missing from `finder.json` is still offered on complexity and magic alone. Files: `finder.js`.

## Live character sheets

Every saved character has a **Play** view (Characters → the character → **Play**) for use at the table:

- **HP:** damage and healing (damage takes temp HP first; HP never goes below 0 or above max), temp HP, and back to full. At 0 HP it shows death-save pips (3 passed, 3 failed) to tick, with **Stable** or **Dead** at three; the DM rules on them at the table. Death saves also show in the combat tracker, the players' fight view and the table screen.
- **Rests:** **Short rest** rolls the character's hit die (into the dice log) for HP and brings back per-combat and per-rest uses. **Long rest** gives full HP, clears death saves, sets temp HP to what the equipped armour gives, and brings back per-combat, per-rest and per-long-rest uses.
- **Statuses:** add any status from the shared list, with stacks capped at each status's max and its rules beside it.
- **Spell uses:** for classes whose rules set daily spell limits, a row of pips per tier the character has bought, read from the class's text, with **New day** to bring them back (see Spellbook above).
- **Uses:** anything used a set number of times (a feat, a skill, spells of a tier), each resetting after a combat, a rest, a long rest, a day, a session, an arc or never. **End of combat**, **New day**, **New session** and **New arc** appear when something resets that way. Feats whose text says "once per rest", and bought subclass abilities that say "three times a combat", "twice per long rest" and so on, are offered as one-tap suggestions.
- **Concentration:** type or pick the spell you're concentrating on and **Start**; **Stop** ends it. Damage while concentrating (from you, the DM or the tracker) asks for a WIS check on the sheet, at disadvantage if the hit was half your max HP or more: **Roll WIS** rolls it into the dice log and ends the spell on a fail, or press **It held** or **Lost it**. The combat tracker, the fight view and the table screen show who's concentrating on what. Spells marked for concentration get a **Concentration** badge in the spell list and on their page, and are offered first on the sheet: they're listed in `content/concentration.md`, one `- Spell name` a line, spelled as in `spells.md`. Where two schools have a spell of the same name, add the school after a bar (`- Snow Golem | Air Magic`), and the tier too if one school has two (`- Blood puppet | Blood Magic (Rites) | 3`).
- **Table notes:** a free box for debts, reminders, anything.
- **Dice:** check buttons for every stat, To hit and Damage for every attack, and any dice (`2d6+3`). Rolls are made by the database (`roll_dice` in `setup.sql`), so nobody can type a result in, and every roll goes in the campaign's dice log, which everyone in the campaign sees. Exhaustion 1 (−2), 2 (disadvantage), 3 and 4 (the extra dice) and Freeze (halved dice) are applied for you; Fear and Poisoned show as reminders. Anyone can tick **Roll in secret**: the roll is kept from everyone but the roller and the DM (the database won't send it to anyone else), and never shows on the table screen. The DM rolls from the Session screen.
- **Following a fight:** when the DM runs a fight for the campaign, the Play view shows the turn order, whose turn it is and who's next, the party's HP, and enemies only as unhurt, hurt, badly hurt or down.
- **Rolling initiative:** before the fight's first turn, a player whose character is in the order gets **Roll initiative**: a d20 plus the character's initiative bonuses from feats and quirks, with a tick box for any once-a-day or once-a-combat bonus. The roll goes in the dice log, and the DM's combat tracker fills in that character's initiative within a few seconds (unless the DM has already typed one).
- **Abilities, feats and spells:** everything from the sheet in one searchable list.
- **No signal?** Changes are kept on the device and sent, in order, when the connection is back (the sheet says how many are waiting).
- **From the party stash or a shop:** anything handed over or bought waits on the sheet with **Add to my inventory** (weapons and armour keep their quality and numbers).

The same sheet shows in the DM's **Combat tracker**: **+ Add saved characters** brings anyone in (grouped by campaign), and from then on HP, statuses and uses are one shared record. When the DM deals damage, the player's sheet changes within a few seconds, and the other way round. Bleed, burn and toxic on a saved character's turn apply to the live sheet.

Who can see and change it: the player who owns the character and the DM can change it; players in the same campaign can see it. Changes go through a database function (`play_change` in `setup.sql`) that applies them on the server, so two people changing HP at once can't overwrite each other.

**Setting it up (once):** run the latest `supabase/setup.sql`. It adds the `character_play` table and turns on live updates for it. If live updates aren't on in your project, the sheets check every few seconds instead.

## Where a number comes from, and the odds

Tap any underlined number on a character sheet (max HP, Defence, Min hit, Renown, I.M.P., each stat and combat stat,
each attack's to-hit and damage, spell uses) and a box opens under it listing every source and the total: race, class,
armour, quality, legendary items, the DM's gifts and anything else that counts. Tap it again, or Close, to shut it.
The breakdown is worked out by `whyOf` in creator.js from the same numbers the sheet uses, in both layouts. Printed
sheets and Word files keep the plain numbers.

Every roll button shows what you need and your chance (odds.js), such as "12 or more, 45%", counting advantage,
disadvantage, the bonus box and exhaustion. Attack buttons add the target's Defence from the "Target's Defence" box.

## Hero's saga

The character's ⋯ menu (or the Hero's saga button on a sheet you can only view) opens the character's story so far,
written by saga.js from what the site records: name, race, class, level, Renown and its title, background, the DM's
Marks, feats and other gifts, legendary items and whether they're bound, contracts marked done that credit the
character (and the ones they led), standing changes logged for them, downtime the DM finished, their Guild tier, and
the Hall of heroes if they've retired or fallen. Each reader sees only what they could already see elsewhere, so a
player's copy leaves out factions the DM hasn't revealed. Copy the saga puts it on the clipboard as plain text;
Print prints it on its own. The Hall of heroes (Party → Story) has a Their saga button too. A **Moments of the night**
chapter lists the nights the party voted this character's moment the best (see Moment of the night).

## History and undo

Every change to a saved character is kept (`history.js`, the `character_history` table in `setup.sql`): changes to the
sheet itself and changes at the table (HP, statuses, spell uses and the rest of the Play view), each with who made it
and when. The character's ⋯ menu has **History and undo**, in three lists: **At the table**, **The sheet** and
**Levels kept**. Each entry says what changed in words (such as "Took 8 damage (HP 40 → 32)"), and **Undo** puts the
character back as it was just before that change, after a **Yes, undo**. An undo is itself kept, so it can be undone
too. The Play view also shows the **Last change** for six hours, with **Undo** for the person who made it (and the DM),
for a slip on a phone mid-fight.

The latest 150 changes of each kind are kept per character; the sheet as it was at each level is kept for good. Only
the character's player and the DM can read the history or undo. Run the latest `supabase/setup.sql` first
(`character_history`, its two triggers and `history_restore`).

## Companions

Summons, tames, mounts and familiars get their own cards in a character's **Play** view (`companions.js`, the `companions` table in `setup.sql`).

- **Adding one.** **+ Add a companion**: what it is (Tame, Mount, Familiar, Summoner summon or Spell summon), its name, Max HP, Min hit, STR, DEX, WIS, speed, an initiative bonus, attacks (name, STR or DEX to hit, damage dice), abilities, and wildness for a tame. Where the rules already give a creature's numbers (the Gilded Covenant's clockwork list, written `**Name (N)** – 20 hp, 5 str, 10 dex, 2d6 damage`), the card offers **Use them**. It goes to the DM, and the sheet shows it as **With your DM**, **Sent back** (with the DM's note) or **Turned down**.
- **Approving (DM).** **Companions to approve** on the Session screen: **Approve**, **Change the numbers** then approve, **Send back** with a note, or **Turn down**. A card the DM makes is approved straight away. Once approved, only the DM can change its numbers.
- **The card.** HP with damage, healing and temp HP (damage comes off temp HP first), statuses, the stats, and each attack's **To hit** (a d20, the stat or more) and **Damage**, rolled into the dice log in the companion's name. A tame shows its wildness: **Reduce wildness (WIS check)** rolls against the character's WIS and lowers it by one on a pass; the DM has − and + beside it. **Let it go** removes a kept companion for good.
- **Summons.** A Summoner summon or spell summon is approved once, as a template, and listed under **Summons you can call**. **Summon** makes a fresh copy at full HP. If the spell needs concentration (`content/concentration.md`), summoning starts concentration on it, and stopping or switching concentration dismisses that spell's summons. Every summoned copy goes when the DM ends the fight (**End the fight** or **Clear the tracker**); **Dismiss** sends one away early.
- **The Summoner's cap.** A Summoner's sheet shows **Active summons N / cap**: 1, plus 1 with Grand Binding Circle (the class-wide benefits) and 1 more for each Summoner subclass they have. **Summon** stops at the cap for players; the DM can go over it.
- **In a fight.** Companions of the saved characters in the combat tracker join it by themselves, each with its own initiative row and card (damage and statuses there show on the player's sheet). **Remove from the fight** keeps one out. Players roll their companions' initiative from the fight view on their sheet, and the tracker fills it in, as it does theirs.
- **On the battle map.** A summon appears beside its caster's token when the campaign's battle map is up. **Put on the battle map** on a kept companion's card does the same (a mount is two squares). Its player can move it and give it an aura; its card opens from the token, and its ring shows its health.

Who can see and change them: the player and the DM see every card; others in the campaign see approved ones (in the fight view and on the map). Only the player and the DM change a companion, and only through the database functions (`companion_save`, `companion_review`, `companion_summon`, `companion_play`, `companion_roll`, `companion_end_fight`, `companion_token`), so two people changing HP at once can't overwrite each other. Run the latest `supabase/setup.sql` first.

## The story so far (Party → Story)

Per campaign, in four views:

- **Quests:** the party's open threads. The DM writes them (**+ New quest**): a name, what the party knows (with `[[Atlas entry]]` links), objectives to tick off, links to Atlas entries and contracts, and a note only the DM sees. A quest stays hidden until **Reveal**, and so does any objective marked **Hidden** (its text stays in a DM-only table until then). **Done** and **Failed** move it to **Finished**. Open quests the party knows about show on the home page.
- **Timeline:** every session, newest first: the DM's recap, then what happened (fights, discoveries, coin, items, levels), quests finished, damage dealt and creatures downed, the in-world date and the night's dice awards. This comes from the session screen when the DM posts the recap; older sessions show the recap only.
- **Dice luck:** every roll in the campaign's dice log (not secret rolls), per character: rolls, d20s, the average d20, natural 20s and 1s, and awards over the whole campaign: **Blessed dice**, **Cursed dice of the night**, **Steadiest hand**, **Biggest hit** and **Busiest dice**.
- **Hall of heroes:** retired and fallen characters, with their player, the date, a line for the hall and **Their last sheet**. A player (or the DM) sends a character here from the sheet's **⋯** menu, **Retire or mark as fallen…**: the sheet as it is goes into the hall and the character leaves the campaign (it stays in its player's list).
- **Download for Obsidian:** a .zip of markdown files to unzip into an Obsidian vault: a note per session (recap, notes, what happened, awards), per revealed quest (with objectives as tick boxes), per revealed Atlas entry, and per hero, plus an index, with `[[links]]` that work in Obsidian.

Needs the latest `supabase/setup.sql` (tables `quests`, `quest_secrets`, `heroes`, the `sessions.story` column and `hero_retire`). Files: `story.js`.

## Moment of the night

When the DM ends a session (**End session** on the table bar, new layout), a vote opens for the campaign with a short
list built from the night: natural 20s, the biggest hit, creatures downed and Marks given. The DM can also open it
from the Session screen's **Moment of the night** card: **Pick tonight's moments**, add their own, then **Open the
vote**. Players vote from the home page or Party → Story, or write their own moment and say who it's about. One vote
each; voting again changes it. The DM sees the tally, and **Close the vote** (most votes wins; a tie goes to the first
listed) or **Make this the one**. The winner goes into the recap draft on the Session screen, onto the session's
timeline entry and the Obsidian download, and into the hero's saga of the character it's about.

Tables `moment_polls` and `moment_votes`, functions `moment_open`, `moment_vote`, `moment_close`. Files: `moment.js`.

## Monster journal (Party → Monster journal)

What the party has learned about the creatures it has met, filled in by the DM from the combat tracker: each
monster's card has a **Monster journal** box with **Add as …** (or **Add, name unknown**, shown to players as what it
looks like), **Reveal its name**, quick buttons for its numbers, and a form for a weakness, resistance, immunity,
trait or note. Nothing goes in by itself, so the DM decides what the party knows. On the page the DM can rename an
entry, hide or show it, mark it met again, or delete it. Players read the entries the DM has shown and add their own
notes, written as one of their characters; they can delete their own notes. Search covers names, facts and notes.

Tables `monster_journal`, `monster_journal_refs` (which tracker creature is which entry; DM only) and
`monster_journal_notes`. Files: `journal.js`. Bestiary text and numbers aren't copied: only what the DM adds.

## Session zero (Party → Session zero)

A page per campaign for the table's tone, what to expect, **lines** (never in the game) and **veils** (off-screen
only), and other notes. The DM writes it, with quick buttons for common topics. Players read it and press **I agree
to these**; the DM sees who has agreed, and a change to the page asks everyone again. Players can send the DM a
private ask (a line or veil they'd like, or a question), with or without their name.

**The X-card.** Players have an X-card button on the table bar (new layout), on the Session zero page, and on the Play
view (old layout). It tells only the DM, with no name unless the player ticks to give it: the DM gets a notice on any
page within a few seconds (**Got it** clears it) and the card is logged on the Session zero page. Nobody else sees it.

Tables `campaign_safety`, `safety_agree`, `safety_asks`, `x_cards`; functions `safety_agree_now`, `safety_ask`,
`x_card`. Files: `safety.js`.

## Database version check (DM)

`setup.sql` has a `db_version()` function that returns the release number (79 now). When the DM signs in, the
site asks for it, and if the database is older than the site expects (or has no `db_version()` at all) a notice says
to run the latest `supabase/setup.sql` in the Supabase SQL editor. **I've run it: check again** asks again; **Not now**
hides it until the browser tab is closed. Players never see it. Each release that changes the database bumps both
`db_version()` in `setup.sql` and `NEED` in `dbver.js`. Files: `dbver.js`.

## What changed for you

After an update, a player's home page lists only the patch-note lines that touch their own characters: a line counts
when it names the character's race, a class or subclass they have, or a feat, spell, soft skill or item on the sheet.
**Got it** hides it (remembered on that device, per account) until the next update that touches them. The first time,
only the newest update counts. Files: `whatsnew.js` (names come from `namesOf` in `creator.js`).

## Patron god

The builder's **Name, level and age** step has **Patron god**: the gods from the Gods chapter, grouped as in that chapter,
or **Another (write it in)**, with a button to read about the one chosen. It shows on the sheet, in the printed
sheet, and as "Follows …" on the party page. Saved as `god` (and `godId`) in the character's data.

## Marks at the table

When the DM awards a Mark to a character in a campaign, the form has **Show it on the table screen, with the deed**
(ticked by default). The table screen then shows the Mark, who earned it and the deed for three minutes, and the
Session screen's recap draft lists the night's Marks. Table `mark_awards` (the party reads; the DM writes). Files:
`marks.js`.

## Handouts on a date

A handout the DM saves without showing can wait for **A date on the calendar** (it shows when the campaign calendar
reaches that day) or **The next session** (it shows when the DM starts the next session from the Session screen).
The list marks them **Waits for …**. On the old layout, the Session screen's Spotlight card lists handouts waiting
for the session with **Show them now**. Columns `handouts.show_day`, `handouts.show_session`; triggers on
`campaign_calendar` and `live_session`; function `handouts_release`.

## Spotlight check (Session screen, DM)

A Session screen card that counts, for each character since the session began (or the last 8 hours): their rolls,
handouts given to their player alone, Marks, and when they last rolled. Once there have been six or more rolls it
names anyone who has been quiet. It does not count combat turns. **Count again** refreshes it. Files: `spotlight.js`.

## Roll tables (DM → Run → Roll tables)

The DM's own random tables, in folders. One row per line; `3x ` in front of a line makes it three times as likely;
`[[Another table]]` rolls on that table (up to five deep); `{2d6}` rolls dice. **Add the starter tables** adds four
plain ones (weather, tavern events, rumours, the road). A quick-roll card is on the Session screen. Only the DM sees
them. Table `roll_tables`. Files: `rolltables.js`.

- **d100 tables:** a line can start with its range instead (`01–05 A bent spoon`, `96–00 …`, `00` is 100); a table
  written that way rolls a d100 (or the die its ranges add up to) and shows "d100 → 41: …". **Add the d100 tables** adds
  twelve ready-made ones from `content/d100.json` (pocket trinkets, strange happenings in town, wilderness discoveries,
  dungeon dressing, NPC quirks, gossip and rumours, omens, curious goods, complications, tavern patrons, books and
  letters found, odd magic), in folders starting "d100:". Tables already there by name are skipped.
- **Roll from anywhere:** Alt+T (or the **Roll a table** button bottom left on a laptop) opens a small roller on any
  page: type to find a table, Enter rolls the first. The new layout's search finds tables too ("Roll: …").

## DM screen (DM → Run → DM screen)

One page to keep open mid-session (`dmscreen.js`): **Rolls** (how rolls work, a suggested how-hard table from
Very easy +6 to Nearly impossible −6, and an odds calculator), **Money** (the coins from the item list, a converter
and a party split), **Quick tables** (pin roll tables and roll them in place), **Your notes**, and the quick rules and
statuses from the DM reference card, with **Print it**. Pins and notes are kept in `dm_store` (key `dmscreen`).

## Rumours (Party → Rumours)

Rumours per town (`rumours.js`). The DM writes each one with its town (from the Atlas), whether it's true, false,
partly true or not known yet, who tells it (players see this), and a note only the DM sees; **Roll one** takes a line
from any roll table with "rumour" or "gossip" in its name. **They heard it** marks it heard with the calendar day.
Players see only heard rumours, never whether they're true or the note (`rumours_heard`). The Session screen has a
Rumours card for the town the party is in, and the recap lists rumours heard since the last one. Table `rumours`.

## Villains (DM → Prepare → Villains)

A villain's scheme in stages (`villains.js`): goal, look, voice, lair, a faction, the stages (each with what's really
happening and the signs the party might notice) and some moves to make. Each stage takes a number of steps (3 by
default). **Ignored (+1)** moves it on, **Thwarted (−1)** and **Big setback** set it back, and it can move on by itself
every so many days on the calendar. **Show it as a clock** mirrors it on a faction clock (a threat) on the Clocks page.
New signs go into the recap draft, once. **Add the sample villain** adds Silas Marrowgold, the Lender, a generic
five-stage villain to change as you like. Kept in `dm_store` (key `villains:<campaign>`).

## Dungeons (DM → Prepare → Dungeons)

A keyed dungeon in one press (`dungeon.js`): pick heroes, level, a theme (crypt, caves, ruined keep, sewers, wizard's
tower, bandit hideout, sunken temple, mine), a size (about 6, 10 or 15 rooms) and the creatures' group. Rooms and
passages on a 5 ft grid, each room with a description (and a line from a "Dungeon dressing" roll table if there is
one), fights from the encounter suggester (the deepest room has the boss and a hoard), traps with checks and saves
against the hero's own stats, odd things and loot from the item list. **Send to the battle map** makes a battle map
with walls and doors for party sight; **Send to tonight's prep** adds its fights and a prep line to the Session screen;
**Keep it** keeps up to 12 in `dm_store` (key `dungeons`); **Copy the key** copies it as text.

## Letters (Party → Letters)

Players write letters between sessions from one of their characters in the campaign, to a person, faction or place
they've met in the Atlas, or to someone else by name. The letter is dated by the campaign calendar. The DM sees every
letter, answers in character (signed as whoever answers), and only the writer reads the answer; the home page says
when a letter comes back, and tells the DM how many are waiting. A writer can take a letter back until it's answered.
Table `letters`. Files: `letters.js`.

## Rivals (Party → Rivals)

Other adventuring parties on the guild board. The DM adds a rival party with a name, members, a guild tier and two
paces: **Patience** (an open contract left longer than this many days, or past its due day, goes to a rival) and
**Off-board work** (a job at their own colour this often). Rivals take jobs at their tier or easier, count them by
colour and are promoted by the same counts as the party. The guild board checks whenever the calendar moves (or
**Check the board now**); a job a rival takes moves to **Taken by rivals** on Contracts. Players see a rival once the
DM ticks **The players can see them**. Defaults: patience 10 days, off-board work every 7. Table `rival_parties`;
contracts gain `rival_id`, `posted_day` and the status `rival`; function `rivals_tick`. Files: `rivals.js`.

## Reference cards (Handbook page)

**Player reference card** and **The DM screen** open a printable page in a new tab: how rolls work, attacks and armour,
your turn, dodging, 0 HP, resting and an odds table for players; initiative, ranges and cover, light and vision,
travel, resting, renown, odds and the statuses table for the DM. Files: `refcard.js`.

## The fight on the Session screen (DM)

While a fight is running in the DM's browser (started from the Session screen's **Encounters for tonight**, or in the
combat tracker), it sits at the top of the Session screen: the round, whose turn it is and who's next, **Next turn**,
each combatant's HP with **Hurt** and **Heal**, their statuses (add one, take one off), and **Show it at the table** /
**Hide it from the table**, which sets the campaign whose table screen and players follow it. **Start the fight** on an
encounter now keeps you on the Session screen. Every step goes through the combat tracker's own code, so the full
tracker, the table screen and the players' live sheets stay in step. **Open the full tracker** goes to the combat
tracker. Files: `session.js` (fight card), `bestiary.js` (`fight.share`).

## Clocks (DM → Run → Clocks)

Progress clocks for factions, threats and the party's own projects, per campaign. A clock has 4 to 12 segments. Fill
one with **+1** (or take one off), or set **Ticks by itself every (days)** so it fills as the campaign calendar moves
(the database does it when the date changes; a clock counts from the day it was set ticking). **When it fills** and
the note are the DM's alone. **What moved** lists the clocks that changed since the DM last pressed **Got it**, on the
Clocks page, on the Session screen's Clocks card and in the recap draft. Tick **The players can see it** and the
clock shows on the party's Standing page under **Things in motion** (name, kind, revealed faction and how full; never
what happens when it fills). Table `faction_clocks`; functions `clocks_shown`, `_clocks_tick` (trigger on
`campaign_calendar`). Files: `clocks.js`.

## Player tracker (DM → Run → Player tracker)

Each character in the campaign at a glance, the one longest out of the spotlight first. **Hooks**: the DM's own list
of threads for that player (add, tick off, remove), plus letters waiting for an answer and downtime plans waiting for
review. **Not spent yet**: what's left to choose on the sheet (stat improvements, hit dice, milestone boons, soft
skill ranks, feats, SP, unused I.M.P.) and a level the DM gave that they haven't taken. **Last in the light**: their
last roll, Mark, moment of the night and handout for them alone. A note per character. A short version is on the
Session screen. Only the DM sees any of it. Table `player_hooks`. Files: `players.js`.

## Starter one-shots

`content/oneshots.json` holds twelve generic one-shots (no campaign lore): The Drowned Bell, Snowbound at the Lantern
Inn, The Pale Orchard, Heist at the Gilded Scale, The Last Ferry, The Bridge of Nine Tolls, The Clockwork Saint,
Beneath the Salt Mine, The Wedding at Crowmere, Hunt of the White Stag, Fever in Low Market and The Sunken Library.
The One-shots page offers **Add the starter one-shots**, which adds the ones not already on the shelf (a pack you've
changed is never overwritten). They name no creatures: each fight says to pick ones from the bestiary that suit the
party.

## One-shot shelf (DM → Prepare → One-shots)

A shelf of ready one-shots. Packs live in the database (only the DM can read them), so a campaign's lore never goes
into this repository. **Add packs from a file** (or **Or paste one**) imports a pack file; a pack with the same key
(or name) is replaced. Each pack shows its summary, hook, a "for you only" section, acts, people, places, details to
seed, quests, handouts, pregens, endings and what comes after. **Run it** sets it up in a new campaign or an existing
one: its quests (unrevealed, with hidden objectives), its handouts (unshown; a handout marked for the session waits
for the next one), its pregens (owned by the DM, to hand out) and, if ticked, its people and places in the Atlas,
hidden. **Clear this run** takes that back. **Download** and **Edit as text** give the pack as JSON.

Pack file format:

```json
{ "format": "handbook-oneshots", "version": 1, "packs": [ {
  "key": "a-short-key", "name": "Its title", "tagline": "", "level": "", "players": "", "length": "", "tone": "", "featuring": "",
  "summary": "", "dm": "for the DM only", "hook": "",
  "acts": [{ "title": "", "body": "markdown" }],
  "people": [{ "name": "", "role": "", "look": "", "notes": "", "atlas": true }],
  "places": [{ "name": "", "look": "", "notes": "" }],
  "details": [{ "where": "", "items": [""] }],
  "quests": [{ "title": "", "summary": "", "objectives": [""], "hidden": [""], "note": "DM only" }],
  "handouts": [{ "title": "", "body": "markdown", "when": "later or session" }],
  "pregens": [{ "name": "", "level": 1, "concept": "", "suggest": "", "items": [{ "name": "", "notes": "" }], "notes": "" }],
  "endings": [{ "title": "", "body": "" }], "after": [{ "title": "", "body": "" }], "notes": "" } ] }
```

Tables `oneshot_packs`, `oneshot_runs` (DM only). Files: `shelf.js`.

## Atlas

The **Atlas** tab (under Party) holds places, factions, people, creatures, items and lore. The DM writes every entry and decides when players see it:

- **See the web** draws the Atlas as a web: one dot per entry, coloured by kind, with a line for every `[[link]]` between them. Players see only what's been revealed; the DM can show hidden entries (faded) and entries with no links. Pick a dot to open the entry.
- Signed in as the DM, **+ New entry** adds one: kind, name, region (entries are grouped by kind, then region), an optional picture link, what the players learn, and **your notes**.
- Every entry starts **hidden**. **Reveal to players** shows it to every signed-in player; **Hide it again** takes it back.
- Write `[[Another entry]]` to link to another entry (or `[[Another entry|shown text]]`). A link only works for players once the entry it points to is revealed too; until then they see plain text. Each entry also lists the entries that mention it.
- **Your notes** are kept in a separate table only the admin account can read, so they never reach a player's browser.
- Players see only revealed entries, can filter by kind and search them, and the main search box finds them too.
- **Pictures:** in the editor, choose a picture or drop one on the box. It's shrunk in the browser (at most 2400 px, WebP) and stored in a private Supabase Storage bucket (`atlas`), so players can only load it once its entry is revealed. A link to a picture hosted elsewhere still works.
- **Maps:** any entry with a picture can be a map. Signed in as the DM, press **Use as a map: place pins**, click the picture where a pin goes and pick the entry it points to. To move a pin later, press **Edit the pins** and drag it, or press **Move** beside it in the list and click the new spot; a selected pin also nudges with the arrow keys (Shift for bigger steps). It saves when you let go. If the pin is one of the two that set the map's scale, the miles between them stay the same, so other distances on that map change with it. Players see a pin only once the map and that entry are both revealed, and each entry lists the maps it's on.
- **Scale, routes and travel:** signed in as the DM, **Set the scale** on a map with two or more pins: click two pins and type the miles between them (the picture's shape is saved too, so up and across measure the same). Anyone can then **Measure a route**: click the pins along the way, in order, for the distance in miles (**Undo the last pin**, **Clear**, **Done**). The DM also gets **Travel**: pick how they travel (on foot 24 miles a day, mounted 36, by cart 18, by boat 48: these only suggest the days, which you can change), pick the campaign if there's more than one, and the calendar moves on, the journey goes in its log, and the map shows "*Campaign* is here" on the last pin (also on the table screen). **Roll the road** first for the journey day by day: the weather (from your roll table called **Weather** if you have one, otherwise by the calendar's season) and, if you pick one of your roll tables and how often (every day to 1 day in 6), what happens on the road (a result starting "Nothing" counts as nothing). The weather goes into the calendar's log, which the players can read; what happens on the road goes on the Session screen's prep list under **Likely fights**, for the DM only. Files: `atlas.js` (`hb-prep` event), `rolltables.js` (`list`, `byName`, `rollText`).
- **Busy maps:** pins are numbered, with a key under the map grouped by kind; pointing at a pin or a line in the key picks it out and fades the rest. Only one name shows at a time unless **Show all names** is on (it's on by default for 8 pins or fewer). The kind buttons under the map show only places, people and so on. **Enlarge** opens the map full screen: drag to move around, and zoom with + and −, a pinch, or Ctrl + scroll (up to 600%), so crowded pins spread apart. Esc or Close goes back.

This is enforced by the database (row-level security on `atlas`, `atlas_dm` and `atlas_pins` in `setup.sql`), not just hidden in the page. **Setting it up (once):** run the latest `supabase/setup.sql`.

## Session screen (DM)

**Session** is the first tab in the DM group: one page for the night, per campaign (pick it at the top).

- **The party:** every character in the campaign, live from their sheets (HP, temp HP, statuses, who's down). Tap one to change their HP, statuses or uses. **Raise the party to level N** gives everyone below it a **Level up** prompt on their own sheet, so they still make their own choices.
- **Encounters for tonight:** build an encounter in Encounters, then **Add the one in Encounters** with a name. Each shows its KR and how it rates against this party. **Start the fight** puts the party's saved characters (linked to their live sheets) and the creatures into the combat tracker.
- **To reveal:** queue hidden atlas entries the party might uncover, then reveal each with one tap.
- **Loot:** items to tick off as you hand them out, and coin (`40 gp`, `12 gp 5 sp`, or a plain number for gold) that **Pay into the party account** adds to the campaign's party money.
- **Prep for tonight:** a checklist of **Scenes**, **Secrets and clues** and **Likely fights**, written before the night and ticked off as it happens. Tonight's planned encounters show under Likely fights by themselves and tick when you start them; travel on the Atlas adds what happens on the road. Ticked lines go into the recap draft (Scenes, Fights, Uncovered); posting the recap clears them, and the rest carry over to the next session. Kept in the plan (`prep`).
- **Quick rolls:** **Names** for any race from the naming table in its lore (`content/lore/*.md`): only the lore's own names, new names made up in the same style, or both; the lore's other name parts (clans, titles) come along underneath. **Places** names taverns, shops (by trade, with an owner named from a random race's lore) and temples of the Twelve Thrones. **Loot** rolls coin and items for a KR (or one of tonight's encounters) from the item list, with qualities, worth about the KR's share of silver. **People** rolls three whole NPCs (any race or one you pick, any walk of life or one you pick): a name from the lore, their age and look, a voice to play them with, what they want and a secret, from generic tables in `rolls.js`; **Another** rerolls one, and **Keep** saves them to the Atlas as a hidden person with the want and secret in your own notes on them. **Your people** lists the Atlas's people, newest first, so the Atlas is the roster. Loot can also be rolled for **the party's level** (a party of N at level L counts as KR N × L, a fair fight's worth; it starts from the campaign's characters) and for a **region** (forests and hills, swamps, desert, mountains, coast, caves and ruins, towns), which tilts the items towards what's found there (`regions` in `content/loot.json`); prices are the market list's. Names and places have **Save to the Atlas** (hidden until you reveal them); loot has **Add to tonight's loot**. The loot amounts live in `content/loot.json`, marked as a draft until you sign them off. Files: `rolls.js`.
- **Tonight's dice:** tonight's rolls per character (since the last recap), with the awards that go into the recap: natural 20s and 1s, the average d20, the biggest hit. The combat tracker's damage dealt and creatures downed are counted too. **Post** saves all of this with the recap for the campaign's timeline (Party → Story).
- **Notes for tonight:** only you see them.
- **Table dice:** roll for the table or in secret; the campaign's dice log is underneath.
- **End of the session:** fights started, entries revealed, coin paid out, items handed out and levels given are noted as you go. **Write the recap** turns them into a draft you can edit, then **Post to Notes** adds it to a new session (or an existing one) for the players.
- **Character rules:** how players in this campaign roll stats, and how many rerolls they get.
- **Contracts:** what's on the board or taken, with **Done** (pays the reward into the party account and credits everyone in the campaign for their guild tier) and **Failed**. Both go into the recap.
- **Downtime:** whether a break is open, how many plans wait for you and how many are approved, with a button to the Downtime page.
- **Next session:** offer dates (and where), see who said yes, maybe or no, and **Pick this one**. Players answer on their home page and in Notes, and see the picked date there.
- **Handouts:** write a letter or note, add a picture (shrunk before it's sent) or a link, then **Show it now** or **Save for later** and **Show** it when the moment comes. Shown handouts go into the recap.
- Starting a fight from here also lets the campaign's players follow it on their phones; in the combat tracker, **Players follow it in** picks the campaign (or nobody).
- **Backup:** **Download everything** saves the whole database as one JSON file: campaigns, sessions, notes, characters, live sheets, party money and the stash, shops and contracts, the atlas with your notes and pins, companions, the calendar, quests, the hall of heroes, sounds, downtime, standing, guild tiers, your monsters and these plans. The bestiary and final classes aren't in it (they're in `bestiary-data` and `finals-data`), nor the push notification secret.
- **v81 cards:** Villains (each scheme with Ignored and Thwarted), Rumours (the town the party is in), Coming up (the calendar), Soundboard (scenes), and Shops (restock between sessions) join the other cards. See their own sections.

The plan saves as you go, in a `dm_store` table only the admin account can read. Files: `session.js`. **Setting it up (once):** run the latest `supabase/setup.sql`.

## Settings

The gear button in the header (and the footer link) opens **Settings**: theme (match device, light, dark, candlelight), contrast, decoration (illuminated or minimal), text size, an easy-read font (Atkinson Hyperlegible), line spacing and animations. Choices are saved in the browser on each device, so there is nothing to set up. They are applied by a small script at the top of `index.html` before the page draws, so the page never flashes the wrong theme.

## Look and layout

Two switches, each kept in the browser on its own device and shown in **Settings** and at the foot of every page:

- **Look** (`hb-ui`): the tome (the default) or **Table Companion**, a cleaner app-style look in `ui2.css` and `ui2.js`. Switching needs no reload.
- **New layout** (`hb-layout`, off by default): a different way of getting around and of running the game, in `ux.js`, `ux-table.js`, `ux-char.js` and `ux.css`. Switching reloads the page. With it off, the site is exactly as before: `app.js` only creates the new layout when it is on (`NEWUX()`), every rule in `ux.css` is scoped to `html[data-layout="new"]`, and only the switch itself is added.

Both are set by the small script at the top of `index.html`, before the page draws. The new layout gives:

- **One search box:** Ctrl K (⌘K on a Mac), `/`, the header search, or **Find** on the phone bar. It finds handbook entries, pages, characters, the atlas and (for the DM) the bestiary, with a card for the highlighted result, and does the common jobs: `roll 2d6+3` (into the campaign's dice log), short or long rest (asks first, then runs the Play sheet's own rest through `Play.rest`), level up, open a character's Play, Sheet or Edit, switch theme, look or layout, and pin the page. **See every result** still opens the full results page. On a character's Play sheet, handbook results open in the rules drawer instead of leaving the sheet.
- **Getting around:** on laptops (1100 px and wider) a side menu grouped by task (your characters, At the table, Look it up, The party, and for the DM: run, prepare and site); groups you fold stay folded, and the button at the left of the header hides the menu and brings the tabs back. On phones a bar along the bottom: Home, your character, Find, Handbook and Menu (every page). Breadcrumbs show where you are, with a **Pin** button; pinned and recently viewed pages are on Home, in the menu and at the top of an empty search. Spell, subclass and class filters are remembered.
- **Names in the text:** races, classes and spells named in an entry become quiet dotted links (first mention only; not in headings, bold text or links, and not one-word spell names that are ordinary words). Hovering, tapping or Enter shows a small card (a sheet from the bottom on phones); its **Open** button shows the entry in the **rules drawer**, which slides in from the right, sits beside the page on wide screens when there is room, and has **Open as a page**. Esc or Close puts you back where you were. The site's own dotted tips for statuses and rule words are unchanged.
- **Long entries:** a contents bar under the title that follows you down the page, with **Find on this page**.

The game itself is in `ux-table.js` (styles in section 16 of `ux.css`), also new layout only:

- **Sessions:** the DM (always, even with characters of their own) starts a session from their home page (**Start session**, for the campaign chosen on the Table page) and ends it there (**End session**, which asks first), or it ends by itself 12 hours after it started. Starting a new one gives back every per-session use in the campaign on the server: uses on the sheet, and legendary abilities, charged spells and pools that lose some each session (pressing Start again while one runs gives nothing back). Players' pages check every 45 seconds. Needs the latest `supabase/setup.sql` (the `live_session` table and `session_now`, `session_start`, `session_end`); without it, Start session says so.
- **Tonight at the table:** while a session runs, Home becomes Tonight. A player sees their character's HP with Damage and Heal, conditions explained, uses left, the fight, the latest rolls, party money, news from the DM, notes for tonight and their other characters. The DM sees the whole party with live HP, statuses and Damage and Heal for each, the fight, the dice log, tonight's tools and the End session button. Find, pinned and recent sit underneath. With no session it's the usual home page.
- **The table bar:** while a session runs, the one strip shows the table bar on every page: HP (tap it for damage, healing, quick amounts and temp HP), conditions (tap one to read it in the drawer), concentration, whose turn it is, Look up and the Play sheet. The DM's bar shows the campaign, the turn, Look up, the tracker and Tonight. On a phone the character page's own bar (To do, SP and Save) takes the strip instead, so there are never two.
- **The Play sheet in four tabs:** On your turn (what's affecting you, legendary items, uses, spells, end-of-turn resets, the dice), Health (HP, death saves, Defence, min hit, concentration, statuses), Abilities, and Rest and notes. On laptops Health keeps its own column and the character's rail stands aside; on phones the Health tab opens first when you're down. `Play.sheet({ deck: true })` hands its parts to `window.HandbookUXDeck`; the old layout's Play sheet is unchanged.

The character page is in `ux-char.js` (styles in section 17 of `ux.css`, classes `cx-*`), also new layout only. creator.js hands it its own state, rules and editors through `API()`, so it works out no rules of its own, and every creator.js change sits behind `CHARUX()`:

- **One page, five areas:** Sheet and Edit become one page with Overview, Combat, Abilities and spells, Gear, and Story and notes. Each shows the character as it plays, with buttons that open the builder's own editors in place (with a Done bar). Background and notes are written straight onto the page; abilities and spells have a find box. The left column (chips on a phone) jumps to an area and counts what's left in each. **Edit all** keeps the full old form; Play is the four-tab sheet.
- **Still to choose:** the to-do list shows as prompts in the area each belongs to, and a tap opens the right editor. On a phone the character's own bar (Next, Play, Save) takes the one strip.
- **Levelling up:** one choice at a time (what you gain, each choice, review and finish) with a "Your numbers" panel showing before and after; stats are roll-under, so lower shows as better. Skipped choices become prompts on the page. Finishing saves.
- **Gear:** cards for worn and held, in the pack, and everything else. Each says what putting it on or taking it off would do (worked out by the builder's own rules on a throwaway copy), offers a swap when the slot is taken, and shows the I.M.P. meter and what binding a legendary item adds. A gear change on a saved character saves itself.
- The DM looking at a player's character gets the same page, read only, with the DM's give box at the top. The character header scrolls away with the page in the new layout.

The DM side (also new layout only):

- **The fight from the bar:** while the DM has a fight in the combat tracker on this device (session or not), the bar shows whose turn it is and who's next, with **Next turn** (or **Start the fight**) and **HP and conditions**: pick anyone in the fight (it starts on whoever's turn it is), damage or heal them, add a condition or take a stack off. It all goes through the tracker's own steps (`HandbookBestiary(...).fight`: `state()`, `next()`, `hurt(id, n)`, `status(id, st, by)`), so the tracker, the players' view of the fight and their live sheets stay in step. The bestiary's data loads first if the DM hasn't opened it this visit.
- **The DM's search box actions:** "start session" and "end session" (both ask first), "next turn", "damage goblin 7" / "heal Ottar 5" / "7 damage to the goblin", a condition and a name ("poisoned Daul", "add bleed to the goblin"), and "compare party". Anyone in the fight changes through the tracker; a party member who isn't in it, on their live sheet. Players never see these.
- **Compare everyone** (`#tab=chars&char=party`): every character in a campaign side by side, full width: player, race and class, level, live HP, statuses, defences, stats, attacks, languages, I.M.P. and what each still has to choose. From the Characters list, Tonight's party card and the search box.

Finishing (also new layout only):

- **The new-character guide:** a new character goes through the builder's own guide steps (`guideSteps`) one at a time in the level-up's style: the steps across the top and in the left column, the step's own sections, "Still to do here", **Skip for now** or Next, and a "Your numbers" panel (race, class, level, max HP, Defence, min hit, SP and skill ranks to spend, stats rolled). Finishing, or Skip to the character page, opens the character page, where anything skipped waits as a prompt. On a phone the strip has Next and Save, and the numbers come after the step.
- **The party pages** (The party, Party money, Shops, Contracts, Standing, Downtime, Story, Calendar, Atlas): on a phone every button, field and fold-out is at least 44 pixels each way (`body.ux-party-page`, ux.css section 19). Nothing moves.

On phones there is room for exactly one optional strip directly above the bottom bar (at the foot of the screen on wider screens). `HandbookUX.setStrip(node)` puts an element there (replacing what was there) and `HandbookUX.setStrip(null)` empties it; nothing else sits above the bar. Pinned pages, recent pages, folded groups and remembered filters are kept in this browser (`hb-ux-*` in localStorage).

## Party money

The **Party money** tab (under Party) gives each campaign a shared **party account** and each character a **purse**.

**Setting it up (once):** run `supabase/setup.sql` again in the Supabase SQL editor. It's safe to re-run; it adds the new tables and leaves existing notes and characters alone. Then, signed in as the admin:

1. Create the campaign on the **Notes** tab, if it doesn't exist yet.
2. Open **Party money**, and use **+ Add a player…** to add each player to the campaign.
3. Each player opens **Party money** and adds their saved character to the campaign. That gives the character a purse.

**Rules (enforced by the database, not just the page):**

- Anyone in the party can put coin from their purse into the party account.
- Taking coin out is a request. Asking counts as one approval; it pays out when one other player approves it. If the party account is short at that moment, it pays out once there's enough and someone presses **Try paying out**.
- Whoever asked can cancel a request; the DM can turn any request down.
- The DM can approve any request at once, and add or remove coin from any account (loot, rewards, fines).
- Players can give coin to another character in the same campaign, and spend from their own purse.
- Players see the party account and their own purses; only the DM sees every purse.
- Amounts are kept in copper: 100 cp = 1 sp, 100 sp = 1 gp, 100 gp = 1 pp.

## Party stash

In **Party money**, the **Party stash** holds spoils and gear the party shares. Anyone in the campaign can **Put something in** (same name and notes stack up). To take something out, **Ask for it** for one of your characters: like a party account withdrawal, asking counts as the first approval, a second player's approval hands it over, and the DM's approval (or the DM asking) hands it over at once. It then waits on that character's sheet until the player adds it to their inventory, so nothing is overwritten on a sheet someone is editing. The DM can also remove things (used up, sold, lost). Everything is in the stash history. The Session screen's Loot can send items straight into the stash.

## Shops

The **Shops** tab (under Party) lists the shops open in the campaign. The DM makes a shop with **+ New shop**: a name, where it is, a line players see, its prices as a % of the item list (set it for the town, supply and the party's standing; 100 is the item list's price) and what it pays for things (the item list's usual is 50%). Stock it from the item list (the price is worked out from the item, its quality and the shop's %, and can be changed) or with anything else at a price you write, with a number in stock or no limit. Players only see a shop once it's **open**.

- **Buying:** choose the character, how many and **Buy**. The coin comes out of that character's purse at once (it has to be there), stock goes down, and the item waits on the sheet to add to the inventory.
- **Selling:** pick something from the character's inventory and an asking price (the shop's share of the item list's price is suggested). It leaves the sheet while the offer stands. The DM **Pays it** (the coin goes into the purse) or **Turns it down** (it goes back on the sheet); the player can **Take it back** before then.
- Everything is in the shop's **Recent sales** and in Party money.
- **A faction's shop:** a shop can **belong to a faction** (an Atlas entry of kind Faction). Its prices then move with the buyer's standing (see Standing): 5% less for each step above Neutral, 5% more for each step below, and at −4 or below it won't trade at all (the DM can still buy for a character). The database charges this when someone buys (`shop_buy`), and the page shows each price for the chosen character, crossed out from the shelf price, with what the shop pays for things moving the same way. `shop_terms` tells the page what a character pays.

- **Haggling:** with a character chosen, a shop shows **Haggle (CHA n)**: once a week (the campaign calendar's week) a character rolls CHA (plus any bonus typed in) against the shopkeeper. The result moves that character's prices at that shop for the rest of the week: a natural 20 takes 20% off, beating the need by 10 or more 15%, by 5 or more 10%, passing 5%, missing by up to 5 nothing, missing by more adds 10%, and a natural 1 adds 20%. A generated shopkeeper's haggle toughness (Pushover +4 to Ruthless −6) is added to the roll. The roll goes in the dice log. `shop_haggle` rolls it, and `shop_buy` and `shop_terms` include it.
- **Towns and the market (DM only):** under the shop list, **Towns and the market** brings in the Market Price Ledger. Each town has a settlement size (Hamlet to Metropolis), reputation, sell rate and price wobble, market events (war, famine, festival… each fading out over its days), seasons from the campaign calendar, slow weekly drift if you turn it on, trade goods and a black market. **Prices in** shows every item list price in that town. The **shop generator** makes a shop of a kind (blacksmith, magic shop…) for the town's size, with a shopkeeper, a quirk, a haggle toughness and stock by category; **Keep it** saves it as a closed shop in that town. Magic shops always carry the enchanting reagents allowed by the town's size; alchemists carry Basic and Refined. **Restocks:** a kept shop restocks itself every Cemesday: when the DM opens the Shops page (or moves the calendar), towns catch up to the campaign day and any shop not yet stocked this week gets a fresh shelf (the generated lines are replaced; lines you added by hand stay). Players see the new stock once that has happened. **Bring in towns from the ledger page** reads a saved `price-ledger.html` (or its exported JSON) and adds its towns and kept shops, skipping any town already here by name. Once everything is across, the ledger page can be retired. Tables: `market_towns`, `shop_haggle`, and the `town_id`, `gen`, `stocked` columns on `shops` and `shop_stock`.

- **Between sessions (DM):** the Session screen's **Shops** card has **Restock the shops now**, and does it by itself
  when the recap is posted unless you untick it: lines you added by hand refill to their full number, kept shops get a
  fresh shelf, and each town's prices move a step. What changed is listed on the card. `shop_stock.full_qty` holds a
  line's full number.

Files: `table.js`, `market.js`, `market.css`. Buying, offers and answers go through `shop_buy`, `shop_offer`, `shop_offer_answer` and `shop_offer_cancel` in `setup.sql`; haggling through `shop_haggle`.

## Contracts

The **Contracts** tab is the guild's board for the campaign. The DM writes a contract (title, client, guild colour, reward, deadline, an optional due day on the calendar, details), saves it as a draft or **posts** it. Players see posted contracts and **take** one (or give it up). When the DM marks it **done**, the reward goes into the party account; **failed** pays nothing. Drafts and withdrawn contracts are only seen by the DM.

- **Guild colour:** from the Adventurers' Guild Charter: Green (Tier 5), Blue (4), Red (3), Black (2), Gold (1). A contract saved with another number before keeps it and shows as "Tier N". The board marks a job above what the party leader's tier allows: **Needs a sponsor** one colour up, **Above your tier** beyond that.
- **For a faction:** a contract can belong to a faction and be shown only at a standing (for example Friendly (+1) or better). Below it, players don't see it at all and can't take it (`contract_shown` in `setup.sql`); the DM always sees it.
- **Done:** the DM ticks who went and who led before it's marked done. They're credited with it for their guild tier (`contracts.credited`, `contracts.led_by`). The session screen's **Done** credits everyone in the campaign, led by the party leader.

## Calendar

**Calendar** (under Party) is the campaign's in-world date (`calendar.js`).

- **The world calendar** follows the Days doc: seven weekdays named for their gods (Cemesday, Pestusday, Chinosday, Thaxday, Zinkeday, Criday, Nuxday), 28 days a month (four weeks, so every month starts on a Cemesday), and 24 months: 1 to 6 spring, 7 to 12 summer, 13 to 18 autumn, 19 to 24 winter. The months are named for gods too: Aurennis, Samaril, Mellune, Cirrow, Apellith, Zephyrine (spring); Laesor, Chornath, Pyrrhane, Renomar, Halorine, Lyrandel (summer); Barlemas, Vinarel, Millanor, Cemeral, Hallarch, Morrowen (autumn); Borethal, Friskane, Iemaris, Thannox, Valairon, Quapeth (winter). The DM can rename any weekday or month, change a month's season or the days in a month, or add or remove months, under **Calendar settings** (kept in `site_settings`, key `calendar`). Renaming moves no dates.
- **Starting it (DM):** pick the date the campaign is on (2 Aurennis 1375 to begin with) and **Start it**. Until then players see "No calendar yet".
- **Today** shows the weekday, date and season (green for spring, blue for summer, gold for autumn, deep blue for winter), and where the party is after travelling. The DM has **+1 day**, **+1 week** and **Set the date**; each goes in the log under **What's happened**.
- **The month** is four weeks; ‹ and › move between months and **Today** comes back. Days show their events and any contract due. Tap a day to see what's on it. The DM adds an event there (with notes) and chooses whether players see it (**Show players** / **Hide it**); hidden ones are dashed and never reach players (the database holds them back).
- **Coming up** lists the next events and contract deadlines, with how many days away they are.
- **Kinds and repeats:** an event can be an event, festival, deadline, holy day or meeting, and can repeat every year or
  every month. **Moons** (Calendar settings) sets each moon's cycle and full day (one 28-day moon, full on the 14th, to
  begin with); full and new moons show on the month and in Coming up. The Session screen's **Coming up** card lists the
  next week to two months, with **To prep** for each. Needs the `kind` and `repeat` columns from the latest `setup.sql`.
- The date is also on the home page (**Today**) and the table screen. A contract with a due day shows "Due 22 Aurennis · 12 days left" on the board.

It needs the `campaign_calendar`, `calendar_events` and `atlas_scale` tables and the contracts' `due_day` column from the latest `supabase/setup.sql`.

## Downtime (Party → Downtime)

What each character does between sessions (`downtime.js`).

- **A break (DM):** **Open a break** of so many days (1 to 365), with an optional name and a note to the players (where they are, who can teach what). It starts on the campaign's in-world date. Players get a notification. **Change it** edits the days, name or note; **Cancel it** throws it away with its plans. One break per campaign at a time.
- **Planning (players, or the DM for them):** each character plans their days, up to the break's length, in one or more activities. The page works out the numbers:
  - **Craft:** any item with a recipe, its materials, quality, how many, tools (have, hire, buy), a rented forge or workshop and the Artisan feat, as on the Crafting page, at the character's own rank in the item's skills (from their sheet). The time is rounded up to quarter days. The whole cost is paid when the work starts. Bought tools come too. The item lands on the character's sheet (to add to the inventory, like a shop purchase) or in the party stash.
  - **Train:** one more rank in a soft skill: 20 days × the new rank, and a teacher at 5 sp a week × the new rank, paid for the days spent. The player names the teacher (a rank above the rank trained to). Renown limits are checked and shown as warnings. The rank arrives as a rank from the DM (the sheet's DM-given ranks), so the sheet's rank rules still judge it.
  - **Work:** a day's pay by the rank of the skill used: 20 cp untrained, 2 sp Trained, 5 sp Expert, 20 sp Master, 1 gp Grandmaster, 5 gp Legendary.
  - **Research:** a question, where and how, and any coin spent. The DM writes what they find.
  - **Faction work:** errands for a faction the party knows. The DM decides what it does for standing.
  - **Carouse:** where, and the coin spent. The DM writes what they hear.
  - **Recover:** rest; full HP and statuses cleared.
- **Answering (DM):** each plan shows what it will do if approved. **Approve** it as it is, or **Open it** to change the result: coin in or out, items (to the sheet or the stash), a soft skill rank, standing changes (the party's, or one character's), a private handout to that player, Atlas entries to reveal (the Atlas is shared by every campaign), and rest. **Send it back** (with a note) or **Turn it down**. **Approve all as they are** approves every waiting plan. A player can change or take back a plan until it's answered; their plans can't carry standing, handouts or reveals, which only the DM adds.
- **Closing (DM):** **Close the break** applies every approved plan at once in the database, moves the calendar on by the break's days (with a line in its log) and leaves out plans nobody answered. A plan whose purse can't pay its cost waits as **Short of coin**; **Try again** under Earlier breaks once there's coin. Coin goes through the purse's history as **Downtime**.
- **Long jobs:** crafting or training that needs more days than the break has carries on: in the next break the player presses **Carry on** (it starts with the days already done) or **Give it up**. What's made or learned lands when the last day is done.
- **Earlier breaks** keep every plan and what came of it. The home page has a Downtime line while a break is open; the session screen a Downtime card.

It needs the `downtime_breaks` and `downtime_plans` tables and the `downtime_*` functions from the latest `supabase/setup.sql`. The rules (rates and days) are at the top of `downtime.js`.

## Standing (Party → Standing)

Where the party stands with the world (`standing.js`), in three parts.

- **Factions:** the party's standing with each Atlas faction, from −5 to +5: Nemesis, Hostile, Unfriendly, Distrusted, Wary, Neutral, Friendly, Trusted, Honoured, Revered, Exalted (the DM can rename them under **Names of the steps**, kept in `site_settings`, key `standing`). The DM adds a faction from the Atlas, moves the party's standing with **−1** and **+1**, and can nudge one character up or down on top of the party's (shown as "+1 → Trusted (+2)"), with an optional reason. Every change is logged with the in-world day under **What changed**. Players see factions that are revealed in the Atlas and that the DM has added and not hidden (**Hide from players**). A faction's Atlas entry shows the party's standing too.
  - **Add a faction (DM):** a name, a line about them and whether players can see it yet adds it to the Atlas and picks it here, without leaving the page. **Add 14 generic factions** adds the usual powers (The Crown, the City Watch, the Merchants', Thieves', Adventurers' and crafters' guilds, the Temple, the Mages' Circle, the Nobility, the Common Folk, the Assassins, the Rangers, the Cult, the Mercenary Companies) hidden, skipping any already there; rename and reveal them in the Atlas.
  - What it does: a faction's shops charge 5% less a step above Neutral and 5% more a step below, and won't trade at −4 or below (Shops); a faction's contracts can need a standing (Contracts); downtime results can change it.
- **Adventurers' Guild:** each character's tier from the Charter: 5 Basic Member (Novice), 4 Junior Member (Apprentice), 3 Full Member (Journeyman), 2 Senior Member (Veteran), 1 Elite Member (Legend), with their colour and token, and the party leader. The party can take jobs up to the leader's colour, and one colour higher with a sponsor. Each card counts the finished contracts the character is credited with by colour (and how many they led) against what the next tier asks: 10 Green for Tier 4; 20 Blue with 5 led for Tier 3; 15 Red with 8 led and 1 sponsored Black for Tier 2; Tier 1 can't be counted towards. The DM sets the tier (**Add to the Guild**, **Change**), the leader, a note, and contracts done before the site counted them. Promotion stays with the DM.
- **Renown:** each character's Renown (1 + level ÷ 10) and its title, from the Core rules. Renown itself doesn't change here.

Only the DM changes standing (`standing_set`) and guild tiers (`guild_set`, `guild_remove`). It needs the `faction_standing`, `standing_log` and `guild_members` tables and the new columns on `shops` and `contracts` from the latest `supabase/setup.sql`.

## Holdings (Party → Holdings)

The keeps, ships, shops, temples, guildhalls, airships, caravans, inns, wizard’s towers, arenas, theatres, mercenary companies, titled manors and hidden sanctums the party owns (`holdings.js`, `holdings.css`). Sixteen kinds (with the mine or quarry and the vineyard or orchard), twenty upgrades each.

- **The catalogue** is `content/holdings.json`: each kind's price, base income a week and twenty upgrades (cost, what it does, any extra income), staff roles with their wages a week, and a d20 event table. Every number is in gp. It's marked `"draft": true` until Josh signs it off: the DM's page shows a Draft note until it's set to false.
- **A new holding (DM):** pick the kind and a name, then **Grant it to the party** or tick **Sell it to the party** and set the price, which comes out of the party purse (`holding_make`).
- **Each holding** shows its income, wages and what goes into the party purse each week; its staff (the DM sets how many of each); upgrades built and still to build; the log. The DM can rename it, add notes, hide it from players, or delete it.
- **Upgrades:** players **Ask for it** with an optional reason (`holding_ask`, one open ask per upgrade); the DM **Builds** it, paid from the party purse (`holding_build`), or turns the ask down (`holding_decline`). **Take off** removes one (nothing comes back).
- **Money:** every Cemesday the income less wages goes into the party purse, settled from the DM's browser when the Holdings page opens or the calendar moves (`holding_money`, like the market's restocks). If the purse can't cover a loss, nothing is taken and the log says so.
- **Events (DM):** **Roll an event** rolls the d20 table (stone walls give a re-roll on 1 to 3; a strongroom stops thefts). **Apply and log it** moves any money and logs it; **Show the players** sends it as a handout.
- **Kinds with rules of their own** (a `special` on the kind; their state is in the holding's `extra` column):
  - **Mercenary company** (`company`): troops are staff marked `troop`. **Quality** (Green, Seasoned, Veteran, Elite) multiplies troop wages and adds to its roll. **Morale** (Broken to Loyal) drops a step each week its wages go unpaid (a chaplain stops it below Shaken); at Broken a quarter desert. **Send it on a contract** rolls d20 + quality + upgrades against a target by the contract's tier (`company.targets`): a success pays the reward less the cut (20%, 15% with a paymaster) and marks the contract done; a failure loses a quarter of the troops (an eighth with healers).
  - **Land and a title** (`title`): the title (`titles`, Lord of a manor to Count) adds taxes each week, the liege (an Atlas faction) takes the `tithe` %, and a **Title at risk** warning shows when standing with the liege is −2 or below. Its events table replaces two rolls with a levy and a petition.
  - **Hidden sanctum** (`sanctum`): the key or phrase that opens it; no events and no thefts.
- **Seasons:** a kind with `seasons` (0 spring to 3 winter; the vineyard has autumn) earns its `harvest`, and each upgrade's `harvest`, only in weeks whose Cemesday falls in those seasons (from the calendar's months); `income` is every week. An upgrade with `allSeasons` makes every week a harvest week.
- **Upgrades on the event table:** `reroll` re-rolls a 1 to 3 once (stone walls, timber shoring), `cancels` lists rolls that cost nothing, `halves` rolls that cost half, and `remap` turns one roll into another (the mine's Delve deeper makes a 4 a 2). A strongroom stops events marked `theft`.
- What upgrades do beyond income (no forge rent, faster training and so on) is written on each one for the DM to apply; the Crafting estimate and Downtime don't read them yet.

It needs the `holdings`, `holding_log` and `holding_asks` tables and the `holding_*` functions from the latest `supabase/setup.sql`; all three are in **Download everything**.

## Card games (Party → Card games)

One page for every card game (`cards.js`, `cards.css`). A row of choices at the top picks the game, kept in the address (`#tab=cards&pick=poker`): Embers, Fates, Masks, Blackjack, Poker and Draw a card. A player sees only the games revealed in the chosen campaign, plus Draw a card, which is always there; the DM sees all six, each marked Revealed or Hidden. Old addresses (`#tab=embers`, `#tab=fates`, `#tab=masks`) open the page on that game.

## Embers (Party → Card games → Embers)

A tavern card game (`embers.js`, `embers.css`, cards in `content/cards.json`, marked `"draft": true` until Josh signs it off).

- **The game:** each player brings a deck of 20 and draws 6. Each round both play up to 4 cards face down into three lanes (the Hearth favours Coins, the Road Blades, the Crown Stars: +1 there), then reveal. Abilities happen in order: Gust, Mirror, Burn, Scorch and Bribe, then Rally, Pair and Lone. The higher total takes a lane; more lanes takes the round; 2 rounds takes the game (at most 5 rounds). Each new round draws 3, plus one a Draw card played, up to 8. The numbers are under `rules` in the file; the four suits and 36 cards (commons and rares) under `cards`.
- **Your cards:** each character takes a starter deck once (`ember_starter`), buys packs of 5 from their purse (`ember_pack`, 5 gp, about one card in seven rare), wins cards, and is given cards by the DM (`ember_give`). The deck builder saves a deck of up to 20 (`ember_deck_save`; 2 of an ordinary card, 1 of a rare or legend).
- **House players (DM):** a name, how good they are (Novice plays at random; Regular, Sharp and Card shark try more plays against guesses at yours, and a card shark knows your hand), a favourite suit, the most they'll stake, whether they wager a card, and the house (an Atlas faction) they play for. Hidden ones aren't offered. Players can always play a stranger, just for fun. A game against a house player runs in the browser and is settled by `ember_npc_end` (coin from or to the character's purse; a wagered card, only if the player ticked it).
- **Cheating:** once a game against a house player, peek at one lane or palm two cards, on a Sleight of Hand roll at the table. Caught, the player loses the round, and the log says so (with the house) for the DM to act on.
- **Against another player:** a challenge (`ember_challenge`) with an optional stake and an optional card wager; the other player accepts or turns it down (`ember_answer`). Each round's cards are hidden until both have played (`ember_place`, which checks the cards are left in the deck); both browsers work out the round the same way and report it (`ember_report`). When the reports agree on enough rounds, the game settles; if they ever differ, it's marked disputed for the DM.
- **Legend cards (DM):** made on the page (`ember_legends`: name, suit, power, up to 3 abilities, flavour) and seen by players only once someone in their campaign owns one, so story cards stay secret. Give them with Give cards.
- **What happened:** every pack, gift, game and caught cheat goes in `ember_log`, shown to the DM.

It needs the `ember_*` tables and functions from the latest `supabase/setup.sql`; they're in **Download everything**.

## Fates (Party → Card games → Fates)

A push-your-luck card game (`fates.js`, `fates.css`, the deck in `content/fates.json`, marked `"draft": true` until Josh signs it off). It uses the Embers house players and log.

- **The game:** one shared fate deck of six omens (Raven, Moon, Serpent, Crown, Rose, Key), each numbered 1 to 6, plus special cards (the Ward, the Wanderer, Ill Wind, the Lantern, Doom and Fortune; what each does is in the file). On your turn you draw into your pot, then bank it into your score or draw again. A second card of an omen already in the pot loses the pot. Once someone reaches the target (40), the round is finished and the highest score wins; a tie is a draw.
- **Against house players:** a player seats one character with up to five house players (or one to three strangers, just for fun). The stake is the same from each player, at most the lowest of the house players' limits: win and the character takes it from each house player, lose and they pay it once, and a draw pays nothing. Folding a staked game loses the stake. Settled by `fates_end`.
- **House players' play:** a Novice banks on a whim; a Regular banks at 9 or three omens; Sharp and Card shark count the deck, and a card shark behind takes more chances. All but the Novice use the Lantern and play to catch the leader in the last round.
- **Cheating:** once a game against house players, peek at the top card or slip it to the bottom, on a Sleight of Hand roll at the table. Caught, the player loses their pot and 5 from their score, and the log says so.
- **The DM's table:** the DM seats up to six characters and house players on one screen and passes it round. Each losing character pays the stake to the winner; if a house player wins, every character pays. Settled by `fates_table_end` (DM only).
- **What happened:** every game goes in `ember_log`; the DM sees the Fates ones under **Games played**.

It needs `fates_end` and `fates_table_end` from the latest `supabase/setup.sql` (and the Embers tables).

## Masks (Party → Card games → Masks)

A bluffing card game (`masks.js`, styles in `fates.css`, the deck in `content/masks.json`, marked `"draft": true` until Josh signs it off). It uses the Embers house players and log.

- **The game:** a deck of five masks (Thief, Priest, Knight, Queen, King, low to high), 6 of each, and 6 wild Fools. Everyone is dealt a hidden hand of 5. In turn, each player bids that there are at least so many of one mask among every hand (Fools count as any), beating the last bid with a higher count or the same count of a higher mask, or calls the last bidder a liar. Every hand is shown: if the bid holds, the caller loses a card, otherwise the bidder does. The loser bids first next round, with fresh hands. With no cards you're out; the last one holding cards wins.
- **Against house players:** as in Fates (one character with up to four house players, or one to three strangers just for fun; the same stake from each, at most the lowest limit; win and take it from each, lose and pay it once; folding loses the stake). Settled by `masks_end`. Hidden hands mean there is no shared-screen table for several characters.
- **House players' play:** they work out how likely a bid is from their own hand. A Novice bids on a whim; a Regular calls below 40%; Sharp (35%) and Card shark (30%) bluff now and then, and a card shark reads the masks the player has bid.
- **Cheating:** once a game, peek at the last bidder's hand (or the next player's), on a Sleight of Hand roll at the table. Caught, the player loses a card, and the log says so.

It needs `masks_end` from the latest `supabase/setup.sql`.

## Blackjack and Poker (Party → Card games)

Two classic games with an ordinary 52-card deck (`classic.js`, styles in `cards.css`), played like Fates against the Embers house players or strangers, and logged in `ember_log` (the DM sees them under **Games played**).

- **Blackjack:** everyone plays against a dealer: a house player chosen as dealer (who covers the stake, up to their limit) or the tavern's own dealer, just for fun. Up to four house players can sit beside the player. Hit, Stand, Double on two cards, Split a pair once (split aces get one card each). The dealer checks for blackjack under an ace or a ten-card and stands on every 17. Blackjack pays 3 to 2. Four decks in the shoe.
- **Poker:** Texas hold 'em, fixed limit, with up to five house players (or one to five strangers, for fun). The stake is the small bet: blinds are half the stake and the stake, the turn and river bet twice the stake, and three bets a round at most. Ties share the pot.
- **Money:** each staked hand is settled as it ends by `classic_end` (a win from the house players, a loss from the character's purse, never more than they hold). The database refuses more than a hand can win or lose (Blackjack 4 stakes; Poker 18 stakes lost, or 18 from each other player won). A game for fun is logged once, when the player leaves the table.
- **House players' play:** at Blackjack a Novice plays on a hunch, a Regular plays the dealer's card, and Sharp and Card shark also double and split by the book. At Poker they judge their chances by dealing out the rest of the hand many times: a Novice calls too often, and Sharp and Card shark bluff now and then.
- **Cheating:** once a game at a house table, on a Sleight of Hand roll at the table: at Blackjack peek at the dealer's hidden card; at Poker peek at the next player's cards or swap your lower card for one up your sleeve. Caught, the hand is thrown in (and lost), and the log says so.
- **The DM's table:** several characters (and house players) on one screen, passed round. At Poker each player's cards stay face down until they tap **show my cards**. Settled by `classic_table_end` (DM only), hand by hand.

They need `classic_end` and `classic_table_end` from the latest `supabase/setup.sql`, and the widened `card_games` list of games.

## Draw a card (Party → Card games → Draw a card)

The Trickster's deck (`draw.js`). Each character has their own 52-card deck, kept and shuffled by the database (`trick_decks`, `trick_draw`), so a draw can't be picked, and each draw goes into the table's dice log like a roll, with the cards and how many are left. Draw one, a Three Card Pull, or any number (for Deck Scatter, Flourish Volley, Kingmaker). Each card shows its damage (its number; picture cards 15, aces 20) and its suit's effect in or out of combat, read from the Trickster's Luck of the Draw in `content/classes.md` (jacks the minor effect, queens the effect, kings the greater effect, aces the effect and a random one, picked by the database). A Three Card Pull works out colour, suit and runs. Cards stay out until **Shuffle the deck back** (Deck Mastery, after a short rest; `trick_shuffle`). **Practice** draws on this device without a character and isn't logged.

## Revealing the card games

Embers, Fates, Masks, Blackjack and Poker are hidden from players until the DM reveals each one, campaign by campaign, with the switch at the top of its page (`games.js`; the `card_games` table and `card_game_reveal`). Until then a player doesn't see it on the Card games page, and the games' own functions refuse them. Draw a card is never hidden. Patch notes don't mention the games, so they stay a surprise.

## Handouts and the next session

When you make a handout, **Who sees it** is **Everyone** or a tick for each player: a handout for some players reaches only them (the database keeps it, and its picture, from everyone else) and never shows on the table screen, even when the DM is signed in there. The list says who each one was for.

Handouts the DM shows pop up on players' screens (on whatever page they're on, within about 20 seconds) and are listed under **Notes**, with the latest on the home page. Pictures are stored in a private Supabase Storage bucket (`handouts`), so players can only load one once its handout is shown.

The next session's dates are at the top of **Notes** and on the home page: answer **Yes**, **Maybe** or **No** for each date (tap again to take it back). Once the DM picks one, it shows there instead.

## Table screen

**Table screen** (under Party) is for a TV or laptop at the table. Pick the campaign; it shows the fight the DM is running (turn order, whose turn, the party's HP, enemies in words, death saves), the last few rolls from the dice log (never the DM's secret ones), and the map the DM picks (with revealed pins only, even when the DM is signed in), or the battle map (below). A handout the DM shows takes the main space for 15 minutes, or until **Stop showing the handout**. **Full screen** hides the rest of the site. It updates every few seconds.

## Battle map

The table screen can show a **battle map** instead of a picture. It's built for laptops: everyone opens **Party → Table screen** on their own, and the TV can show it too.

**Switching it on (DM).** On the table screen, **Battle map** switches every screen in the campaign over; **Show the picture instead** switches back. Players follow your choice. If an atlas map is showing, the button reads **Battle map of** that map and puts it up: the battle map already made from it, or a new one the first time (the Grid tool opens so you can line its squares up).

**Maps (DM).** **Set up → Add a map**: upload a picture (it's shrunk to 2400px and kept private to the campaign), or use a revealed atlas map. Click a map's name to put it up; rename or remove it there too (removing a map removes its tokens).

**Lining up the grid (DM).** After adding a map the **Grid** tool opens. Type how many **squares across** the picture has (or the square size in pixels), then drag the map to slide the grid onto the picture's squares; the arrows nudge it a pixel at a time. **Each square** is 5 or 10 ft. **Show the lines** turns the drawn grid off for maps that already have one.

**Tokens.** **Set up → Add the party** puts every character in the campaign on the map; **Add the fight's enemies** adds the enemies in the combat tracker's shared fight (tick **Add them hidden** first to keep them off players' screens); **Add a token** adds anything else (an enemy, an ally or NPC, or a marker) at any size. New tokens appear near the middle of what you're looking at. Players drag only their own character; you drag anything. Distance shows as you drag.

**The card.** Click a token to open its card on the right. Your own character's card is your live sheet: HP, statuses, uses, spell uses and the dice. Other characters' cards show their HP and statuses. As DM you get anyone's full sheet, plus the token's name, size, colour, **Hide from players** and **Remove**. Escape or × closes it.

**Turns and health.** When you share a fight from the combat tracker, the token whose turn it is glows. Rings show health: amber for hurt, red for badly hurt (half or less), grey for down. Enemies are matched to the tracker by name, so keep the token's name the same as the tracker's.

**Hidden enemies (DM).** A hidden token never reaches players' screens at all (the database doesn't send it). You see it faded with a dashed edge. Show it from its card or from the Set up list when it appears.

**Fog (DM).** The **Fog** tool paints over squares: **Reveal** or **Hide**, with a brush of 1 to 9 squares, or **Hide all** / **Reveal all**. Players see solid fog; you see it shaded. Enemies and other tokens under fog are covered for players; the party's own tokens stay on top. Fog only covers the picture: it isn't a lock, so keep real secrets in hidden tokens.

**Ruler and templates (everyone).** **Ruler**: drag from one square to another; diagonals count as one square. **Template**: pick a circle (radius), cone or line (length) or square (across), pick the size in feet, then press where it goes (for cones and lines, press where it starts and drag to aim). Everyone sees templates; click one to remove it if it's yours (the DM can remove anyone's, or **Clear all**). They stay with their map.

**Pings (everyone).** Press and hold an empty spot on the map (or Alt-click it) to ping it: a ring pulses there on every screen for a moment. The DM's **Pings bring everyone** (in the toolbar) makes the DM's pings move everyone's view to the spot.

**Auras.** A token's card has **Aura**: pick how far it reaches (5 to 60 ft) and give it a name if you like, and a ring is drawn round the token on every screen, moving with it. Players can set one on their own character; the DM on anything. **No aura** takes it off.

**Moving around.** Drag the background to pan, the mouse wheel (or a trackpad pinch) zooms, **Fit** shows the whole map, and **My character** finds your token. On a phone, drag with one finger and pinch with two. Keys: **M** move, **R** ruler, **T** template, **F** fog, **G** grid (the last two for the DM), **+** and **−** zoom, **Delete** removes the selected template.

**Walls, light and sight (DM).** The **Walls & light** tool (W): drag from grid corner to corner to draw a **Wall** or a **Door**; click a door (with this tool, or in Move) to open or close it; **Light** places a torch, lantern, campfire or bigger light in a square; **Erase** removes a wall, door or light. **Light** in the toolbar sets the whole map to Daylight, Dim or Dark. Tick **Party sight on** and players only see what the party can: a square is seen if no wall or closed door is in the way and it's lit, or it's dark but within a token's dark sight. The party shares what it sees. Squares they've seen stay on the map, dimmed (your screen saves them into the fog), and squares they've never seen are black. Enemies out of sight vanish from players' screens (you see them faded). **See what the party sees** shows you their view. A token's card has **Light and sight**: what it carries (players can set their own character's) and, for the DM, how far it sees in the dark; characters use their race's `darksight` (and a race's `light`, like the Luminkin's glow) unless you change it. Maps saved from the Map maker come with the sketch's walls drawn in. Needs the latest `supabase/setup.sql` (`battle_maps.vision`, `battle_tokens.light` and `sight`, `battle_light`). It's for the table, not for secrets: walls and lights reach every screen.

It updates within a few seconds on every screen (straight away where Supabase Realtime is on). It needs the battle map tables from `supabase/setup.sql`: run the latest one first.

## Soundboard (table screen)

The table screen has a **Sound** card. Everyone ticks **Sound on this screen** on the device that should play it (browsers only play sound after a click) and sets its volume. The DM uploads sounds under **Your sounds** (MP3, OGG, WAV or M4A, up to 25 MB each; Supabase's free plan holds about 1 GB in all) as **Music** (one track at a time, looping), **Ambience** (as many layers as you like, looping) or **Effects** (play once), then plays and stops them; each playing sound has its own volume for everyone. Every screen plays the same thing in step, within a few seconds. Sounds are kept in the private `sounds` bucket under the campaign, listed in the `sounds` table; what's playing is in `table_screen.data.sound`. Needs the latest `supabase/setup.sql`.

- **Scenes:** with sounds playing, **Keep as a scene** saves them (and their volumes) under a name; **Play** starts a
  scene in one press and stops everything else. Scenes are on the table screen's Sound card, the Session screen's
  **Soundboard** card, and a prep line for a scene can carry one to play. Kept in `dm_store` (key `scenes:<campaign>`).

## Rolls to Discord

On the **Session** screen, the **Discord** card links a campaign to a Discord channel: in Discord, channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL, and paste it there. Every roll that isn't secret is then posted to the channel by the database itself (a trigger on `rolls` using the `pg_net` extension), so the link stays in `campaign_discord`, which only the DM can read. **Send a test** checks it. Turn on **pg_net** in Supabase (Database → Extensions) first. If Discord can't be reached, rolls still save.

## Phone notifications

Players can get notifications on their phone or computer for handouts the DM shows them, dates offered or picked for the next session, money requests (and answers to their own), their turn in a fight, and downtime (a break opening, or a plan sent back or turned down). Each device turns them on in **Settings → Notifications** and picks which. On an iPhone or iPad the site has to be added to the Home Screen first.

**Setting it up (DM, once):**

1. Run the latest `supabase/setup.sql`, and turn on **pg_net** in Supabase (Database → Extensions).
2. Make a pair of keys: `npx web-push generate-vapid-keys`.
3. In Supabase, Edge Functions → Secrets: add `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT` (`mailto:` and your email) and `NOTIFY_SECRET` (any long random text).
4. Deploy the function in `supabase/functions/notify`: `supabase functions deploy notify --no-verify-jwt` (or make a function called `notify` in the dashboard, paste in `index.ts`, and turn Verify JWT off).
5. On the site, **Settings → Notifications → Set up notifications**: paste the public key and the secret and save. The function's address fills itself in.

How it works: each device's subscription is saved in `push_subs` (only its owner can see it). Triggers on `handouts`, `next_session`, `money_requests` and `fight_view`, and the downtime functions, call `notify()`, which posts to the function with the secret; the function sends the pushes and forgets devices that have gone. The public key is in `app_config`; the function's address and secret in `push_config`, which nobody can read.

## Edit content (DM only)

**DM → Edit content** changes the handbook on the site: races, classes, subclasses, spells, rules sections, gods and items. Open anything in the handbook and press **Edit** next to its kicker, or start something new under **Add something new** (pick what, where and a name). The editor shows the entry as it is in the file, with a preview; **Save for everyone** puts it live straight away (the site reloads to show it). **Undo my edit** goes back to the file's version, and **Remove from the handbook** takes it out.

Edits are kept in Supabase (`content_edits`, which everyone can read and only the DM can change) and laid over the files in `content/` as the site loads, so nobody needs a new zip. To fold them into the repo, **Download** each edited file and put it in `content/`, then **Clear the edits** once it's live. A race, class, subclass, rules or gods entry is its whole `## Name` block; a spell is its one line; an item is its JSON. Lore files aren't editable here yet. **Find drafts and check the wording** lists every rule and class guide marked Draft, with **Approve**, and a wording check across races, classes, subclasses, rules and spells: stats or HP in small letters, words borrowed from D&D with no rule here (spell slots, saving throws, DC, attunement…), metres, "damage out", "per fight", durations with no number, "difficulty" and "rule of cool". The editor shows the same check under its preview as you type. Nothing is changed for you; each line has **Open**.

## Print the handbook

**Print the handbook** (in the footer) lays the handbook out as a book in a new tab: a cover, contents with page numbers, running heads, page numbers, and an index of every race, class, subclass, spell, rules section and god. Tick which parts to include (spells are off by default, as they're the longest) and pick A4 or Letter. When the pages are laid out, **Print or save as PDF**. It uses Paged.js (`vendor/paged.polyfill.min.js`, MIT, licence in `vendor/paged.LICENSE.txt`), lays out best in Chrome or Edge, and includes any edits made on the site. The whole book is about 300 pages and takes a minute or two.

## Crafting

The **Crafting** tab (under Handbook) is for players: pick an item, its materials and a quality for an estimate of what it costs to commission, what it costs to make yourself, what it's worth and what a merchant pays if you make and sell it, how long it takes and how much it weighs. **Your rank** in the item's Crafting skills is a field: Expert and up work in half the time (Soft skills: Expert), and a merchant pays 80% of the materials and forge or service fees plus a share of the workmanship that grows with rank (Trained 50%, Expert 60%, Master 70%, Grandmaster 80%, Legendary 90%). The same estimate prices crafting in Downtime, at the character's own rank. Exotic metal smithing and rare-wood carving are part of a commission's price but free if you make it yourself (you're the smith); a warning shows when the rules need Grandmaster for the material (Smithing, Woodworking). Time is kept in part days. Making it yourself costs the materials and any special work, plus a rented forge (metal items, by the day) or workshop (by the week) if you tick it; anything paid by the day (the forge, divine forge access) uses the cheapest mix of days, week passes (5 days' price) and 30-day passes (18 days' price), and the tools for each Crafting skill the item needs: already yours, hired (about a tenth of their price a week) or bought. The Artisan feat halves the materials for the skill you pick. **Copy a link to this estimate** gives a link that opens the same choices for someone else. It uses the item list, recipes and maths from the Market Price Ledger, priced for an ordinary market, without the ledger's town settings. Choices are remembered in the browser.

**Enchantments and stored spells** follow the ledger: an item holds as many enchantments as its quality allows (Normal and Good 1, Great and Masterwork 2, Legendary 3, Artifact 4, Poor and Broken none; +1 for Orichalcum, Runeforged Steel, Mageweave, Witchwood or Eternium), each with a tier (1 to 9), how it works (permanent, recharging, charges, single use) and whether it's conditional (−40%) or has a drawback (−30%). Each needs an enchanting reagent of its tier (Basic 1.5 gp, Refined 4.5 gp, Potent 15 gp … Divine 1,500 pp); a hired enchanter adds a fee (the tier's price less the reagent), and the second, third and fourth enchantments cost ×1.5, ×2 and ×3. Ticking **A party member enchants it** drops the fee: you pay only the reagent and spend casts one tier higher, counted against the daily casting limits (editable under the form). A spell vessel (wand, rod, staff…) instead stores one spell up to the tier its quality allows, using a reagent of the spell's tier.

**Enchanting table** (`enchant.js`, `enchant.css`, below the estimate): the runes game from the Arcane Workshop. Choose the character, the item from their inventory, the enchantment's name and what it does, its tier and how it works. **Pay the reagent and cast the runes** takes a reagent of that tier from the character's purse (or tick that it's already in the pack, for the DM to check) and the database draws 12 runes plus 6 a tier (18 at tier 1, 48 at tier 6), with as many vowels as the player chose, from the game's weighted satchels. The player writes the enchantment using only those runes (each used once; own words welcome); the runes used against the tier's mark (8 + 4 a tier: 12 at tier 1, 32 at tier 6) is the chance it binds, at most 95%. The character's Enchanting rank (their own ranks plus the DM's) adds perks before sealing (`enchant_tweak`, counted in `item_enchants.perks`): Trained redraws 1 rune from its own satchel, Expert up to 3, Master also gets a blank rune (✶) that stands for any letter, Grandmaster picks 1 rune outright and Legendary 2. Tap a rune to use them. The inscription check: words not in `content/words.txt` (about 54,000 common English words, loaded only when an inscription is shown) are pointed out to the player when they seal and marked on the DM's card; made-up words are still allowed. **Seal the inscription**, then **Invoke fate** spins the Wheel of Fate once; the database rolls it (`enchant_seal`), so it can't be redrawn or respun. A binding goes on the item as waiting for the DM; a fading spends the reagent; walking away from drawn runes spends it too. The DM sees **Enchantments waiting for you** on the same page and approves (at the tier they choose, with a note) or turns it down (the reagent goes back to the purse). A player can withdraw one still waiting (reagent back) or take one off the item. The character sheet shows "Enchanted: …" beside the item. Without a character in a campaign the table is practice: nothing is paid or saved. Table: `item_enchants`; functions `enchant_draw`, `enchant_tweak`, `enchant_seal`, `enchant_answer`, `enchant_withdraw`. More minigames can be added beside it in `enchant.js`.

**Recipes to be found** (`recipes.js`, under the estimate): the recipes in `hiddenRecipes` in `content/items.json` (Draft: tier 3 and up, and the spell vessels) have to be found. Players see who in their party knows one; anyone can still commission one. A player learns one from a pack entry named like "Recipe: Musket" or a scroll (**Read the book**), or by taking one of the items apart (**Take it apart**); either uses the item up (`recipe_learn`). The DM teaches one (from a teacher, a book, a scroll, taking one apart) or takes it away (`recipe_teach`, `recipe_forget`). Downtime's Craft only offers a character the recipes they know. Table: `character_recipes`.

## Item list

`content/items.json` is the item list from the Market Price Ledger (items, materials, qualities and crafting recipes). The character builder's inventory suggests items from it as you type, and shops are stocked from it. Weapons and armour carry a `fight` entry with their fighting numbers: weapons `dice`, `stat` (Melee or Ranged), `hands` and `tags` (the weapon types matched against each class's weapons line); armour `slot`, `def` (Defence), `minHit` and `thp` (temp HP). Both have `mat` and `kg`: their main material (`metal`, `wood`, `leather` or `cloth`) and how much of it, from the item's recipe. The numbers are for the standard material (steel, oak, cured leather, wool). Armour's come from its recipe: light armour (tier 1 or lower) gets temp HP from how much cloth, leather and metal it holds (15–25 for body armour) and no Min hit; heavy armour gets 20–40 temp HP, Defence and Min hit from its metal. Featherlight chain shirt and dragonhide armour are a chain shirt and hide armour with a set `material` (mithral, dragonhide).

**Materials.** In the inventory and when stocking a shop, an item from the list can be made of any material of its kind (**Made of**). Its numbers then scale by that material's tier against the standard's: each tier up alternately adds +1 damage and a bigger damage die (1d8 → 1d8+1 → 1d10 → 1d10+1 → 1d12; past a d20 it's +2 a tier); armour gets +1 Min hit and +20% temp HP a tier, and +1 Defence every two tiers (body armour and shields). A worse material takes the same off. A shop's suggested price adds the difference in what the main material costs per kg. The rule is in Core rules → Attacks and armour. Special materials also carry `fx`: `w` (on a weapon) and `a` (on armour), a line of rules text each. It counts only when the material is the item's main one, and shows in the sheet's attack notes and armour list, the inventory, the PDF and Word sheet, shop stock and the crafting estimate. It's text for the table to apply, not worked into the numbers. `fightDraft: true` means the numbers are a first draft; change any in the file, and set it to `false` once they're signed off (the inventory stops saying they're being checked).


## Search

The search box finds rules, races, classes, subclasses, spells, gods and patch notes (and, signed in, the Atlas and for the DM the bestiary). It forgives typos: when nothing matches, a word is swapped for the closest word in an entry's name ("gorgonbood" finds Gorgonblood, "fireblal" Fireball), with a line saying so. When even that finds nothing, it offers the nearest names as **Did you mean**.

## Accessibility

Every page has a top heading for screen readers, **Skip to the page** is the first thing the Tab key reaches, keyboard focus stays on the card or tab you were on when the page redraws, and the colours meet the WCAG AA contrast ratio in light and dark. Checked with axe on 16 pages, light and dark.

## Offline and phones

**Installing it as an app:** on a phone, open the site and use the browser's **Add to Home Screen** (Safari: the share button; Chrome: the menu, then **Install app** or **Add to Home screen**). On a laptop, Chrome and Edge show an install button in the address bar. It then opens full screen with its own icon, like any app. This comes from `manifest.webmanifest` and the pictures in `icons/` (the gold d20 on dark leather); the `<link rel="manifest">` and Apple lines are at the top of `index.html`.

`sw.js` keeps a copy of the site's own files, so once someone has visited, the rules, races, classes, spells, gods and crafting open without signal. Each new version (the `CACHE` name at its top, changed with every update) saves the whole site when it installs. The code, styles and pictures then come straight from that saved copy, so repeat visits open at once even on a slow phone. The page itself and the rules (`content/`) still come from the network first, so an edit to a rules file shows straight away; if the network takes more than 2.5 seconds, the saved copy is used and the fresh one is saved for next time. When a new version takes over while the site is open, a note says so with a **Reload** button. Supabase (notes, characters, party money, the bestiary) is never stored and needs a connection.

On phones (700 px wide or less), the sections (Rules, Characters, Notes and so on) are in a bar at the bottom of the screen, buttons and links are bigger, and an arrow appears beside a section's pages when there are more than fit. Long pages get a round **back to the top** button once you've scrolled down.

An open character has its name, HP (live from play mode), temp HP, Defence, Min hit, hit die and Renown pinned at the top with Sheet, Edit and Play; on a laptop the left rail lists SP and ranks left, the to-do list, and the sections (or, on the sheet, its parts to jump to).

The site has five areas along the top (on a phone, along the bottom): **Home**, **Character** (your characters), **Handbook** (races, classes, subclasses, spells, final classes for those allowed, rules, gods and crafting), **Party** (party money, shops, contracts, notes, atlas and the table screen) and **DM** (the DM only). Old links keep working: the pages kept their `#tab=` names.

Signed in, the home page is your table: the campaign's name, your first character large (HP, temp HP from armour, Defence and Min hit, level, with **Play mode** and **Open sheet**), your other characters, the next session vote, and what's new since last session (contracts, the latest handout, the latest note, atlas entries revealed in the last 30 days; the DM also gets a link to the Session screen), then the handbook's sections. Signed out, it's the handbook's welcome page. A section with nothing open uses the full width rather than sitting beside an empty page.

## Keeping the database awake, and backups

**Awake:** Supabase pauses a project on its free plan after a week with little database activity, and everything that needs signing in stops until you press **Resume project** in the Supabase dashboard. To stop that happening over a long break, `.github/workflows/keep-supabase-awake.yml` calls `keep_alive()` in the database every three days. It uses the same public key as the site, reads nothing and changes nothing.

- **Setting it up (once):** run the latest `supabase/setup.sql` (it adds `keep_alive()`), then put the workflow file in the GitHub repo at exactly `.github/workflows/keep-supabase-awake.yml`. The web uploader can skip folders whose names start with a dot, so the sure way is **Add file → Create new file**, type that whole path as the name, and paste the file's contents in.
- **Checking it works:** the repo's **Actions** tab → **Keep Supabase awake** → **Run workflow**. A green tick means the database answered.
- GitHub stops scheduled jobs in a repo that has had no commits for 60 days and emails you first; any upload starts them again. Once the weekly backup below is set up, it switches both back on every week, so this shouldn't happen.

**Backups:** the free plan keeps no backups. **Session → Backup → Download everything** saves the whole database as one file. The session screen reminds you when the last one is more than two weeks old (or there's never been one), with a button to make one there and then. The date of the last backup is kept in `dm_store` (key `backup`). Keep the files somewhere safe, off the laptop as well.

### Weekly backup to Google Drive

`.github/workflows/weekly-backup.yml` makes a backup every Sunday (03:17 UTC) and saves it to a **Handbook backups** folder in your Google Drive as `handbook-backup-YYYY-MM-DD.tar.gz`. Each one holds:

- `public.sql`: every table, with its rows, functions, rules and permissions. That covers characters, campaigns, notes, the atlas, money, the bestiary and the final classes.
- `auth-users.sql`: the sign-in accounts, so characters still belong to the right players after a restore.
- `storage/`: every picture in Supabase Storage (atlas maps, handouts, portraits), one folder per bucket.

**Six copies are kept:** the four newest (about 1, 2, 3 and 4 weeks old) and two older ones, about 3 months and about 6 months old. With only six copies the older two can't be exact. Every 13 weeks, the copy leaving the four newest is held back, so the "3 months" copy is 4 to 16 weeks old and the "6 months" copy is 17 to 29 weeks old. Everything else is deleted, and goes to Drive's bin for 30 days. Until the backups are old enough, there are fewer than six. Each run also records the date for the session screen: **Backup** shows "Last backup: … the weekly one to Google Drive". If no backup has run for two weeks, the reminder appears and tells you to check the **Actions** tab. GitHub also emails you when a run fails.

The repo is public, and so are its Actions logs. The workflow only logs file names and sizes, and the backup goes nowhere but your Drive. It contains the accounts' emails and password hashes (not the passwords), so keep the Drive folder to yourself.

**Setting it up (once, about 15 minutes):**

1. **The database address.** In the Supabase dashboard, press **Connect** at the top, then choose **Session pooler** and copy the URI. It looks like `postgresql://postgres.adeahwjowoywcunewwno:[YOUR-PASSWORD]@aws-0-….pooler.supabase.com:5432/postgres`. Put your database password in place of `[YOUR-PASSWORD]`, without the brackets. If you don't know it, use **Project Settings → Database → Reset database password**; the site doesn't use it, so nothing else changes. Use the session pooler address, not the direct one: GitHub can't reach the direct one.
2. **The storage key.** Go to **Project Settings → API Keys → Legacy API keys** and copy the `service_role` key (**Reveal**). It can read everything, so it only ever goes in a GitHub secret, never in a file.
3. **Google Drive access with rclone,** on your laptop:
   1. Install rclone (rclone.org/downloads) and run `rclone config`.
   2. Choose **n** (new remote), name it `gdrive`, and choose **Google Drive** as the storage.
   3. Leave client_id and client_secret blank.
   4. For the scope, choose `drive.file`. This lets it see only the files it makes itself.
   5. Leave the root folder and the service account blank, and answer **No** to advanced config.
   6. Answer **Yes** to auto config. A browser opens; sign in to the Google account you want the backups in and press **Allow**.
   7. Answer **No** to a shared drive, then **Yes** to keep the remote.
   8. Run `rclone config show gdrive` and copy everything it prints, starting at `[gdrive]`.
4. **The GitHub secrets.** In the repo on GitHub, go to **Settings → Secrets and variables → Actions → New repository secret** and add three secrets:
   - `SUPABASE_DB_URL`: the address from step 1.
   - `SUPABASE_SERVICE_KEY`: the key from step 2.
   - `RCLONE_CONF`: the text from step 3.
5. **The workflow.** Use **Add file → Create new file**, name it `.github/workflows/weekly-backup.yml` and paste the file's contents in. The web uploader can skip folders whose names start with a dot.
6. **Check it works.** Go to the **Actions** tab, choose **Weekly backup to Google Drive** and press **Run workflow**. A green tick means a backup is in **Handbook backups** in your Drive. A red cross shows the failed step: a missing secret is named in the first step, and a wrong password fails at **Dump the database**. Running it twice on the same day replaces that day's file.

**Restoring.** You need `psql`, which comes with PostgreSQL. Unpack the backup first.

- **Into a new, empty Supabase project:**
  1. In the SQL editor, run `drop schema public cascade;`.
  2. Run `psql "<the new project's session pooler URI>" -f auth-users.sql`, then the same with `-f public.sql`.
  3. In **Storage**, make buckets with the same names as the folders in `storage/`, and upload each folder's contents.
  4. Change the project address and public key in `notes.js` and the keep-awake workflow, and the `SB_URL` and secrets of this one.
- **Into the same project, after losing data:** do the same, but skip `auth-users.sql` (the accounts are still there) and only upload any pictures that are missing.
- **One table only:** open `public.sql` in a text editor and copy that table's `COPY … FROM stdin;` block into a file, then run it with psql after emptying the table.

## Site effects

**DM → Site → Effects** switches each of the small bits of theatre on or off for everyone: dice that tumble (gold for a natural 20, a red crack for a natural 1), wax seals on statuses, HP bars that drain, candles for death saves, the level-up flourish, character seals in their class's colour (for characters with no class yet; the rest show their class pin), glowing Marks, illuminated drop caps, the page turn, gods' banners, bestiary danger ribbons, gilded tier 6 spells (gold-leaf border, a corner flourish in the school's colour, an illuminated capital on their page), school marginalia (each school's motif drawn faintly down both edges of its spell, school and subclass pages), seasonal snow and embers, and the Candlelight theme. They're all on until you switch one off. **Try them** at the bottom shows a natural 20, a natural 1, a level-up and either season. Anyone who reduces motion (on their device or in Settings) gets the still versions.

On the table screen, each new roll tumbles into **The dice** as it arrives, with natural 20s and 1s picked out; rolls already there when the screen opens stay still.

**Setting it up (once):** run the latest `supabase/setup.sql`, which adds the `site_settings` table. Anyone can read it; only the DM can change it. Until it's there, changes on the Effects page only affect your own device.

Gods' banners come from each god's **Sacred things** line: the colours after "Colours:". The Primordials, the Namewright, the Twelve Thrones and Hircisos each have their own emblem, drawn from their holy symbol, in `emblems.js` (matched on the start of the entry's name, which is also where the four without Sacred things get their colours). Any other god with a Sacred things line gets a plain banner with a simple charge picked from their name and Titles. The dice effect is on the dice tray and the dice log, not on the table screen.

Files: `fx.js`, `emblems.js`, `spellbook.js` (the school marginalia drawings, in `MOTIF`), and the `fx-` rules near the end of `style.css`.

## Map maker (DM only)

DM → Prep → **Map maker** turns a rough MS Paint sketch into a textured, gridded battle map. Paint flat colours (each colour is a material: green grass, blue water, black walls and so on; the colour key on the page lists them all), then paste the sketch with Ctrl+V, drop it on the page or choose the file. On desktop Chrome, **Open & watch file** keeps an eye on the sketch: save it in Paint (Ctrl+S) and the map redraws by itself.

- **Colours in your sketch** lists every colour found, with how much of the map it covers. Change a colour's material from its dropdown; the choice is remembered for that colour on this device.
- **Scale and grid:** how many squares across, and how many pixels each square gets. Walls, floors, cobbles and roads keep your exact shapes; grass, water and other natural edges get a wobble you can turn down. **Variation** gives a different version of the same sketch; the same sketch and variation always give the same map.
- **Save as a battle map** adds it to the chosen campaign's battle maps with the grid already lined up (no lining-up step), and without grid lines painted in, since the battle map draws its own. Pick it under Set up on the battle map.
- **Add to the Atlas** makes a new Atlas place with the map as its picture, hidden from players until you reveal it there.
- **Download** (PNG, JPEG or WebP, with or without the grid painted in) and **Copy image** are for using the map elsewhere.
- Maps on the site are at most 2400 px across, so saving is held until the map fits; the page tells you the most pixels per square that will. For example, 30 squares at 70 px is 2100 px. Downloads can be bigger.
- Everything is drawn in your browser (2 to 3 seconds for a normal map on a laptop, longer on a phone). Nothing is sent until you save.

The battle map's **Add a map** panel links here too. The drawing code is the standalone Sketch to Battlemap tool's, unchanged.

Files: `mapmaker.js`, the `.mm-` rules near the end of `style.css`.

## Legendary forge (DM only)

DM → Prep → **Legendary forge** makes legendary gear and artifacts and gives them to characters (`legend.js`; tables `legend_items` and `legend_sets`, run the latest `setup.sql`). Only the DM can read those tables: a character's player gets their items through `legend_held()`, which leaves out every part above the item's stage, every hidden part not yet revealed, and all DM notes.

- **An item:** name, epithet, Legendary or Artifact, its I.M.P. cost (0 to 10), a base weapon or armour (from the item list or your own numbers; it counts whenever it's equipped, with the Legendary +3 or Artifact +4 quality), opening line, appearance, damage line and closing line.
- **Stages:** name them (Dormant, Awakened…) and set which one it's at. Every part belongs to a stage; players see only the stages reached. Any part can also be **hidden**, and you tick **Revealed** when they find it out (saves at once).
- **Parts:** forms (the player switches between them on the Play sheet); numbers the sheet applies while it's bound and equipped (extra damage dice or damage on its attack, crit range, Defence, Min hit, temp HP, stats, max HP, speed, I.M.P., spell uses, resistances and immunities), each with a condition (always, below half HP, in a form, while a status is on, while a pool holds enough, while the set is complete); riders on a hit, crit or kill; abilities (passive, active or final trait, with uses per turn, combat, rest, long rest, day, week, month or session, a roll, a status, healing, a pool or HP cost, and "upgrades …"); pools like Tithe; bound spells (charges, stored and refilled, at will, or uses per period); drawbacks; a will; and "bound to one wielder" (once bound, only you can unbind it).
- **Sets:** a set holds shared pools, numbers and bonuses by pieces worn (bound and equipped); a set ability can replace a piece's ability by name (for example its final trait).
- **Giving it:** pick a character and Give: it waits on their sheet like things from the stash. If they still have an old line for it, the new one isn't added twice. Take it back, bind or unbind it, mark it as refusing its wielder, or leave a note on their card, from the same page. The preview shows everything, or just what the player sees.
- **On the sheet:** the inventory shows a Legendary or Artifact badge, a Bind button and the card, and how much I.M.P. is used. I.M.P. is the race's, plus **Extra I.M.P.** you give under "DM: give this character something", plus what items add, from 0 to 10. Legendary items can't be sold in shops.
- **On the Play sheet:** forms, pool counters, ability buttons that count uses and roll into the dice log, bound spells with Cast, and rests that bring uses and charges back and drain pools. New week and New month buttons appear when an item needs them.
- **Riders (Hit, Crit, Kill):** each item with riders or pool gains has a "Struck with it" row. A crit counts as a hit too. Pools fill on the sheet; each rider rolls its dice (or healing) into the dice log through `legend_rider()`, which only fires riders the player can see, from a bound item they hold. A rider with a status names a target, picked from the fight you're sharing; your combat tracker picks the roll up within a few seconds and adds the stacks to that enemy (by name), and lists it under "Legendary riders from the party". Statuses for party members are left for you to add by hand.
- **Upgrades:** an ability tagged "upgrades Forceful Shot" (several can be split with / or commas) shows as "Upgraded by …" under that ability on the character sheet and in its exports. Names that match nothing are listed in the sheet's Legendary items section.
- **Print and Obsidian:** the forge prints the card or saves it as a markdown note, either everything (hidden parts marked, DM notes included) or just what the player sees. A player's own card has the same two buttons.
- **The server checks I.M.P.:** `legend_bind()` works out the limit itself: the race's I.M.P. (a list built into `setup.sql` from `content/races.md`; change it there too if you change a race), plus your Extra I.M.P., plus what their other bound items add, at most 10. Giving an item to someone new clears its note and refusal.

Your existing items (Bloodtithe and Wretchhide, Voidcaller and Wraithplate, Leviathan's Bane and Crown of the Lost Sea, with the Twiceslain and Ruler of the Depths sets) are in `legend-data/legend-items.sql`, twelve more ready-made ones (with the Hunter's Oath set) are in `legend-data/new-items.sql`, three sets of three (the Vigil of Lamps, the Pale Court, the Red Harmony) are in `legend-data/new-sets.sql`, and three sets for Renown 6+ (the Colossus Regalia, the Dreamer's Raiment, the Maker's Tools) are in `legend-data/renown6-sets.sql`. Fourteen more single items, from Renown 1 to 6+, are in `legend-data/more-items.sql`: 50 items and 9 sets in all. `legend-data/all-items.sql` is all of them in one file. Run them in the SQL editor after `setup.sql`, in any order. All are safe to run again, and each new one starts with a DM note to check it before giving it. Like the bestiary data, it stays out of this repo.

## Class pins

Every class has a silver enamel pin, like a badge you could wear. The picture on it changes with the character: each class has a starting picture, and one for each subclass. The **leading subclass** (the one with the most SP spent in it; a tie goes to the one listed first in the handbook) decides which picture shows, and its mark is set on the picture. Round the rim there's one setting per subclass: a plain rivet until the character spends SP in that subclass, then that subclass's mark in enamel. A Mage's pin is their school's sigil on the school's colour, with their subclasses as marks. Cleric and Warlock pins change with the path (Dawn or Dusk, Demonic or Celestial) as well as the subclass.

Where they show: the class and subclass lists and pages (a subclass page shows its own picture; a class page shows each path's pin by its subclasses), the class picker in the character builder (it updates as SP is spent), the character sheet's header and the home page's character (in place of the lettered seal; a character with no class yet keeps the letter), the session screen's party, the table screen's turn order, and a small pin on the edge of each character's battle map token. Below about 32 pixels a pin is just its picture and colour.

**The rest of the party's pins:** players can't open each other's characters, so a character's pin is saved with it (`data.pin`) and `campaign_characters()` in `supabase/setup.sql` hands it to the party with the name. Run the latest `setup.sql` for this. A character's pin reaches the battle map and the table screen once its owner has saved it since this update; until then their token shows initials. Nothing else from the character is shared.

**Changing a pin:** everything is in `pins.js`. Each class has `subs` (each subclass's mark and its enamel colour, in handbook order), `start` (the starting picture) and `pics` (one picture per subclass). A picture is a list of layers, `['icon-name', x, y, size, { r: turn, f: flip, c: enamel colour, o: opacity }]`, on a 64 by 64 pin with its centre at 32, 32. The icon shapes are kept in `ART` at the top of the file; to use a new one, add its path from the icon's SVG at game-icons.net under its name. A new subclass in `subclasses.md` needs its mark and picture added here too; until then it gets no setting on the rim and the class's starting picture.

**Credit:** most pictures are built from icons by Lorc, Delapouite and contributors at Game-icons.net, under CC BY 3.0. The credit, the licence link, what was changed and the list of icons used are in `vendor/LICENSE-game-icons.txt`; keep that file with the site.

Files: `pins.js`, the `.cpin` rules near the end of `style.css`.

## Portraits

Every saved character can have a portrait. On the sheet, **Add a portrait** opens a picture, and the player drags and zooms it into a circle. It's shrunk in the browser to 512 px (WebP, or JPEG where the browser can't make WebP) and stored in a private Supabase Storage bucket, `portraits`, as `<character id>/<file>`. The `portraits` table says which file is each character's current one.

- **Who sets it:** the player for their own characters, and you for anyone's (the same buttons show when you open a player's sheet). **Change portrait** replaces the file; **Remove it** deletes it.
- **Who sees it:** the owner, you, and the players in the character's campaign. The storage rules check this, so nobody else can load the picture.
- **Where it shows:** the sheet's header, the characters list, the home page, the session screen's party, the table screen's turn order, the battle map token (in place of the initials) and the Party page. The class pin sits on the portrait's edge as a badge. A character with no portrait keeps its pin or initial as before.
- **Exports:** the PDF and the Word file both start with the portrait.

**Setting it up (once):** run the latest `supabase/setup.sql`. It adds the `portraits` table, the `portraits` bucket (1 MB a file) and their rules, and gives `campaign_characters()` two more columns, `portrait` and `card`.

Files: `portraits.js` (the crop dialog, uploading and the short-lived picture links), the `.pt` rules in `style.css`.

## Unlocks (DM)

Race Feat 3 and Feat 4, Prime races and sixth subclasses are unlocked in play, and only you unlock them. Open a player's character, then **DM: give this character something → Unlocks**, and tick what they've earned:

- **Race Feat 3 and 4:** each shows its unlock condition from the race's `**Unlock:**` line. On a half variant the player picks the parent each of feats 1 to 4 comes from (`data.raceFrom`, `{1:'a'|'b', …}`; by default 1 and 3 from the first parent, 2 and 4 from the other). A race whose HP is "As base race" or that has a "Pick another race" trait (Half Blood, and its Prime) asks for a former race and its trait 1 or 2 (`data.formerRaceId`, `data.formerTrait`); the former race gives the HP, I.M.P. and languages. A Prime race uses the stats of the race it is the Prime of. Until it's ticked, the player sees the feat locked with its condition; once ticked, it counts on the sheet, in Play mode and in the exports. Race feats cost no SP.
- **Prime:** the Prime of their race. Prime races can't be picked in the builder until it's ticked; then the player can switch to it. A character who already had a Prime race keeps it.
- **Sixth subclasses:** one tick for each sixth of the character's classes. Players no longer have a tick box of their own.

Sixths a player ticked under the old tick box still count, and show as ticked here. The first time you save the Unlocks, your ticks become the whole list. Unlocks are kept in `character_grants` with the rest of what you give, so a player can't change them.

## Custom spells and feats

Now and again a character gets a one-off spell or feat of their own.

- **The player asks:** Edit → **Custom spells and feats** → **+ Ask for a custom spell or feat**. A spell has a name, a tier (1 to 9), dice if it has any and what it does; a feat has a name, an optional tier and what it does. It shows on their sheet as waiting for you.
- **You answer:** waiting requests show on the session screen under the party (**Answer it** opens the character), and the DM panel on that character opens by itself with them in it. Change anything you like, set an **SP cost** (0 by default), then **Approve**, **Send it back** with a note (the player changes it and asks again) or **Turn it down**.
- **Once approved** it's on the character for good: custom feats in Feats, custom spells in their own **Custom spells** group, both in Play mode's list and the exports. A spell with dice can be added as an attack in one tap, and it uses its tier's daily uses like any spell of that tier. Its SP cost comes off their SP.
- **Writing one yourself:** DM panel → **+ A custom spell or feat** puts one straight onto the card. Remove one from the list of things given.
- **Who sees them:** only the player and you.

Requests are kept in `custom_requests`. Approving goes through `custom_approve()` in `setup.sql`, which puts your version into `character_grants` (customs), so a player can't approve their own or change one once it's approved. Run the latest `setup.sql` for this.

## The party

**Party → The party** shows everyone in a campaign: portrait or pin, race, level, classes with their leading subclass, and who plays them. Under that are two grids:

- **Languages:** the languages each character's race gives. Languages a race lets them choose aren't listed. In a party of three or more, a language only one character speaks is marked.
- **Soft skills:** each character's rank in each skill, grouped by family, with the party's best in each skill picked out.

Players can't open each other's characters, so this is built from a short summary each sheet saves (`data.card`: race, level, classes, languages and soft skill ranks), which `campaign_characters()` hands to the party with the pin and portrait. A character's summary appears once its owner next saves it. Your own view works everything out fresh from the characters, so it's always up to date.

Files: `table.js` (search for `partyView`), `cardOf` in `creator.js`, the `.pv-` rules in `style.css`.

## Race lore

Each race's page has two tabs, **Rules** and **Lore**. The Lore tab shows that race's write-up, with a contents list at the top built from its `##` headings. A Prime variant shows the lore of its base race, with a link back to it. A race with no lore file says "Lore to come". The search only covers the rules, never the lore.

The lore lives in `content/lore/`, one file per race, named after the race's page in the handbook (the race's name in lower case with dashes, so Dryad & Treekin is `dryad-treekin.md` and Gnome (Dark Variant) is `gnome-dark-variant.md`). `content/lore/index.json` lists which races have lore, with the name of each lore doc. A file is only downloaded when someone opens its Lore tab, and the offline copy keeps it after that.

**Format:** the same markdown as the rest of the handbook, with `##` for each section (these make the contents list), `###` and `####` inside them, lists, tables and bold and italic. Leave out the doc's title and the date line. A table whose heading row is empty is shown with no heading. A picture is a line on its own like `<!-- figure: karak -->`, which shows `content/lore/karak.svg`; it uses the classes `t-ink`, `t-quiet`, `s-edge`, `f-edge`, `b` and `b-main` (see the `.lore-fig` rules in `style.css`) so it follows light and dark mode.

**Updating from the lore docs:** the lore was copied word for word from the 49 race lore docs. To bring a changed doc across, export it as a PDF and convert it to this markdown (keep the headings, lists and tables as they are), then replace the race's file and add a line to the patch notes. For a new race, add its file and a line to `index.json`, using the race page's name as the key. Bump `CACHE` in `sw.js` after any change, so phones pick up the new copy.

Files: `content/lore/`, the lore section of `app.js` (search for `LORE`), the `.lore` rules at the end of `style.css`.

## Final classes (DM only, and players you let in)

**Character → Final classes** has every final class: each class's finals (abilities, or base abilities and spells for casters), what every final of that class also gets. The tab only shows for the DM and for players the DM has let in; everyone else doesn't see it at all.

**Letting a player see them:** Final classes → **Who can see them**. Open a player and tick the classes whose finals they may read, or **Every final class**. Untick to take it away. A player sees the change the next time they open the page.

**Why the text isn't in this repo:** same as the bestiary: anything in a GitHub Pages repo can be downloaded by anyone. The finals live in Supabase, in a `finals` table; the database only hands a class's finals to the DM and to players with a matching row in `final_access` (row-level security in `setup.sql`).

**Setting it up (once):** run the latest `supabase/setup.sql`, then the SQL that loads the text, which is in the separate `finals-data` folder (not this repo): Supabase dashboard → **SQL Editor** → New query → paste all of `finals-data/finals-1.sql` → **Run**, then the same with `finals-2.sql` and `finals-3.sql`. They're safe to run again: they replace the text, and leave who can see what alone. Never commit them, or the `finals-data` folder, to this repo: `.gitignore` blocks them.

Files: `finals.js`.

## Bestiary (DM only)

The **DM** area only appears for the admin account. Its pages are in groups: **Run** (Session, Combat tracker), **Prep** (Bestiary, Dragons & elementals, Encounters, Balance lab, Monster rules, Map maker) and **Site** (Effects, and **Final class access**, which sets who sees the final classes). Grants and DM gear are given on each character, under the **Character** tab. **Bestiary** is one page with a switch at the top for Volume I, Volume II, Volume III and Named monsters; each keeps its own `#tab=` link (`beast`, `vol2`, `vol3`, `named`), and Bestiary reopens the volume you last used. Everything in it comes from *Bestiary: Volume I*, *Bestiary: Volume II* and *Bestiary: Volume III – Peoples and Powers*.

**Why the data isn't in this repo:** anything in a GitHub Pages repo can be downloaded by anyone, including tactics, tells and exploits. So the monster data lives in Supabase, in a `bestiary` table that only the admin account can read. The site loads it after you sign in as the DM. Players, and people who aren't signed in, get nothing back.

**Setting it up (once):** the SQL that loads the data is in the separate `bestiary-data` folder, not in this repo, because it holds the whole bestiary. Supabase dashboard → **SQL Editor** → New query → paste all of `bestiary-data/bestiary.sql` → **Run**. Then do the same with `bestiary-data/bestiary-2.sql` (Volume II) and `bestiary-data/bestiary-3.sql` (Volume III). Run `setup.sql` first if you haven't. All three are safe to run again: they replace the data. Never commit any of them, or the `bestiary-data` folder, to this repo: `.gitignore` blocks them in case they're copied in by mistake.

**What's in it:**

- **Bestiary:** search by name, filter by type, role and KR range, sort by KR or name. Each stat card has Alpha, Boss and Minion toggles that apply the template maths, tooltips on statuses and rule keywords (hover, or tap on a phone), **Add to encounter**, **Print** (one page, A4 or Letter) and **Copy as text** (plain text for Discord or a virtual tabletop).
- **Volume IV (your own creatures):** **+ Make a monster** opens the monster maker. Fill in the creature (or **Start from a creature in the book** to copy one), its numbers, attacks with their damage dice, traits and how to play it, with the stat card filling in underneath. The **KR check** works it out as you type, the same way the Balance lab checks the book: its damage a round and the damage it takes to bring down, against the creatures of about the same KR. It shows the KR it plays like, how far off the KR you gave it is, its numbers beside what's typical at that KR, and the five creatures most like it. **Use KR …** takes the suggestion. A draft keeps in the browser until you save or throw it away. Saved creatures (table `made_monsters`, DM only) appear in search, Encounters, the combat tracker and the battle map like any other, with the Alpha, Boss and Minion templates; their stat card has **Edit**, **Make a copy** and **Delete…**. Files: `maker.js`.
- **Reskin for your party:** every creature's card has **Reskin for your party**: a new name, type and look, and the KR to
  play at (alone, one of a pair or three, a lieutenant, one of a pack of five, or your own). It scales HP and damage
  until the KR check agrees, then opens the monster maker with the result to change and save as a Volume IV creature.
- **Dragons & elementals:** pick dragon or elemental, tier, flavour and disposition to get the finished block, with the flavour's status, weakness, movement, lair effect and signature moves.
- **Encounters:** add creatures from either volume and the party's levels (level 0 counts as ½). The Pemmaroth encounter tables show both volumes: Volume II's creatures are placed by family (set in `REGION_FAMILIES` near the top of the encounter code in `bestiary.js`), and its named monsters are left out because they aren't tied to a place. **Suggested encounters** offers an easy, a fair and a deadly group for the party's total, built from one Volume III faction, rival party or section, Volume II family or Volume I type (or any), using the solo, pack, leader and followers, boss, and boss and minions shapes. Press **Another** for a different one, **Use this** to replace the encounter, or **Add to the encounter**. It applies the group multiplier (minions don't count towards group size) and rates the fight: **easy** when the party total is at least 1.5× the KR, **fair** from 0.75× to 1.5×, **deadly** below 0.75×. The encounter is saved in the browser on that device.
- **Volume II:** the intro (with Weak Point, Countdown and Shift), a page per family with its creatures in KR order, the 50 named monsters, and an index of all 300 (or both volumes) you can sort and filter by family, KR range and named only. Every stat block has its own link, e.g. `#tab=vol2&page=beasts-of-the-wilds&mon=gloamfox`, and a **Copy link** button.
- **Volume III:** the intro (with Command, Break, Terms and Loadout), the seven new templates, the GM toolkit (encounter steps, a sortable taming and mounts table linked to Volume II, and trap cards with Find, Disarm and Break), a page for each of the 12 factions, the rival parties, each Powers section, the 30 named leaders and the Pemmaroth appendix. A faction page opens with its Wants, How they fight, Break and Terms, its three recipes (each with **Use this** and **Add** for the encounter builder), any faction-wide trait (the Hungering Choir's has a Song counter from 0 to 6), then a rank ladder and the nine ranks. Leaders' **Command** lines stand out at the top of their blocks, and **Loadout** shows as a row of options. Tags link a Throne to its god in the Book of Gods, a flavour to its subclass (Soul, Mind (domination), Creation and Destruction have no subclass of that name, so they aren't linked), a named leader to its faction, and Divine to its explanation. The Void page has its own darker look. A rival party's page can load the whole party as the encounter. The index covers Volume III or all three volumes, with section, KR range, named only and divine only filters. Links look like `#tab=vol3&page=roadwolves&mon=pack-sergeant`. The Pemmaroth appendix has campaign spoilers; like the rest of the bestiary, only the DM account can see it. In the combat tracker, a fight with Choir members shows the Song, and ranks with their own Defiant (like the Roadwolf Chieftain) get Defiant pips.
- **Weak points, countdowns and shifts:** each stat block that uses one has a tracker: type damage into a weak point, tick a countdown die down, tap the mode a shifting creature is in. They reset when you reload.
- **Search:** signed in as the DM, the main search box also finds bestiary entries by name, family, Tell and Exploit.
- **Monster rules:** Running monsters, status effects, the KR budget, harvest values, the templates, flavours, disposition, creature types, the index by KR, and the Pemmaroth encounter tables (on the Encounters page).

**Combat tracker (DM):** press **Run this fight** on the Encounters page (or open the Combat tracker tab). Type everyone's initiative (Enter moves to the next box) and press **Start the fight**. **Next turn** moves down the order and counts rounds; creatures at 0 HP and adventurers marked down are skipped. Each creature has its own HP (minions die to any damaging hit, and **Undo** takes back the last HP change), status stacks (capped at each status's max), weak points, countdowns, shifts, recharge timers (they count down at the start of the creature's own turns), Defiant uses, and a phase alert at 66% and 33% for bosses and named monsters. At the start of each turn a box lists what applies: bleed, burn and toxic damage (with an **Apply** button for creatures), stun, sleep, paralysis, madness, freeze, exhaustion, and recharges that are ready again. Lair actions get their own row on initiative 20 when a boss or named monster is in the fight. **End the fight** lists the spoils from everything that fell. Nothing is rolled for you, and the fight is saved in the browser so a reload doesn't lose it. **+ Add saved characters** brings players' saved characters in, linked to their live sheets (see *Live character sheets*); **Undo** covers creatures, not those characters.

**Balance lab (DM):** two tools, from **Test it in the balance lab** on the Encounters page or the Balance lab tab.

- **Fight simulator:** pick saved characters (or use the party levels from Encounters) and it runs the current encounter 200, 1,000 or 5,000 times: how often the party wins, how often someone drops or everyone does, how long fights last, how often each adventurer drops and how much damage they deal, and one fight blow by blow. HP, Dodge, Defence, Min hit and their best attack (its stat and damage dice) come from each character's sheet; anything not rolled yet uses the standard adventurer's number (marked *). Type each adventurer's damage a hit as dice; left blank, it uses what the KR system expects at their level.
- **Your rulings:** each flagged creature gets **Your call**: fine as is, change its KR to a number, or look later. The book's open questions (from putting the volumes in) are listed below with the same choices. Rulings are saved for you only (`dm_store`) and drop off the list; **Copy my rulings** gives the list to apply to the data files, after which the SQL is run again. They're recorded, not applied straight away.
- **KR check:** measures every creature in all three volumes against the creatures of about the same KR (damage it deals a round, and damage it takes to bring down, against a standard party whose levels add up to its KR), and runs it 100 times against that party. It lists the ones that play noticeably stronger or weaker than their KR, with the KR they play like. A flag is a prompt to look, not a verdict: creatures whose danger is control, summoning or tactics read as weaker than they are.
- **The rules it uses** are on the page, and the choices that matter can be changed there: who monsters attack, Dodge rolls a round, natural 20s, how many adventurers an area attack catches, and whether Min hit applies to adventurers' hits. It doesn't model status effects, saves, spells and feats beyond plain damage, healing, movement, morale, phases or lair actions.
- Dodging follows the core rule: a dodge is a reaction after a hit, a pass takes no damage and a fail takes double, and area attacks can't be dodged. Since a failed dodge costs so much, the lab has everyone dodge only when their Dodge passes at least half the time (Dodge 11 or better): `willDodge` and `dodgeMult` near the top of `lab.js`, used by both the simulator and the KR check.
- The standard adventurer (HP, Melee and Dodge by level, and the damage a hit the KR system expects) is in a table on the KR check page, and its numbers are at the top of the engine in `lab.js` (`STD`).


**Data files:** the clean JSON (creatures, templates, KR budget, harvest, flavours, disposition, encounter tables and rules) is kept outside this repo, in `bestiary-data`. The balance lab reads the same data from the `bestiary` table. If you change the JSON, run `python3 make-sql.py` in that folder to rebuild `bestiary.sql`, `bestiary-2.sql` and `bestiary-3.sql`, then run them in Supabase again.

**Status effects** aren't secret, so they live in this repo, in `content/statuses.json`. That one list feeds the players' Core rules page (Advancement → Core rules → Status effects), the Monster rules page, the tooltips and the combat tracker. Edit it there and every page updates.

Files: `bestiary.js` (the DM pages), `lab.js` (the balance lab), `content/statuses.json` (status effects). The table, its access rules and the data are in `bestiary-data/bestiary.sql`, `bestiary-2.sql` and `bestiary-3.sql`, outside the repo.
