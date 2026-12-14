# TikTok Shop Mobile Scheduler

Use **Schedule Maya posts** for an authorized run on `@maya._.finds`. Use each day's Maya HQ instructions and approved Las Vegas posting times. The publishing HOLD applies outside specifically authorized runs. Use the existing Make/Zernio mobile Inbox route and iPhone Mirroring. Keep the default owner-controlled final Schedule tap unless the owner specifically authorizes the agent to tap it for that run.

1. Read Maya HQ for what needs to be posted that day. Select unposted approved videos and use their approved captions, product IDs and Las Vegas posting times from the existing records. Exclude videos already delivered, drafted, scheduled or posted, and preserve existing bookings.
2. Upload the selected originals to the Maya TikTok mobile Inbox through the existing Make and Zernio scenario. Run one delivery at a time. Complete the selected batch's deliveries before opening the editor.
3. Open iPhone Mirroring. In Maya's TikTok Inbox, confirm the selected videos show up, then open the first one.
4. Add a saved commercial sound from **Favorites**.
5. Enter the approved post caption.
6. Open **Link → Product**, attach the exact approved product ID, and confirm the product chip in the editor. Skip separate stock, variant and Showcase checks.
7. Enable the AI disclosure, set the approved Las Vegas time, and use the native **Schedule** button under the run's authorization. Leave the automatic ad disclosures alone. Skip the ad disclosure settings and checks. Wait for TikTok to confirm the schedule before opening the next video. Then repeat steps 4–7 for each remaining video.

**If a step is unsuccessful**, save the current video to TikTok **Drafts** on the mirrored iPhone when the editor is available. Close any unconfirmed time picker without applying its values. Confirm **Draft saved**, then stop that run and report which step was incomplete. Resume from the existing draft. If TikTok's editor never opened or the outcome of a submission is uncertain, preserve the existing Inbox or editor state and report it without another upload or duplicate draft.

Finish each step before moving on. If TikTok requires a new agreement, pause before accepting it and use the draft fallback when available. Never substitute an unapproved video, product or time. Use $0.

[Private implementation reference](https://github.com/matthiasr1123-afk/ai-infrastructure-hq/tree/main/skills/tiktok-shop-mobile-scheduler)

## Native scheduling time picker

Use the [verified row-tap procedure](https://github.com/matthiasr1123-afk/ai-infrastructure-hq/blob/main/skills/tiktok-shop-mobile-scheduler/references/native-operations.md#q79-verified-interaction-trace). Tap one visible row on the intended wheel and read all three centered values after every tap. Verify the approved time after **Done** and again after reopening the picker. If the attempt cannot be completed, resume from the existing draft. A pending Schedule tap requires a native receipt check before any retry or new delivery.
