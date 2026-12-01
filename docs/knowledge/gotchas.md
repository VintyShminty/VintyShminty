# Gotchas

Traps in our stack. Format: symptom, cause, fix, source. Added by the `compile-memory` skill.

## Tooling

- **A pnpm command seems to hang.** A background helper keeps the output pipe open. Redirect output to a file instead of piping into `tail`. Source: `CLAUDE.md`.
- **Native package version mismatch.** Install Expo and native packages with `npx expo install`, plain JavaScript packages with `pnpm add`. Source: `CLAUDE.md`.
- **CI fails on formatting or import order.** Run `pnpm format`. Source: `CLAUDE.md`, commit `00e4ad3`.
- **Whole files reformatted after a format run.** Prettier was used. This project formats with Biome only, through `pnpm format`. Source: log 2026-10-15 (chat redesign).
- **The test app shows "No script URL provided".** The development build on this Mac only loads its code from port 8081, a link or setting pointing elsewhere is ignored. Start Metro on 8081 (stop any other there first). Source: log 2026-10-16 (bundles).
- **Metro ignores file changes.** It was started with `CI=1`, which turns off watching. Start it without `CI`. Source: log 2026-10-16 (bundles).
- **A list of file names in one shell variable is not split.** zsh (the Mac's shell) keeps it as one word, so the change list came out empty. Write the names out, or loop over them. Source: log 2026-10-17 (evening).
- **Installs hang for minutes after a version change.** pnpm tries to download Next.js and Biome pieces built for Windows and Linux and keeps retrying. Write the version list first (`pnpm install --lockfile-only`), then install only what this Mac needs, with a time limit. Source: log 2026-11-17.
- **Expo's build status command answers nothing.** It was run from the top of the project, not from `apps/mobile`, and it left an empty `app.json` behind. Run Expo's commands from `apps/mobile` and delete any stray `app.json` at the top. Source: log 2026-11-19 (later).
- **An Xcode Simulator build "fails" at the very end.** The app built and installed. Only the step that brings the Simulator window forward failed, and that also stopped Metro (the helper that feeds the app its screens). Read the end of the output before rebuilding: start Metro on its own and open the app with its link. Source: log 2026-11-19.
- **The in-app browser will not open a mockup straight from the disk.** Serve the folder from a small local web address. Source: log 2026-10-19.
- **A whole database test run fails with "too many clients".** Too many test files at once. Run the server tests with `--maxWorkers=2`. Source: log 2026-10-16 (bundles).

## Database

- **Server tests fail only when all files run together.** They share one database. The server test files run one at a time (`--no-file-parallelism`). Source: commit `828ab96`.
- **An "online" migration quietly ran on the Mac's database.** drizzle-kit loads `.env` first and a loaded value is not replaced. `drizzle.online.config.ts` now reads `.env.online` itself. Check the table count online after a migration. Source: log 2026-10-13 late evening, commit `ed31472`.

- **"Something went wrong" on every screen, server log says "exceeded the quota".** Neon's free plan ran out of its 100 database hours a month. The database is on the paid Launch plan since 2026-10-24, so this should not return. Source: log 2026-10-24.
- **Home and search fail, Neon "out of memory".** Too many open connections (about 110 of 112) for the smallest database size. Each Vercel server copy now opens at most 2 (`DATABASE_POOL_MAX`). Source: log 2026-10-18.
- **Neon's data transfer climbs fast for a tiny database.** Many small requests each started a fresh Vercel server copy, and every copy downloaded the reference lists again. Batch the requests, let Vercel's cache answer and keep the lists longer (#133). Source: log 2026-10-18.
- **Reading the live database directly is refused by the safety rules.** For read-only questions, read the public catalog address the website uses, or ask Eden to log in to the website in Chrome for a look at his own account. Source: log 2026-10-18, log 2026-11-07, log 2026-11-27 (night).
- **A background step fails without a word.** Looks at other group items were silently not learned: a database instruction got numbers it could not type, inside a step that never reports its failures. Found only by measuring. Source: log 2026-11-27 (night, #179).
- **The first live seed fails with "Couldn't connect to compute node".** The live Neon database was asleep and waking up. Run it again, the failed try saved nothing. Source: log 2026-10-17 (evening).
- **Seed or reset refuses to run.** By design. It runs only in development against a local database. Source: `CLAUDE.md`.
- **Schema changed but a test fails.** The table list in `docs/blueprint/data-model.md` must match the schema. Update it in the same commit. Source: `docs/blueprint/data-model.md`, "Keeping this page true".
- **After editing the schema** run `pnpm db:generate` before `pnpm db:migrate`. Source: `CLAUDE.md`.
- **A schema branch clashes with main on the migration number.** Another change took the same number while the branch waited. Merge main in and regenerate the migration with the next number instead of merging the two files. If the local database already has the table from the old number, drop that one table and run again. Source: log 2026-10-15 (#85).

## App

- **Right to left follows the app language, not the phone (D-018).** The native side is always left to right and the app sets `direction` on its root view, so the language switch needs no restart. Never read `I18nManager.isRTL` (always false), use `useIsRtl()`. NativeWind `rtl:` classes never fire, pick the style from the language. Test in a development build. Source: `CLAUDE.md`, `lib/rtl.ts`.
- **A page opened from a tab must live inside that tab (D-017).** Put shared pages in `app/(app)/(tabs)/(home,inbox,profile,shop)/`, not on the root stack, or the tab bar disappears. Source: `docs/design.md` D-017.
- **A hard-coded colour fails a test.** Use tokens from `@/theme`. Source: `apps/mobile/tests/no-hardcoded-colours.test.ts`.
- **Left and right styles break Hebrew.** Use start and end (`ps-`, `me-`, `text-start`). Real case (before D-018): Hebrew text hugged the left edge because the phone swapped left and right in its own right to left mode. The swap is keyed to the layout direction, so it still happens with D-018: in `Text`, `text-left` means the start edge. `TextInput` does not swap, so `Input` picks right or left itself. Since #91 it follows the first letter typed (Hebrew sits right, English left), and an empty box or a price follows the app language. Source: `CLAUDE.md`, log 2026-10-12 evening, commit `4abebb7`, log 2026-10-15 (#91).
- **Face ID and forced right to left do nothing or crash in Expo Go** (the quick preview app). Use a development build: `npx expo run:ios`, which needs CocoaPods. Source: `CLAUDE.md`, log 2026-10-12 evening.
- **Missing font weights.** Aileron has no 200 or 500, Heebo no 100 or 200. They map to the nearest file. Source: `CLAUDE.md`.

- **Home fails online right after a merge.** A PR added a database column and was merged before the online database got it. Run the online migration first (`pnpm db:migrate:online`). Source: log 2026-10-14, memory `migrate-before-merge`.
- **A saved feed is thrown away every time.** It was checked against the owner before the app knew who was logged in. Check ownership only once the user is known. Source: log 2026-10-14 (#41).
- **A test or search looks wrong after another session switched the folder's branch.** The category list changed mid test (273 became 387). Freeze the data a test reads before starting. Source: log 2026-10-14.
- **The AI helper stays off online after the key was added.** The redeploy ran before the key was saved. Redeploy again. Source: log 2026-10-14.
- **Plain word search picks the wrong size or too narrow a type.** Give the AI sizes as written inside their group and tell it to pick the whole group unless a kind is named. "MK bag" still misses, known gap. Source: log 2026-10-14 (#68).
- **The simulator shows a red error after an update.** An old dev server does not know the new parts. Restart it. Source: log 2026-10-14.
- **Mockups time out on the test iPhone.** Open Expo Go first, then the link. Source: log 2026-10-14.
- **Apple and Google buttons are missing on a helper simulator.** Not a bug, the local server has no sign in keys. Source: log 2026-10-14.
- **The app crashes in the simulator right after switching branch.** The branch added a native piece (here a storage library) that the installed app lacks. Rebuild the app before testing. Source: log 2026-10-15 (chat redesign).
- **Address suggestions give no postcode.** Google often has none for Israeli street addresses. A second lookup (Geocoding) fills it, which needs the Geocoding API switched on for the key. Source: log 2026-10-15 (#87).
- **Close animation looks fine in stills but wrong to Eden.** Two guesses did not fix it, a frame by frame video showed the real cause. Record video for motion bugs. Source: log 2026-10-14 (#38).
- **A button inside a card opens the card instead.** A React Native button switched off while busy lets the tap fall through to the card underneath. Keep it on and ignore taps while busy. Source: commit `01066ee`.
- **The app shows "could not load" right after a wording change.** The local server restarts when the shared wording files change and drops the request in flight. Reopen the page. Source: log 2026-10-16 (bundles).
- **A new feature "does nothing" or the app cannot load it locally.** The local data server on port 3000 is an old copy from the main folder, from before the feature. Run the server from the same copy as the app or website you are testing (another port if needed). Source: log 2026-10-17 (morning and night).
- **A row of cards that scrolls sideways shows only its heading.** The cards stretch to fill their holder, and in a sideways row with no set height that is zero. Lay each card's holder out as a row so the card keeps its own height. Source: log 2026-10-17 (morning, #109).
- **A silent app update does not show.** It downloads on one open and shows on the next full restart: flick the card up in the iPhone app switcher and open again. It only reaches builds whose runtime version (native fingerprint) matches, anything else needs a new build. iPhone build 8 is `57beb23a`, its stamp is in the archive at `Basta.app/EXUpdates.bundle/fingerprint`. Android needs the APK from build `d4b9f156` (`06f768c4`), older APKs and Play builds were made before the Basta rename. Source: log 2026-10-17 (afternoon), log 2026-11-19, memory `ota-update-eden-runs`.
- **The version code on `main` stopped matching build 8.** #178 makes the fingerprint ignore `package.json` commands, which builds up to 8 did not. Until build 9, send updates from a throwaway copy of `main` without the fingerprint settings file and with the script set to iPhone only, after checking the code matches (iPhone `57beb23a`). The same two changes make Android compute `06f768c4`, the Android build of 2026-11-19, so Android does get silent updates: send it on its own from `apps/mobile` with `--platform android`, without editing the script text. Source: log 2026-11-27 (evening), 2026-11-29.
- **From build 9 the version code on `main` is the real one.** iPhone build 9 (2026-11-30) is `9798b276`, which is what plain `main` computes, so updates go out from a clean copy of `main` with no changes. The new icon files (#195) changed the code, so the two changes above no longer reach build 8 or the Android build of 2026-11-19 from `main`. Android computes `7079a38c` and needs a new build before it gets silent updates again. Source: log 2026-11-30.
- **A red "nothing to go back to" error in development.** It comes from opening the sell form by a direct link after logging back in, not from the screen being tested. Source: log 2026-11-27 (evening).
- **A silent update is blocked by one sentence.** Any change in `app.json` (a permission sentence, the name, an icon) changes the native fingerprint, so installed builds ignore the update. Check the fingerprint before every update and keep such changes for the next build. Source: log 2026-10-18 (#130).
- **The colour guard test fails on a name, not a colour.** It flags `lab(` as a CSS colour function, so a helper called `lab()` failed. Renamed to `fromLab`. Source: log 2026-10-18 (#136).
- **Lucide has almost no clothing icons.** Use Lucide Lab (`@lucide/lab`), kept at 0.7.0 because 0.12 drops the perfume icon. Source: log 2026-10-18, log 2026-11-17.
- **Hebrew "חבילה" already means the postage parcel.** A bundle is "באנדל". Put a hyphen between a Hebrew prefix and a Latin name ("עוד מ-roni_dahan"). Source: D-049, commit `01066ee`.

## Libraries and CI

- **Installing a very new library version fails.** Versions younger than 7 days are refused on purpose. Wait, or add a temporary exception in `pnpm-workspace.yaml` with a date to remove it. The comment in the file says the Oct 12 releases can go on 2026-10-19 and the Oct 6 releases on 2026-10-13. Four lines were still listed on 2026-10-17. Source: `docs/playbook/security-and-safety.md`, log 2026-10-12 evening.
- **The pull request check fails on a vulnerability scan.** It blocks on serious findings. Findings with no usable fix are accepted by name with a reason and a recheck date (today braces, decode-uri-component and picomatch), anything new still blocks. A warning published while main stands still blocks every PR at once, so fix it in its own small PR. Source: commit `4c4e85f`, `pnpm-workspace.yaml`, log 2026-11-17.
- **An override does not reach vite.** The test runner expects us to bring vite ourselves, and overrides do not apply to that kind of add-on. List vite next to vitest in each package. Source: log 2026-11-17.
- **"Merge automatically when checks pass" is refused.** The repository does not allow it. Merge once all checks are green. Source: log 2026-11-27 (#180, #182).
- **Auto-fix wakes up for a "review comment" that is only Vercel's note about preview copies.** Nothing to change. Source: log 2026-11-27.
- **Dependabot's PRs keep failing.** It picks versions younger than our 7 day wait. Make one routine update PR by hand instead (#156). Source: log 2026-11-17.
- **The style check fails only on GitHub after a Biome update.** Biome 2.6 reformats Markdown tables. Biome stays at 2.5.15 until a format-only PR. Source: log 2026-11-17.

## Vercel (the online server)

- **Build check fails on code that passes on the Mac.** Vercel type checks without "strict", so a few types read differently. Write code that passes both ways. Source: commit `5a22091`.
- **"Cannot find package ... @vinty/shared/src/index.ts".** Vercel does not translate our workspace packages. `apps/server/build.mjs` packs the server into `server.mjs`, which Vercel picks as the entry. Do not set an output directory, that turns the server into static files. Source: commits `1194fe2`, `2da0072`.
- **Every request hangs 60 seconds, no logs.** Vercel swaps `listen` for a stub while loading the file. Never `await app.listen()`. Source: commit `c1fa141`.
- **Something after the response never happens** (code emails, photo deletes). Vercel freezes the function after it answers. Wrap it in `waitUntil` from `@vercel/functions`. Source: commit `2457d36`.
- **A setting "looks right" but fails** (cron password refused, Google "OAuth client was not found"). The pasted value ends with an invisible line break. The server trims optional settings. Source: commit `bda40d6`.
- **Deploy refused: more than 15000 files.** The main folder holds local build files. Deploy from the clean copy, see `docs/going-online.md`. Source: log 2026-10-13 night.
- **Vercel shows "404" for the server project in Chrome.** Chrome is signed in to Eden's personal Vercel account. The server and website live in the Vinty team account (`vinty1`, owner vintyshminty). Sign in to that one. Source: log 2026-11-27 (late night).
- **Production settings cannot be read back.** Vercel's Neon values are sensitive. Copy the direct address from the Neon page's quickstart (Show secret) instead. Source: log 2026-10-13 late evening.

## Website

- **An item page opens scrolled down with its top cut off.** The grey loading placeholder in Next.js keeps the old scroll position. `apps/web/components/scroll-to-top.tsx` sits in the item page's `loading.tsx` and jumps to the top. Removing the placeholder also fixes it but makes clicks feel slow. Source: log 2026-10-15, D-040.
- **A card photo does nothing when clicked.** The card's invisible full-card link is covered by the later positioned photo block. Give the photo `pointer-events-none` and its buttons (bookmark, arrows) `pointer-events-auto` (`apps/web/components/item-card.tsx`). Source: log 2026-10-15.
- **The local website shows empty cards.** Docker (the app that runs the local database) is not running. Open Docker Desktop, then `pnpm db:up`. Source: log 2026-10-15.
- **Website search acts like a plain search when tested.** The Browser pane was hidden, which stops the search box from waking up. Open the pane before testing interactions. Source: log 2026-10-14, memory `browser-pane-hidden-hydration`.
- **"I see no difference" in review.** Two branches reviewed one after the other, and the local website showed the other one. Say which branch is on screen. Source: log 2026-10-15.
- **The website shows raw keys like `bundleSettings.offer`.** The browser only gets the wording groups listed in `apps/web/lib/i18n.ts`. Add a new top-level group there. Source: commit `a8c3158`.
- **New categories missing online for a few minutes.** The server keeps a saved copy of the reference data, it refreshes by itself. Source: log 2026-10-16 (evening).

## Sign in

- **Google login ends on "account not linked".** The existing Vinty account with that email never confirmed its email. Linking needs a confirmed email, on purpose. The person confirms first, then Google links. Source: log 2026-10-13 night, D-023.
- **Google always signs in with the last account.** The browser sheet remembers it. The server asks Google to show the chooser (`prompt: select_account`). Source: commit `f65e0a1`.
- **Apple's button text cannot be styled.** iOS draws it in its own typeface and sizes it from the button height. Match other buttons to it. Source: commit `47b6aa6`.
- **A sign up hook cannot see the Google or Apple link yet.** Better Auth saves the person before their sign in method, without one shared database step, so code that runs when the person is saved finds no Google or Apple row. Hang it on the sign in method being saved instead (`account.create.after` in `apps/server/src/lib/auth.ts`). Source: log 2026-11-27 (late night, #182).
- **Not every new session is a log in.** Changing the password with "log out other devices" and an admin viewing as someone also make one. Check the address that was called (`isLogInPath` in `apps/server/src/lib/telegram.ts`). Source: log 2026-11-27 (late night, #182).
- **The app ignores a new feature after the app ID changed.** The simulator still has the old app. Install the new development build. Source: log 2026-10-13 night.

## Apple and tools

- **ImageMagick draws the logo as a blank picture.** Its own drawing engine cannot handle these SVG shapes. Draw it large in Chrome without a window, then shrink it to each icon size. Source: log 2026-11-17.
- **An empty search result on a registry site is not proof.** A "no results" pop-up caught the next words typed. Close it, then search for something known to exist before trusting an empty answer. WIPO also forgets its filters when a results address is opened directly. Source: log 2026-10-19.
- **App Store Connect forms ignore quick fills on dropdowns.** Pick with the keyboard. Escape closes the whole form. Source: log 2026-10-13 night.
- **A TestFlight tester sees nothing.** Status "Invited" means the invite email was not accepted yet. Internal testers first join the Apple team (Users and Access). Source: log 2026-10-13 night.
- **Simulator typing comes out in Hebrew.** The Mac or simulator keyboard is Hebrew. Use the pasteboard, or for a password field set the simulator to the English layout only for the test and restore it after. Source: handoff 2026-10-13, log 2026-10-15 (chat redesign).
- **Typecheck errors on new routes in a new worktree.** The typed routes file is stale. Copy `apps/mobile/.expo/types/router.d.ts` from the main checkout or run Metro once. Source: handoff 2026-10-13.
- **The Mac crawls** (load average in the hundreds). Several simulators, leftover test servers or Spotlight indexing the copies. It also fakes app bugs: photo uploads looked stuck and the Android emulator froze. Closing a simulator window does not stop it, shut it down. One helper simulator at a time, stop your own processes by id. Source: memory, log 2026-10-13, log 2026-10-15 (#88, #89).
