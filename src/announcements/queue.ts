import type { QueuedAnnouncement } from './announcementQueue.js';

/**
 * Announcements written in code. On every start the bot posts each entry that is `ready: true`, has never
 * been posted and is at most 14 days old, oldest first, to ANNOUNCEMENT_CHANNEL_ID. See "Queued
 * announcements" in the README for how to add one.
 *
 * Never change an entry's `id` once it has been posted: the id is how the bot knows it already posted it.
 */
export const ANNOUNCEMENT_QUEUE: QueuedAnnouncement[] = [
  {
    // Hands-Free Run, Crouch Spam, the Workshop's Fine Tune (Premium, 2026-12-16). {license} links the license panel's channel.
    id: '2026-12-hands-free-run',
    date: '2026-12-16',
    ready: true,
    title: '🏃 PREMIUM UPDATE: HANDS-FREE RUN, CROUCH SPAM AND FINE TUNE',
    description:
      'Long run ahead? Put the controller down. 🔥\n\n' +
      '🏃 **NEW: HANDS-FREE RUN.** Double-click **L3** and your character keeps sprinting by itself. You still steer and look around. Stop it with another double-click, by pulling the stick back, or by aiming.\n\n' +
      '🦵 **NEW: CROUCH SPAM, YOUR SPEED.** Hold **L2 + R2** and the script taps crouch on the beat you set with **Crouch ms** (150 to 1000). Let go and it stands you back up.\n\n' +
      '🎯 **NEW: FINE TUNE.** A new item in the **Weapon Workshop**: fire five magazines at a wall and your recorded pull gets sharper after each one. Pulls are now kept and fired in tenths, so 26.4 is 26.4.\n\n' +
      '🎯 **WHAT STAYED THE SAME:** the **Gen 8** recoil engine, **ACG**, **F.A.S.T. 2.0**, **Rapid Fire**, **Drop Roll**, **Instant Drop**, your settings and every recording you made.',
    fields: [
      { name: '🛠️ Switch them on', value: '**Hands-Free Run:** the **ASSISTS** group, item 4/4, **X** for ON.\n**Crouch Spam:** the **FIRE MODS** group (it was RAPID FIRE), items 4/5 and 5/5.\n**Fine Tune:** the **WORKSHOP**, item 5/8, on a slot that already has a recording.\nAll three are OFF until you use them.', inline: false },
      { name: '💡 Good to know', value: 'Crouch Spam waits while **Drop on Fire** is ON (that drop owns your stance) and while you record in the Workshop. A single L3 click still works as normal.', inline: false },
      { name: '🆓 Free version', value: 'Unchanged.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel in {license}. Questions? Ask in <#1560492140923191356>.', inline: false },
    ],
    gif: 'tcp-hands-free-run.gif',
    ping: '@everyone',
  },
  {
    // The reset-code channel (2026-12-01): the paid reset as one big red button. {reset} links the channel, which
    // only Elite Supporters see, so only they are pinged (the owner's choice).
    id: '2026-12-reset-code',
    date: '2026-12-01',
    ready: true,
    title: '🔴 NEW: THE BIG RED RESET BUTTON',
    description:
      'Hit your daily code limit? Stop scrolling. **Smash the button.** 💥\n\n' +
      '🔄 **ONE CHANNEL, ONE BUTTON.** {reset} has one job: press **RESET MY CODE** and your daily limit is gone.\n\n' +
      '💳 **$2.99, ONCE.** A Stripe checkout made for your Discord account. Nothing recurring.\n\n' +
      '⚡ **RESET AUTOMATICALLY.** Once the payment goes through, your limit resets by itself and the bot DMs you. **Generate** sits right under the button.\n\n' +
      "🛡️ **YOU CAN'T PAY FOR NOTHING.** Still have a free code today? The bot tells you and charges you nothing.\n\n" +
      '🆓 Not in a hurry? The limit still resets by itself a day after your last code, free.',
    fields: [{ name: '🚀 Where', value: 'Elite Supporters: it is in your channel list now, next to the license panel: {reset}.', inline: false }],
    gif: 'tcp-reset-channel.gif',
    ping: 'elite',
  },
  {
    // Instant Drop, Drop Roll's locked timings, Moonwalk (Premium, 2026-11-29). {license} links the license panel's channel.
    id: '2026-11-instant-drop',
    date: '2026-11-29',
    ready: true,
    title: '⚡ PREMIUM UPDATE: INSTANT DROP IS HERE',
    description:
      'Double-tap. Gone. 🔥\n\n' +
      '⚡ **NEW: INSTANT DROP.** Double-press **L1** and you hit the deck at once, then get back on your feet, all by itself. It is one switch: no timings, no tuning, tested in game.\n\n' +
      '🌀 **DROP ROLL, LOCKED IN.** The timings are dialed in on the hardware and built in. The sliders are gone. Turn it **ON**, double-press L1 to roll left or R1 to roll right. **Stand Up** is still your choice.\n\n' +
      '🌙 **AUTO MOVEMENT IS NOW MOONWALK.** New rhythm: **200 / 200 / 100**. And **Do 180** is fixed: you stand still, only the right stick looks left, and the moonwalk starts when the turn is done.\n\n' +
      '🎯 **WHAT STAYED THE SAME:** the **Gen 8** recoil engine, **ACG**, **F.A.S.T. 2.0**, the **Weapon Workshop**, **Rapid Fire** and every recording you made.',
    fields: [
      { name: '🛠️ Switch it on', value: 'Open the menu and press LEFT from MASTER: **WORKSHOP**, **MOONWALK**, **INSTANT DROP**, **DROP ROLL**. **X** for ON. Instant Drop is OFF until you switch it on. Both moves use the double L1, so turning one ON turns the other OFF.', inline: false },
      { name: '🌙 Moonwalk', value: 'Hold **D-pad Down**. Already saved your own times? They are kept: set Left and Right Time to **200** for the new rhythm. Do 180 is a time, so set it for your sensitivity: start at 500, raise it if you stop short, lower it if you spin too far.', inline: false },
      { name: '🆓 Free version', value: 'Unchanged.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel in {license}. Questions? Ask in <#1560492140923191356>.', inline: false },
    ],
    gif: 'tcp-instant-drop.gif',
    ping: '@everyone',
  },
  {
    // The feature cuts (Premium, 2026-11-28): Hip Fire Recoil, Hip Fire Speed, Calibrate Recoil, Anti Deadzone and ADS
    // Vertical left Premium; 12 groups. {license} links the license panel's channel.
    id: '2026-11-cleaner-premium',
    date: '2026-11-28',
    ready: true,
    title: '🧹 PREMIUM UPDATE: CLEANER, SIMPLER, AND R2 IS YOURS AGAIN',
    description:
      'You told us what got in the way. We took it out. 🔥\n\n' +
      '🍖 **EAT. DRIVE. SWING.** R2 on its own never pulls your aim any more. The recoil pull works while you **aim and fire** (L2 + R2), and only then.\n\n' +
      '🧭 **MENU 2.0: 12 GROUPS, 5 FEWER SETTINGS.** MASTER, RECOIL, AIM, F.A.S.T., STICK, ASSISTS, RAPID FIRE, LEAN SPAM, DROP SHOT, DROP ROLL, MOVEMENT, WORKSHOP. RECOIL and AIM are four items each, STICK is two.\n\n' +
      '✂️ **WHAT LEFT PREMIUM:** Hip Fire Recoil, Hip Fire Speed, Calibrate Recoil, Anti Deadzone and ADS Vertical. Anything you had saved for them is ignored, so nothing hidden keeps running.\n\n' +
      '🎯 **WHAT STAYED THE SAME:** the **Gen 8** recoil engine, **ACG**, **F.A.S.T. 2.0**, the **Weapon Workshop**, **Rapid Fire**, **Drop Roll**, your ADS profiles and every recording you made.',
    fields: [
      { name: '🛠️ Did you use one of them?', value: '**Anti Deadzone:** your recorded pulls feel a little weaker now. REDO the slot or raise its Scale Y.\n**ADS Vertical:** set the balance with DayZ\'s own vertical sensitivity, then retune Vertical or REDO your slots.\n**Calibrate Recoil:** record the gun in the WORKSHOP (LEFT once from MASTER), or set Vertical and Horizontal by hand.\nAll three at their defaults? Nothing to do.', inline: false },
      { name: '🆓 Free version', value: 'Unchanged. Aim pulled down while you eat or drive? Set **Hip Fire Recoil** to 0 (page 13).', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel in {license}. Questions? Ask in <#1560492140923191356>.', inline: false },
    ],
    gif: 'tcp-cleaner-premium.gif',
    ping: '@everyone',
  },
  {
    // Price drop (owner, 2026-11-26): $8 a month / $80 a year. Every current subscriber was moved to the new
    // price in Stripe, from their next renewal, no proration. {license} links the license panel's channel.
    id: '2026-11-price-drop',
    date: '2026-11-26',
    ready: true,
    title: '💥 PRICE DROP: T.C.P PREMIUM IS NOW $8 A MONTH',
    description:
      'Same Premium. Almost half the price. 🔥\n\n' +
      '💎 **$8 a month** (was $15), or **$80 a year** (was $150): a year is still **2 months free**.\n\n' +
      '✅ **Already subscribed?** You do nothing. Your next renewal is charged at the new price automatically, and your days stay exactly as they are.\n\n' +
      '🎯 Everything is in it: the **Weapon Workshop**, the **Gen 8** recoil engine with **ACG**, **F.A.S.T. 2.0** aim shaping, **Drop Roll**, **Rapid Fire**, the **Elite Supporter** role and every update after them.',
    fields: [
      { name: '🚀 Get it', value: 'Press **Subscribe** ($8/month) or **Yearly** ($80/year) on the license panel in {license}.', inline: false },
      { name: '💳 Your plan', value: 'See your next payment with **My plan** in the Elite Hub, or switch to yearly with **Manage subscription**.', inline: false },
    ],
    gif: 'tcp-price-drop.gif',
    ping: '@everyone',
  },
  {
    // The paid key reset (2026-11-16): $2.99, resets the daily code limit automatically. {license} becomes a
    // link to the license panel's channel when posted (withChannelLinks).
    id: '2026-11-key-reset',
    date: '2026-11-16',
    ready: true,
    title: '🔄 NEW: INSTANT KEY RESET. NEW ZEN? NEW CODE, NOW.',
    description:
      "Got a new Zen, re-flashed the script, or your Zen wants a new number after you already made today's code? No more waiting a day or opening a ticket. ⚡\n\n" +
      '🔄 **RESET NOW.** When you hit the daily code limit, the message now has a **Reset now · $2.99** button.\n\n' +
      '💳 **PAY ONCE.** A Stripe checkout made for your Discord account: **$2.99**, one payment, nothing recurring.\n\n' +
      '⚡ **RESET AUTOMATICALLY.** Seconds after the payment goes through, your daily code limit resets by itself and the bot DMs you. Press **Generate** for your new code.\n\n' +
      '✅ Codes you already have keep working. Happy to wait? The limit still resets by itself after a day, for free.',
    fields: [{ name: '🚀 Where', value: 'Press **Generate** on the license panel in {license}. Hit the limit? **Reset now** is right there.', inline: false }],
    gif: 'tcp-key-reset.gif',
    // Only Elite Supporters can generate codes (the owner's choice of ping).
    ping: 'elite',
  },
  {
    // The opt-in game communities (2026-11-11): send everyone to the picker. {communities} becomes a link to the
    // picker channel when posted (withChannelLinks).
    id: '2026-11-communities',
    date: '2026-11-11',
    ready: true,
    title: '🎮 PICK YOUR COMMUNITIES: DAYZ, BATTLEFIELD 6 AND MORE',
    description:
      'T.C.P is growing: every script now has its **own community** in the server. 🔥\n\n' +
      "👀 **CAN'T SEE THE DAYZ CHANNELS ANY MORE?** That is on purpose. Communities are now **opt-in**: go to {communities} and press the games you play. Their channels pop straight back into your list.\n\n" +
      '🎮 **EVERY COMMUNITY HAS** its own **LFG** with Squad Finder (press Deploy, get matched, get a private squad channel), its own **Chat**, the **Script** channel and **Clips** to show off your plays.\n\n' +
      '🪖 **DAYZ:** Survivor ID, PlayStation and Xbox, squads up to 5.\n' +
      '⚔️ **BATTLEFIELD 6:** Soldier ID, **crossplay** (PlayStation, Xbox and PC together), squads up to 4.\n\n' +
      '🔁 Join as many as you like. Press a game again to leave, and **📋 My communities** shows where you are.',
    fields: [{ name: '🚀 Do it now', value: 'Go to {communities} and press **DayZ**, **Battlefield 6**, or both.', inline: false }],
    gif: 'tcp-communities.gif',
    ping: '@everyone',
  },
  {
    // Squad Finder: LFG matchmaking in the DayZ category (2026-11-10). Posted on the owner's word, pinging everyone.
    id: '2026-11-squad-finder',
    date: '2026-11-10',
    ready: true,
    title: '🎯 NEW: SQUAD FINDER. STOP SPAMMING LFG, GET MATCHED',
    description:
      'No more "LF2M" posts buried in chat. **Squad Finder** is live in the DayZ category. 🔥\n\n' +
      '🪪 **YOUR SURVIVOR ID.** Fill it in once: PlayStation or Xbox, region, language, how you play (PvP hunter, base building, raiding, military loot runs, fresh spawn grind and more), mic, experience and the servers you play. Your gamertag is only shown to the squads you are matched with.\n\n' +
      '🎯 **PRESS DEPLOY.** Pick what you want to play right now and how big a squad: duo, trio, 4 or 5. Nothing gets posted in chat; you wait in the queue. You are matched with survivors on your platform, in your region and language, who play like you, and the search widens the longer you wait.\n\n' +
      '✅ **READY CHECK.** Squad found? Everyone is pinged in #lfg with the match score and 2 minutes to accept. Someone bails? Everyone who accepted goes straight back to the front of the queue.\n\n' +
      "🪖 **YOUR SQUAD'S PRIVATE BASE.** Your squad gets its own private text and voice channel with everyone's card and gamertag. Need one more? Press **➕ Looking for +1** and the queue fills the slot. The channels clean themselves up when you are done.\n\n" +
      "🛡️ **A SQUAD THAT WON'T KILL YOU FOR YOUR BEANS.** After every squad, rate your squadmates: 🎙️ Great comms, 🛡️ Trustworthy, 🎯 Clutch, 😎 Chill, 🧭 Good leader. Commendations show on your Survivor ID and on the 🏆 Most trusted board. Pick **🤝 Play again** and you get pinged when they deploy. Got betrayed? Report it privately: you will never be matched with them again, and players reported by several survivors only get matched with each other.\n\n" +
      '⭐ **ELITE SUPPORTERS** get priority in the queue and a star on their card.',
    fields: [
      { name: '🚀 Get in', value: 'Go to **#lfg** in the DayZ category, press **🪪 My Survivor ID**, then **🎯 Deploy**.', inline: false },
      { name: '🎮 Platforms', value: 'PlayStation and Xbox. DayZ has no crossplay, so you are only matched on your own platform.', inline: false },
      { name: '❓ Questions?', value: 'Ask in <#1560492140923191356>.', inline: false },
    ],
    gif: 'tcp-squad-finder.gif',
    ping: '@everyone',
  },
  {
    // The bot's November upgrade: Fix my aim, replies in the member's language, the team teaching the assistant,
    // admins answering tickets, ratings and reminders, Premium builds by DM, Veteran roles, leak protection
    // (2026-11-10). Previewed to the owner first, then posted on the owner's word.
    id: '2026-11-assistant-upgrade',
    date: '2026-11-10',
    ready: true,
    title: '🤖 T.C.P ASSISTANT UPGRADE: FIX MY AIM, YOUR LANGUAGE, FASTER SUPPORT',
    description:
      'The T.C.P Assistant just got its biggest upgrade yet. 🔥\n\n' +
      '🎯 **FIX MY AIM.** Press **🎯 Fix my aim** in <#1560492140923191356> or type `/tcp tune`. Tell it what feels wrong (the gun climbs, sinks or drifts, the aim feels floaty or too fast...) and it walks you through the fix **one change at a time**, straight from our Tuning Guide. It knows Premium from Free, and tunes a recorded Workshop gun with Scale Y and Scale X. Still not right? It opens a ticket with everything you already tried filled in.\n\n' +
      '🌍 **ASK IN YOUR LANGUAGE.** Español, Português, Deutsch, Français and more: the assistant answers in the language you write in, with the menu names exactly as they appear on your Zen.\n\n' +
      "🧠 **SMARTER EVERY DAY.** When the assistant doesn't know something, the T.C.P team now teaches it the answer, and from then on everyone gets it instantly.\n\n" +
      '🎫 **FASTER SUPPORT.** Our admins and moderators now answer tickets with the owner. When your ticket closes you get the transcript and can rate your support from 1 to 5 ⭐, and a ticket waiting on you gets a friendly reminder before it closes.\n\n' +
      '💎 **ELITE PERKS.** Every new Premium build now lands **straight in your DMs**: your own copy, with the patch notes, the moment it is released. And loyalty pays: **Veteran** roles at 3 months, 6 months and 1 year of Elite, with a shout-out in #elite-welcome.\n\n' +
      '🔒 **PREMIUM STAYS PREMIUM.** Every copy is personal to its owner, and shared copies are spotted and removed automatically.',
    fields: [
      { name: '🎯 Try it now', value: 'Press **🎯 Fix my aim** in <#1560492140923191356>, or type `/tcp tune` anywhere.', inline: false },
      { name: '💎 Not Elite yet?', value: 'Press **Subscribe** on the license panel: monthly or yearly, Premium script in your DMs and every new build after it.', inline: false },
      { name: '❓ Questions?', value: 'Ask in <#1560492140923191356>, in any language.', inline: false },
    ],
    gif: 'tcp-assistant-upgrade.gif',
    ping: '@everyone',
  },
  {
    // Rapid Fire and Hip Fire Speed (two new groups), the smoother F.A.S.T. micro blend, the sharper Workshop estimator (Premium, 2026-10-29).
    id: '2026-10-rapid-hip',
    date: '2026-10-29',
    ready: true,
    title: '🔥 PREMIUM UPDATE: RAPID FIRE, HIP FIRE SPEED, SMOOTHER F.A.S.T., SHARPER WORKSHOP',
    description:
      'Two new features and two upgrades under the hood. 🔥\n\n' +
      '🔫 **RAPID FIRE.** Hold R2 while aiming and a semi-automatic gun fires as fast as you set: **Press ms** and **Release ms**, 20 to 200 each (40 / 40 is about 12 presses a second). Only while you aim, so hip fire, melee and driving are exactly as before. Your recoil pull, the Weapon Workshop, Calibrate, Drop on Fire and Lean Spam all read your real trigger: they never see the pulses. Off by default, in the new **RAPID FIRE** group.\n\n' +
      '🎯 **HIP FIRE SPEED.** One setting, 25 to 200% (default 100 = as before), for your right stick whenever you are **not** aiming. Pull L2 and your ADS aim is untouched: ADS Sens, ADS Vertical, ADS Horizontal and F.A.S.T. 2.0 stay exactly what they are, and so does Hip Fire Recoil. In the new **HIP FIRE** group, right beside AIM.\n\n' +
      '🧭 **MENU 2.0: 13 GROUPS.** MASTER, RECOIL, AIM, HIP FIRE, F.A.S.T., STICK, ASSISTS, RAPID FIRE, LEAN SPAM, DROP SHOT, DROP ROLL, MOVEMENT, WORKSHOP. Everything else where it was.\n\n' +
      '🌊 **F.A.S.T. 2.0, SMOOTHER TRACKING.** The fine-aim blend used to follow ACG\'s confidence tick by tick, so your tracking speed could change under your thumb mid-track. Now it eases in over about 0.3 s and lets go in under 0.1 s. In our model a sideways track went from 109 direction flips to 29; snaps and turns are unchanged. Nothing to set.\n\n' +
      '🎯 **WORKSHOP, SHARPER RECORDINGS.** A completed recording now stores the average Vertical of sprays 2 and 3, the sprays that fire the session pull and measure near what the gun needs, instead of the middle of all three (spray 1 is still catching up). In our model, over 511 sessions: average error 0.87 to 0.77 units, worst case 5.8 to 4.3. Record exactly as before.\n\n' +
      '🔬 **AUDITED.** A full long-range stability audit of the recoil engine found the delivered correction constant to the unit over a whole magazine at every loop time. No defect, nothing retuned: Gen 8 stays exactly as hardware-tested.',
    fields: [
      { name: '🛠️ Nothing to set up', value: 'Download, flash, play. Your settings, ADS profiles, Workshop recordings and Drop Roll timings carry over. Rapid Fire starts OFF at 40 / 40 and Hip Fire Speed at 100.', inline: false },
      { name: '🔫 Set up Rapid Fire', value: 'RIGHT seven times from MASTER to RAPID FIRE, X for ON; L1 / R1 to Press ms and Release ms (UP / DOWN step 5, 50 with X held). Try it on a semi-auto first. If the game drops shots, raise Press ms to 60; for a faster rate, lower both.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Not Premium yet? **Subscribe** there. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-rapid-hip.gif',
    ping: '@everyone',
  },
  {
    // Menu 2.0 (11 groups), the Drop Roll page with the one-window move and its four timings, ADS Horizontal Speed, the
    // input fixes (Premium, 2026-10-28).
    id: '2026-10-menu2-drop-roll',
    date: '2026-10-28',
    ready: true,
    title: '🧭 PREMIUM UPDATE: MENU 2.0, DROP ROLL REBUILT, ADS HORIZONTAL SPEED',
    description:
      'Three upgrades in one drop. 🔥\n\n' +
      '🧭 **MENU 2.0.** 27 pages are now **11 groups**: MASTER, RECOIL, AIM, F.A.S.T., STICK, ASSISTS, LEAN SPAM, DROP SHOT, DROP ROLL, MOVEMENT, WORKSHOP. **LEFT / RIGHT** picks the group, **L1 / R1** the item, and the header tells you where you are (RECOIL 02/11, Vertical Recoil 2/6). Every setting works exactly as before, with the same ranges, defaults and saved values: it is just two presses away now.\n\n' +
      '🌀 **DROP ROLL, REBUILT.** The move now runs the way the instant drop roll really works: **one quarter-second window** where Circle and L2 are held, the roll button is tapped fast and the left stick is thrown to the roll side and back, all at once. Double-tap L1 to roll left, R1 to roll right, exactly as before. New on the page: **Active Window**, **Shoulder On**, **Shoulder Off** and **LX Reversal**, the four timings of the window, so you can dial it in to your own setup.\n\n' +
      '↔️ **ADS HORIZONTAL SPEED.** One setting (25 to 100, default 100 = as before) for your **left-right ADS aim only**. Up-down, hip fire and your recoil pull are untouched, and it is saved per ADS profile. Find it in AIM, right beside ADS Vertical.\n\n' +
      '🔧 **UNDER THE HOOD.** Your own L3 sprint reaches the game with Master off. The press that closes the menu stays in the menu. A button held while you switch Master on never starts a roll. Settings are written to the Zen only when they change.',
    fields: [
      { name: '🛠️ Nothing to set up', value: 'Download, flash, play. Your settings, ADS profiles and Workshop recordings carry over. The Drop Roll switch and Stand Up are kept; its four timings start at 250 / 30 / 30 / 195.', inline: false },
      { name: '🎯 Dial in Drop Roll', value: 'DROP ROLL group (LEFT twice from MASTER), X for ON. If the roll does not come every time, change one timing at a time: Active Window 230 to 270 first, then LX Reversal 170 to 220, then the shoulder taps 25 to 40. Test 10 rolls between changes.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Not Premium yet? **Subscribe** there. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-menu2.gif',
    ping: '@everyone',
  },
  {
    // Price notice for current subscribers: $15 a month / $150 a year from 2026-11-01 (owner, 2026-10-25).
    id: '2026-10-price-update',
    date: '2026-10-25',
    ready: true,
    title: '📢 T.C.P PREMIUM PRICE UPDATE',
    description:
      'A heads-up for our Elite Supporters, a week ahead. 💎\n\n' +
      'From **November 1**, T.C.P Premium is **$15 a month** or **$150 a year** (2 months free on yearly).\n\n' +
      '🗓️ **Your subscription moves to the new price at your first renewal on or after November 1.** Nothing changes before then.\n' +
      '🔧 Thanks to you, Premium keeps getting the Weapon Workshop, Gen 8, F.A.S.T. 2.0, Drop Roll and every update after them.',
    fields: [
      { name: '💳 Your plan', value: 'See your renewal date in the **Elite Hub** with **My plan**, and change or cancel any time with **Manage subscription**.', inline: false },
      { name: '❓ Questions', value: 'Ask in **#ask-tcp** or open a support ticket.', inline: false },
    ],
    ping: 'elite',
  },
  {
    // Server boost reward: a month of Premium per boost, another every 30 days of boosting (bot, 2026-10-25).
    id: '2026-10-boost-premium',
    date: '2026-10-25',
    ready: true,
    title: '🚀 BOOST THE SERVER, GET PREMIUM FREE',
    description:
      'Boost the T.C.P server and get **1 month of T.C.P Premium, free**. 🔥\n\n' +
      '💎 **Not on Premium yet?** Boost and you get a full month of Premium: the Weapon Workshop, Gen 8, F.A.S.T. 2.0, Drop Roll and every update.\n' +
      '➕ **Already Premium?** Boost and a month is **added to your subscription**, on top of the days you already have.\n' +
      '🔁 **Keep boosting, keep earning.** Every 30 days you stay boosted, another month is added automatically.\n\n' +
      '⚡ **Instant.** The moment you boost, the bot adds your month and DMs you. No ticket, no waiting.',
    fields: [
      { name: '🚀 How to boost', value: 'Click the server name at the top left, choose **Server Boost**, and boost T.C.P.', inline: false },
      { name: '⬇️ Then', value: 'Press **Download Premium** on the license panel and **Generate** your code. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-boost-premium.gif',
    ping: '@everyone',
  },
  {
    // The Gen 8 thumb-control fix: the shared pull per axis and on what F.A.S.T. delivers (Premium, 2026-10-24).
    id: '2026-10-thumb-fix',
    date: '2026-10-24',
    ready: true,
    title: '🎯 PREMIUM UPDATE: THUMB CONTROL FIX',
    description:
      'Your thumb is back in charge of the pull-down. 🔥\n\n' +
      'We traced a report that the M4 could feel like it spreads instead of staying on your point of aim, and found two real problems in how your own stick and the recoil pull worked together. Both are fixed:\n\n' +
      '⬇️ **PULL DOWN, IT COUNTS.** Pull down with the gun and it always adds. Before, F.A.S.T. made a light pull finer while the recoil engine still took half of the full stick away, so from a light pull to a firm one your thumb added almost nothing. Now the engine only shares what you actually deliver, the same way the hardware-proven Gen 8 build did.\n' +
      '↔️ **SIDEWAYS STAYS SIDEWAYS.** Small left-right corrections used to weaken the vertical hold by 3 the moment they passed a light touch. Now each axis is judged on its own: tiny sideways fixes keep the gun down.\n\n' +
      '🔫 **Nothing else changed.** Same Workshop pull, same Gen 8, same F.A.S.T. 2.0, same settings.',
    fields: [
      { name: '🛠️ Nothing to set up', value: 'Download, flash, play. Your settings and Workshop recordings carry over.', inline: false },
      { name: '🎯 Tip', value: 'If a gun still climbs in a long spray, raise its **Scale Y** 3 to 5. A pull a touch strong is easy to hold; a touch weak climbs. Record an M4 with a 60-round mag at **Mag 60** so the Workshop measures the whole spray.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Not Premium yet? **Subscribe** there. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-thumb-fix.gif',
    ping: '@everyone',
  },
  {
    // Drop Roll: double L1 / R1 drops prone and rolls left / right (Premium, 2026-10-24).
    id: '2026-10-drop-roll',
    date: '2026-10-24',
    ready: true,
    title: '🌀 PREMIUM UPDATE: DROP ROLL IS HERE',
    description:
      'Get off the line of fire in one move. 🔥\n\n' +
      '**Double-tap L1** and you drop prone and roll **left**. **Double-tap R1** and you drop prone and roll **right**. One fast, chained move: drop, a half-second to hit the ground, roll, and your controls are back the instant it ends.\n\n' +
      '👆 **Single taps stay yours.** One press of L1 or R1 is a normal lean, with no delay. Only a quick second press of the same button starts Drop Roll, and that second press never reaches the game.\n' +
      '🔁 **Clean every time.** Extra taps never restart it, a triple tap never doubles it, and nothing is ever left held down.\n' +
      '🔫 **Your aim and recoil are untouched.** Drop Roll never moves a stick and never touches your trigger.',
    fields: [
      { name: '🛠️ Switch it on', value: 'Off by default. It has its own menu page, **Drop Roll** (LEFT twice from Master): press **X** for ON. **Roll Delay**, **Roll Time** and **Tap Speed** are on the same page: if you roll before you are prone, raise Roll Delay.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Not Premium yet? **Subscribe** there. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-drop-roll.gif',
    ping: '@everyone',
  },
  {
    // ACG, the Adaptive Control Guardian: the intelligence and guardian layer under Gen 8 (Premium, 2026-10-22).
    id: '2026-10-acg-guardian',
    date: '2026-10-22',
    ready: true,
    title: '🧠 PREMIUM UPDATE: MEET ACG, THE ADAPTIVE CONTROL GUARDIAN',
    description:
      'Gen 8 just got a brand new brain. 🔥\n\n' +
      '**ACG** is the new layer that reads your thumb for the Gen 8 Stable Core. Every 4 ms, at high resolution, it works out exactly what you are doing and how sure it can be:\n\n' +
      '👁️ **OBSERVE**: your stick, read finer than ever.\n' +
      '🧩 **INTERPRET**: steady hold, tracking, correcting, snapping, reversing.\n' +
      '🛡️ **GUARD**: it checks every single tick. Menu open, recorder armed, a timing hiccup? It falls back safely for that moment instead of guessing.\n\n' +
      'It replaces the old Motion Intel and Core layers with one cleaner, lighter engine.\n\n' +
      '🎮 **Tested on the Zen, in DayZ, on a PS5**, A/B against the hardware-proven Gen 8 build. The verdict: **"feels the same as the proven Gen 8 build."** No added drag, no twitchiness, no delay. The feel you trust, on a smarter foundation.',
    fields: [
      { name: '🛠️ Nothing to set up', value: 'ACG runs by itself. Your settings and Workshop recordings carry over. The Motion Intel page is gone from Premium: ACG does its job now.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Not Premium yet? **Subscribe** there. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-acg-guardian.gif',
    ping: 'none',
  },
  {
    // F.A.S.T. 2.0, Free Aim Stability Technology: Premium's aim shaping, in place of ADS Accuracy (2026-10-22).
    id: '2026-10-fast2',
    date: '2026-10-22',
    ready: true,
    title: '🎯 PREMIUM UPDATE: F.A.S.T. 2.0 IS LIVE',
    description:
      '**Free Aim Stability Technology.** Your aim, shaped by how you actually move. 🔥\n\n' +
      'F.A.S.T. 2.0 replaces the old ADS Accuracy sliders with one system that reads your thumb through ACG every 4 ms and blends three responses, per axis:\n\n' +
      '🔬 **MICRO**: tiny corrections made finer, so they land exactly where you want. Full stick is still full stick.\n' +
      '🏃 **TRACK**: smooth, natural tracking through the middle of the stick.\n' +
      '⚡ **TURN**: snaps, big turns and hard reversals pass straight through. Never held back.\n\n' +
      'Track sideways and the axis you are not moving keeps its fine control. Not aim assist: it never moves your aim on its own, and it never touches your recoil pull.\n\n' +
      '🎮 **Tested on the Zen, in DayZ, on a PS5**, A/B against the old ADS shaping. The verdict: **"F.A.S.T. 2.0 feels good."**',
    fields: [
      { name: '🎛️ Four controls, all start at 50', value: 'The old ADS pages, renamed: **Micro Precision** (finer fine aim), **Track Response** (mid-stick tracking speed), **Turn Release** (turns pass through sooner), **Recovery Speed** (fine aim comes back faster). The update sets all four to 50 once. Your ADS Sens, ADS Vertical and Fire Sens carry over.', inline: false },
      { name: '🎯 Tip', value: 'Play a few fights at 50 before changing anything, then move one control 5 or 10 at a time. Overall speed is still **ADS Sens**.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Not Premium yet? **Subscribe** there. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-fast2.gif',
    ping: '@everyone',
  },
  {
    // Gen 8, the Workshop Adaptive Stable Core: the final anti-recoil generation, hardware tested (Premium, 2026-10-21).
    id: '2026-10-gen8-stable-core',
    date: '2026-10-21',
    ready: true,
    title: '💎 PREMIUM UPDATE: GEN 8 STABLE CORE IS HERE',
    description:
      'Tested on the Zen, in DayZ, on a PS5. The verdict from the first session: **"feels freaking amazing."** 🔥\n\n' +
      '**Gen 8** is the final form of T.C.P recoil control, built around your **Weapon Workshop** pull. It reads your thumb every 4 ms and delivers exactly as much of your recorded pull as you want right now, in three regimes:\n\n' +
      '🎯 **PRECISION**: hold steady and you get the whole pull, held calm. No chatter, no fade.\n' +
      '🏃 **COMBAT**: tracking or correcting, only the axis you move gives way. The other keeps the gun down.\n' +
      '⚡ **MANEUVER**: snap, turn, hard reversal: the pull lets go and your stick wins, then it comes back smoothly.\n\n' +
      '🔫 **Your recording, as recorded.** A TIGHT Workshop recording is held calmer than a LOOSE one, and nothing is ever added to your pull.\n' +
      '📏 **Long range.** 25-50 m already felt good. 75-200 m, where it could get unstable, now feels much better.\n' +
      '🧊 **Clean release** and small corrections that stay yours: a tiny reversal never collapses the pull.',
    fields: [
      { name: '🛠️ Nothing to set up', value: 'Download, flash, play. Your settings and Workshop recordings carry over. Motion Intel still makes no difference: leave it off.', inline: false },
      { name: '🎯 Tip', value: 'Gen 8 delivers your **whole** pull in a steady hold. If you used to add a touch of thumb yourself, try Vertical (or Scale Y) one step lower. A slot that says REDO ONCE: record it again for the calmest hold.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Not Premium yet? **Subscribe** there. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-gen8-stable-core.gif',
    ping: '@everyone',
  },
  {
    // Gen 7 recoil engine, Gen 7.1 and the intent-aware ADS Accuracy 2.0 (Premium, 2026-10-21).
    id: '2026-10-gen7-engine',
    date: '2026-10-21',
    ready: true,
    title: '🔥 PREMIUM UPDATE: THE GEN 7 RECOIL ENGINE',
    description:
      'The biggest T.C.P Premium update yet is **live**. 💎\n\n' +
      '**Gen 7** is a new way of delivering your recoil pull. Same Vertical, same Horizontal, same Workshop pulls, but now the script **reads your thumb** every 4 ms and gets out of the way the moment you move on purpose.\n\n' +
      '🎯 **Track sideways and the gun stays down.** The pull lets go per axis: a sideways track keeps the vertical hold.\n' +
      '⚡ **Your stick wins, fast.** Flicks, snaps, turns and reversals release the pull in a few hundredths of a second; it comes back smoothly as you settle.\n' +
      '🧊 **Clean release.** Stop firing and the pull is gone almost at once. No more nudge after a burst.\n' +
      '🔬 **High-resolution aim reading** (Gen 7.1): the stick is read at its full native resolution, so even a third of a unit counts.\n\n' +
      '🎮 **ADS Accuracy 2.0 is now intent-aware.** Precision, Response and Easing apply themselves where they help: steady on tiny corrections, natural while tracking, instant on snaps and turns. **Precision no longer slows your stick**: it steadies it.',
    fields: [
      { name: '🛠️ Nothing to set up', value: 'Download, flash, play. Your settings carry over. Motion Intel makes no difference now: leave it off.', inline: false },
      { name: '🎯 Tips', value: 'Tuned Precision for a slow centre before? Set it 30 to 60 for steadiness and use **ADS Sens** for speed. Everything else: same values as before.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Not Premium yet? **Subscribe** there. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-gen7-engine.gif',
    ping: '@everyone',
  },
  {
    // Premium round 8. Set ready: true once the round-8 build is uploaded with /tcp release.
    id: '2026-10-workshop-mag',
    date: '2026-10-20',
    ready: true,
    title: '🎯 WORKSHOP UPGRADE: THE MAG ITEM IS HERE',
    description:
      'The Weapon Workshop just got **sharper**. 💎\n\n' +
      'Running a **60-round M4**? A **20-round KA-M**? Tell the Workshop. The new **Mag** item sets the rounds in your magazine, and the recorder now measures **your** real spray instead of a standard mag.\n\n' +
      '📊 The progress bar now fills over **the whole spray**, so you can watch it work.\n' +
      '🔫 Every slot keeps its own gun **and** its own mag.\n' +
      '✅ Left on the standard mag? It records **exactly** like before.',
    fields: [
      { name: '🛠️ How', value: 'Workshop page (**L2 + OPTIONS**, then **LEFT**) → **Mag** (3/7) → **Up/Down** (hold **X** for 10).', inline: false },
      { name: '⚠️ One-time reset', value: 'This update clears the Workshop **once**. Record your guns again (3 mags each) and you are back in business. Your other settings are kept.', inline: false },
      { name: '⬇️ Get it', value: 'Press **Download Premium** on the license panel. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-workshop-mag.gif',
    ping: '@everyone',
  },
  {
    // Free version. Set ready: true once the new free build is on the marketplace.
    id: '2026-10-free-profiles',
    date: '2026-10-20',
    ready: true,
    title: '🔫 FREE UPDATE: WEAPON PROFILES',
    description:
      'The **free** T.C.P just levelled up. 🚀\n\n' +
      '**3 Weapon Profiles** (P1, P2, P3): give each gun its own **Vertical** and **Horizontal**, then switch between them in a second.\n\n' +
      '🎯 One profile per gun, no more retuning every time you swap.\n' +
      '⚡ The Vertical and Horizontal pages tune whichever profile you are on.\n' +
      '✅ Profile **OFF** (the default) plays exactly like before.',
    fields: [
      { name: '🛠️ How', value: 'Open the menu (**L2 + OPTIONS**), press **LEFT** once → **PROFILES** → **Up/Down** to pick P1-P3, **L1/R1** to set its V and H.', inline: false },
      { name: '💎 Want it recorded for you?', value: '**T.C.P Premium** has the **Weapon Workshop**: spray 3 mags at a wall and it records the exact pull each gun needs. Press **Subscribe** on the license panel.', inline: false },
      { name: '⬇️ Get it', value: 'Grab the latest free version from the marketplace. Questions? Ask in **#ask-tcp**.', inline: false },
    ],
    gif: 'tcp-free-profiles.gif',
    ping: '@everyone',
  },
  {
    // Internal example of the shape. It is a draft (ready: false), so it is never posted.
    id: '0000-example',
    date: '2026-10-20',
    ready: false,
    title: 'T.C.P update: example title',
    description: 'What is new, in a sentence or two. **Bold** and line breaks work.',
    fields: [
      { name: 'Version', value: '1.0', inline: true },
      { name: 'Get it', value: 'Download it in the downloads channel.', inline: true },
    ],
    gif: 'example.gif',
    ping: 'none',
  },
];
