// Headless-Chrome UI regression tests (touch emulation). Run: node tests/ui/ui-regression.js
// These exercise the real HTML in a mobile viewport. They do NOT replace testing on a physical Android device.
const path = require('path'), fs = require('fs');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }
const root = path.resolve(__dirname, '../..');
const html = path.join(root, 'app/src/main/assets/index.html');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const todo = (c, m) => console.log(c ? 'PASS ' + m : 'TODO (not implemented yet) ' + m);
const PAGES = ['tools', 'home', 'feed', 'link', 'help', 'family'];

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(() => { try { if (!localStorage.getItem('ss')) localStorage.setItem('ss', JSON.stringify({ done: 1 })); } catch (e) {} });
  await page.goto('file://' + html);
  const cdp = await ctx.newCDPSession(page);
  const swipe = async (x1, y1, x2, y2) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1 }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1 + (x2 - x1) * i / 8, y: y1 + (y2 - y1) * i / 8 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(450);
  };
  const cur = () => page.evaluate(() => pg);
  const goto = async id => { await page.evaluate(id => go(id), id); await page.waitForTimeout(500); };
  const openQuickMenu = async () => {
    const trigger = page.locator('.quickMenuTrigger');
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
    await page.waitForFunction(() => document.querySelector('#quickSettings')?.getAttribute('aria-hidden') === 'false');
    await page.waitForTimeout(380);
  };

  // Capture the six main screens in two themes and three language modes for visual review.
  const screenshotDir = path.join(root, 'ui-screenshots');
  fs.mkdirSync(screenshotDir, { recursive: true });
  const languageModes = [
    { id: 'sr-lat', lang: 'sr', cyr: 0 },
    { id: 'sr-cyr', lang: 'sr', cyr: 1 },
    { id: 'en', lang: 'en', cyr: 0 }
  ];
  for (const theme of ['light', 'dark']) {
    for (const language of languageModes) {
      for (const id of PAGES) {
        await page.evaluate(({ id, language, theme }) => {
          S.done = 1; S.lang = language.lang; S.cyr = language.cyr; S.th = theme; pg = id; R(); window.scrollTo(0, 0);
        }, { id, language, theme });
        await page.waitForTimeout(80);
        await page.screenshot({
          path: path.join(screenshotDir, id + '-' + theme + '-' + language.id + '-390x780.png'),
          fullPage: true,
          animations: 'disabled'
        });
      }
    }
  }
  await page.evaluate(() => { S.lang = 'sr'; S.cyr = 0; S.th = ''; R(); });
  const shell = await page.evaluate(() => ({
    nav: document.querySelectorAll('#bottomNav button').length,
    header: !!document.querySelector('header.appHeader'),
    icons: document.querySelectorAll('#bottomNav svg').length
  }));
  ok(shell.nav === 6, 'redesigned shell retains all six navigation items');
  ok(shell.header, 'branded ScamShield app header is present');
  ok(shell.icons === 6, 'all six navigation items have vector icons');
  const sourceCopy = fs.readFileSync(path.join(root, 'web/scamshield-app.html'));
  const assetCopy = fs.readFileSync(html);
  ok(sourceCopy.equals(assetCopy), 'editable UI and packaged Android asset are byte-identical');

  // All six principal screens should have the redesigned content hierarchy.
  for (const id of PAGES) {
    await goto(id);
    const check = await page.evaluate(() => ({
      pageIntro: !!document.querySelector('#app .pageIntro'),
      homeHero: !!document.querySelector('#app .homeHero')
    }));
    ok(id === 'home' ? check.homeHero : check.pageIntro, id + ' page has the redesigned section header');
  }

  // 1. swipe from every page, from the empty area below content and from the middle of content
  for (const y of [650, 300]) {
    for (let i = 0; i < 6; i++) {
      // Avoid gestures over active inputs/composer controls; verify page swipes in the adjacent safe area.
      const swipeY = PAGES[i] === 'tools' && y === 650 ? 300 : (PAGES[i] === 'family' ? 240 : (PAGES[i] === 'feed' && y === 300 ? 650 : y));
      await goto(PAGES[i]);
      if (i < 5) { await swipe(330, swipeY, 60, swipeY); ok(await cur() === PAGES[i + 1], `swipe left at y=${swipeY} from ${PAGES[i]} -> ${PAGES[i + 1]} (got ${await cur()})`); }
      await goto(PAGES[i]);
      if (i > 0) { await swipe(60, swipeY, 330, swipeY); ok(await cur() === PAGES[i - 1], `swipe right at y=${swipeY} from ${PAGES[i]} -> ${PAGES[i - 1]} (got ${await cur()})`); }
    }
  }
  // 2. language switch updates immediately incl. QR page (control lives inside the collapsed quick menu)
  await goto('link');
  const before = await page.locator('#app h2').first().innerText();
  await page.click('.quickMenuTrigger');
  await page.click('#quickSettings [data-a=lang]'); await page.waitForTimeout(100);
  const after = await page.locator('#app h2').first().innerText();
  ok(before !== after, `language toggle changes QR heading immediately ("${before}" -> "${after}")`);
  await page.click('.quickMenuTrigger');
  await page.click('#quickSettings [data-a=lang]');
  // 3. back stack
  await goto('feed'); await goto('link');
  await page.goBack(); await page.waitForTimeout(150);
  ok(await cur() === 'feed', `Back from QR returns to previous page (got ${await cur()})`);

  // 5. finger-following, vertical scroll, guarded controls, settings panel, swipe toggle
  await goto('home');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 600 }] });
  for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 300 - i * 20, y: 600 }] });
  const tf = await page.evaluate(() => document.querySelector('#app').style.transform);
  ok(/translate(?:X|3d)\(-?\d+/.test(tf) && !/translateX\(0px\)/.test(tf), `page follows the finger mid-drag (transform=${tf})`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(400);
  await goto('home'); await swipe(200, 650, 200, 250);
  ok(await cur() === 'home', 'vertical drag does not change page');
  await goto('link');
  const li = await page.locator('#li').boundingBox();
  await swipe(li.x + li.width - 10, li.y + 10, li.x + 10, li.y + 10);
  ok(await cur() === 'link', 'swiping inside a text input does not change page');
  await page.click('.quickMenuTrigger'); await page.click('#quickSettings [data-a=profile]'); await page.waitForTimeout(150);
  ok(await page.locator('.modalShade').count() === 1, 'settings panel opens');
  ok(await page.locator('#demoRole').count() === 0, 'local demo role switcher is removed from settings');
  await page.locator('.modalPanel h2').click(); await page.waitForTimeout(100);
  ok(await page.locator('.modalShade').count() === 1, 'tapping inside the settings panel does not close it');
  await swipe(300, 400, 40, 400);
  ok(await cur() === 'link', 'no page swipe while settings panel is open');
  await page.goBack(); await page.waitForTimeout(200);
  ok(await page.locator('.modalShade').count() === 0 && await cur() === 'link', 'Back closes the settings panel first');
  await page.evaluate(() => { S.swipeOff = 1; sv(); });
  await swipe(330, 650, 60, 650);
  ok(await cur() === 'link', 'swipe can be disabled in settings');
  await page.evaluate(() => { S.swipeOff = 0; sv(); });
  // 6. QR page in Serbian Cyrillic: no Latin words except protected names
  await page.evaluate(() => { S.lang = 'sr'; S.cyr = 1; R(); });
  const latin = await page.evaluate(() => [...document.querySelector('main').innerText.matchAll(/[A-Za-zČŠŽĆĐčšžćđ]{3,}/g)].map(m => m[0]).filter(w => !/^(Android|DEMO|MTS|QR)$/.test(w)));
  ok(latin.length === 0, `QR page fully Cyrillic (leftover Latin: ${latin.join(',') || 'none'})`);
  ok(!/не отвара ништа/.test(await page.locator('main').innerText()), 'awkward "(ne otvara ništa)" filler removed from QR title');

  // Stage 3: tutorial, profile setup, replay and appearance preferences.
  await page.evaluate(() => { S.done = 0; S.ob = 0; R(); });
  ok(await page.locator('.onboardWrap').count() === 1, 'first-run tutorial is shown');
  for (let i = 0; i < 3; i++) { await page.click('[data-a=obn]'); await page.waitForTimeout(40); }
  ok(await page.locator('.onboardRules').count() === 1, 'first-run onboarding presents the rulebook after the tutorial');
  ok(await page.locator('.onboardRuleList .ruleItem').count() === 230, 'first-run rulebook displays all 230 numbered rules');
  const firstRunRuleTexts = await page.locator('.onboardRuleList .ruleItem').allInnerTexts();
  ok(new Set(firstRunRuleTexts).size === 230, 'all 230 first-run rule entries have distinct text');
  ok(await page.locator('[data-a=browseGuest]').count() === 1, 'guest browsing remains available without accepting rules');
  await page.click('[data-a=onboardingAcceptRules]'); await page.waitForTimeout(80);
  ok(await page.evaluate(() => !!S.rulesAccepted), 'first-run rules acceptance is saved before profile setup');
  ok(await page.locator('#onAge').count() === 1, 'onboarding reaches profile setup after tutorial and rules');
  await page.fill('#onAge', '17');
  await page.fill('#onName', 'Test User');
  await page.fill('#onUsername', 'test_user_17');
  await page.selectOption('#onSex', 'prefer-not');
  await page.selectOption('#onAccent', 'emerald');
  ok(await page.locator('#onSex option').evaluateAll(xs => xs.map(x => x.value).filter(Boolean).join(',')) === 'male,female,prefer-not', 'onboarding gender offers only male, female and prefer not to say');
  await page.click('[data-a=finishOnboarding]');
  await page.waitForTimeout(100);
  const profileSaved = await page.evaluate(() => S.done === 1 && S.profile.username === 'test_user_17' && S.accent === 'emerald');
  ok(profileSaved, 'profile setup saves required fields locally');
  await openQuickMenu(); await page.click('#quickSettings [data-a=profile]'); await page.waitForTimeout(100);
  await page.selectOption('#accent', 'amethyst');
  ok(await page.locator('#roundness').count() === 0, 'corner-radius selector is removed; the design is always extra rounded');
  const paletteCount = await page.locator('#accent option').count();
  ok(paletteCount >= 12, `settings offers twelve named colour palettes (found ${paletteCount})`);
  await page.selectOption('#themeMode', 'dark');
  await page.click('[data-a=saveProfile]'); await page.waitForTimeout(100);
  const appearance = await page.evaluate(() => ({ accent: document.documentElement.dataset.accent, roundness: document.documentElement.dataset.roundness }));
  ok(appearance.accent === 'amethyst' && appearance.roundness === 'extra', 'named palette and corner roundness apply immediately');
  ok(await page.locator('#stage6-motion-system').count() === 1, 'global motion system is included in the WebView UI');
  ok(await page.evaluate(() => S.th === 'dark' && document.documentElement.dataset.theme === 'dark'), 'appearance mode supports an explicit dark theme');
  await openQuickMenu(); await page.click('#quickSettings [data-a=profile]'); await page.waitForTimeout(100);
  ok(await page.locator('#themeMode').count() === 1, 'appearance settings can be reopened after saving');
  await page.selectOption('#themeMode', '');
  await page.click('[data-a=saveProfile]'); await page.waitForTimeout(80);
  ok(await page.evaluate(() => S.th === ''), 'appearance mode can follow the device theme');
  await openQuickMenu(); await page.click('#quickSettings [data-a=profile]'); await page.waitForTimeout(80);
  await page.click('[data-a=replayTutorial]'); await page.waitForTimeout(80);
  ok(await page.locator('.onboardWrap').count() === 1, 'tutorial can be replayed from settings');
  for (let i = 0; i < 3; i++) { await page.click('[data-a=skipTutorial]'); await page.waitForTimeout(40); }
  ok(await page.locator('.onboardRules').count() === 1, 'skip control advances one tutorial section at a time and still shows the rules');
  await page.click('[data-a=onboardingAcceptRules]'); await page.waitForTimeout(80);
  await page.fill('#onAge', '17'); await page.fill('#onName', 'Test User'); await page.fill('#onUsername', 'test_user_17'); await page.selectOption('#onSex', 'prefer-not');
  await page.click('[data-a=finishOnboarding]'); await page.waitForTimeout(80);

  // Stage 3: rules, profile tabs, guest browsing and account boundary.
  // Reset only the test fixture so the full Rules page's acceptance control is exercised independently.
  await page.evaluate(() => { S.rulesAccepted = 0; sv(); });
  await openQuickMenu(); await page.click('#quickSettings [data-a=profile]'); await page.waitForTimeout(80);
  await page.click('[data-a=openRules]'); await page.waitForTimeout(80);
  ok(await page.locator('.ruleItem').count() === 230, 'rulebook contains 200 serious rules plus 30 numbered troll rules');
  await page.fill('#ruleSearch', 'PIN'); await page.waitForTimeout(80);
  ok(await page.locator('.ruleItem').count() > 0 && await page.locator('.ruleItem').count() < 230, 'rulebook search filters all 230 rules');
  await page.fill('#ruleSearch', ''); await page.waitForTimeout(80);
  const ruleIntegrity = await page.evaluate(() => ({
    count: RULEBOOK.length, ids: new Set(RULEBOOK.map(r => r.id)).size,
    tail: RULEBOOK.slice(200).map(r => r.id),
    jokes: RULEBOOK.slice(200).every(r => /\(šala\)/.test(r.sr) && /\(joke\)/.test(r.en)),
    damjan: RULEBOOK.slice(200).some(r => /Damjan/i.test(r.sr) && /Damjan/i.test(r.en)),
    temu: RULEBOOK.slice(200).some(r => /Temu/i.test(r.sr) && /Temu/i.test(r.en)),
    china: RULEBOOK.slice(200).some(r => /Kinu|kinesk/i.test(r.sr) && /China/i.test(r.en)),
    kazakhstan: RULEBOOK.slice(200).some(r => /Kazahstan/i.test(r.sr) && /Kazakhstan/i.test(r.en))
  }));
  ok(ruleIntegrity.count === 230 && ruleIntegrity.ids === 230, 'all 230 rule IDs are unique and consecutive');
  ok(ruleIntegrity.tail.length === 30 && ruleIntegrity.tail[0] === 201 && ruleIntegrity.tail[29] === 230 && ruleIntegrity.jokes, 'the final 30 rules are clearly marked as harmless jokes');
  ok(ruleIntegrity.damjan && ruleIntegrity.temu && ruleIntegrity.china && ruleIntegrity.kazakhstan, 'final joke rules include Damjan, Temu, China and Kazakhstan references');
  ok(await page.locator('.ruleItem .postMeta').count() === 0, 'rule rows no longer show category labels');
  await page.click('[data-a=acceptRules]'); await page.waitForTimeout(80);
  ok(await page.evaluate(() => !!S.rulesAccepted), 'community rules acceptance is saved');
  await openQuickMenu(); await page.click('#quickSettings [data-a=profile]'); await page.waitForTimeout(80);
  await page.click('.modalPanel [data-a=openProfile]'); await page.waitForTimeout(80);
  ok(await page.locator('.profileTabs button').count() === 4, 'profile has Posts, Comments, Reposts and About tabs');
  await page.click('[data-a=profileTab][data-v=about]'); await page.waitForTimeout(80);
  await page.click('[data-a=editLocalProfile]'); await page.waitForTimeout(300);
  ok(await page.locator('#editBio').count() === 1, 'profile editor includes optional bio');
  ok(await page.locator('#editSex option').evaluateAll(xs => xs.map(x => x.value).join(',')) === 'male,female,prefer-not', 'profile editor gender offers only male, female and prefer not to say');
  await page.click('[data-a=saveLocalProfile]'); await page.waitForTimeout(300);
  await page.click('[data-a=openAccount]').catch(() => {}); await page.waitForTimeout(80);
  ok(await page.locator('#authEmail').count() === 1, 'account access page is available');
  // The password field must be disabled without the provider, and enabled only
  // when the Supabase adapter exposes both required authentication methods.
  const providerState = await page.evaluate(() => {
    const provider = window.ScamShieldAuth;
    window.ScamShieldAuth = undefined;
    R();
    const disabledWithoutProvider = document.querySelector('#authPassword')?.disabled === true;
    window.ScamShieldAuth = provider;
    R();
    const enabledWithProvider = !!provider &&
      typeof provider.signIn === 'function' &&
      typeof provider.register === 'function' &&
      document.querySelector('#authPassword')?.disabled === false;
    return { disabledWithoutProvider, enabledWithProvider };
  });
  ok(providerState.disabledWithoutProvider, 'password field stays disabled without a secure auth provider');
  ok(providerState.enabledWithProvider, 'password field is enabled when the Supabase auth adapter is connected');
  ok(await page.locator('.ruleItem').count() === 0, 'account access does not render stale rulebook entries');



// Stage 6: consolidated animated top-right quick settings.
  await page.evaluate(() => { S.lang='sr'; S.cyr=0; S.th=''; R(); syncQuickMenu(); });
  const oldTopControls = await page.locator('header .headerActions [data-a]').count();
  ok(oldTopControls === 1, 'top-right controls are consolidated into one trigger');
  const quick = page.locator('#quickSettings');
  ok(await quick.getAttribute('aria-hidden') === 'true', 'quick settings panel starts collapsed');
  await page.click('.quickMenuTrigger');
  ok(await quick.getAttribute('aria-hidden') === 'false', 'quick settings expands downward');
  ok(await quick.locator('[data-a=lang]').count() === 1 && await quick.locator('[data-a=cyr]').count() === 1 && await quick.locator('[data-a=theme]').count() === 1, 'language, script and theme controls live inside the same panel');
  ok(await page.locator('.quickMenuTrigger').getAttribute('aria-expanded') === 'true', 'expanded state is exposed accessibly');
  await page.click('#quickSettings [data-a=lang]');
  ok(await page.evaluate(() => S.lang === 'en'), 'language can be changed from the expanded menu');
  ok(await quick.getAttribute('aria-hidden') === 'true', 'language selection collapses the menu');
  await page.click('.quickMenuTrigger');
  ok(await page.locator('#quickSettings [data-a=cyr]').isHidden(), 'script selector is hidden while English is selected');
  await page.evaluate(() => { S.lang='sr'; R(); syncQuickMenu(); });
  await openQuickMenu();
  await page.click('#quickSettings [data-a=cyr]');
  ok(await page.evaluate(() => S.cyr === 1), 'Latin and Cyrillic script can be changed from the expanded menu');
  await openQuickMenu();
  await page.click('#quickSettings [data-a=theme]');
  ok(await page.evaluate(() => S.th === 'dark'), 'theme can be changed from the expanded menu');
  await openQuickMenu();
  await page.keyboard.press('Escape');
  ok(await quick.getAttribute('aria-hidden') === 'true', 'Escape closes quick settings');

// Stage 5: all five supported regions and the new incident-response Help centre.
  await page.evaluate(() => { S.lang = 'sr'; S.cyr = 0; R(); });
  await goto('home');
  const regionCheck = await page.evaluate(() => ({
    labels: [...document.querySelectorAll('.regionChips .chip')].map(x => x.innerText.trim()),
    overflowButton: [...document.querySelectorAll('#app button')].some(x => /More regions|Više regiona/i.test(x.innerText)),
    otherText: document.querySelector('.regionUnavailable')?.innerText || ''
  }));
  ok(regionCheck.labels.length === 5, 'all five supported regions are displayed together');
  ok(regionCheck.labels.some(x => /Croatia|Hrvatska/.test(x)), 'Croatia is in the main region row');
  ok(!regionCheck.overflowButton, 'there is no separate More regions control');
  ok(/do not support any more regions|ne podržavamo dodatne regione/i.test(regionCheck.otherText), 'unsupported regions have a clear unavailable message');
  await goto('help');
  const helpCount = await page.locator('.helpCase').count();
  ok(helpCount === 16, 'Help centre offers sixteen distinct incident scenarios');
  await page.click('[data-a=helpCase][data-v=remote]');
  ok(await page.locator('.helpStage').count() === 4, 'remote-access guide has Now, First hour, First day and Afterwards stages');
  await page.locator('[data-a=ck][data-v^="help_remote_"]').first().check({ force: true });
  await page.waitForTimeout(40);
  ok(await page.evaluate(() => Object.keys(S.ck).some(k => k.startsWith('help_remote_'))), 'Help checklist progress is saved per scenario');
  await page.click('[data-a=helpCase][data-v=email]');
  ok(await page.locator('.helpStage').count() === 4, 'email guide renders its own timeline');
  ok(await page.locator('.helpSources a').count() >= 5, 'Help centre links official national response resources');

  // Stage 7: consent-based Family helper and selected-file inspection.
  await goto('family');
  ok(await page.locator('#app .pageIntro').count() === 1, 'Family page renders one unified page header');
  ok(await page.locator('#familyGender option').evaluateAll(xs => xs.map(x => x.value).join(',')) === 'prefer-not,male,female', 'Family gender offers only prefer not to say, male and female');
  await page.fill('#familyName', 'Test Grandparent');
  await page.fill('#familyAge', '72');
  await page.fill('#familyPhone', '+381601234567');
  await page.selectOption('#familyGender', 'prefer-not');
  await page.locator('#familyConsent').evaluate(el => { el.checked = true; });
  await page.locator('[data-a=familyAdd]').evaluate(el => el.click());
  await page.waitForTimeout(60);
  ok(await page.locator('.familyMember').count() === 1, 'Family can save a consent-confirmed local family profile');
  await page.evaluate(() => { document.querySelector('#familyMessage').value = 'Your bank account will be blocked today. Send your OTP code and install AnyDesk now.'; document.querySelector('[data-a=familyCheck]').click(); });
  ok(/One-time|Remote-access|Urgency|Payment|Link present/i.test(await page.locator('#familyCheckResult').innerText()), 'Family message checker identifies multiple suspicious patterns');
  ok(await page.locator('a[href="https://families.google/familylink/"]').count() === 1, 'Family links to official Google Family Link setup');
  await goto('tools');
  ok(await page.locator('#app .pageIntro').count() === 1, 'Device Security page renders one unified page header');
  ok(await page.locator('#deviceFileScan').count() === 1, 'Device Security offers a selected-file inspection workflow');
  ok(await page.evaluate(() => document.querySelector('#stage6-motion-system')?.textContent.includes('input[type=file]::file-selector-button')), 'native file picker button is styled as a rounded control');
  await page.locator('#deviceFileScan').setInputFiles({name:'invoice.pdf.exe',mimeType:'application/octet-stream',buffer:Buffer.from('test file')});
  await page.waitForTimeout(180);
  ok(/NEEDS REVIEW|POTREBNA PROVERA/i.test(await page.locator('#deviceScanResult').innerText()), 'selected-file inspection flags a suspicious double extension without claiming antivirus detection');
  await page.evaluate(() => { S.lang='sr'; S.cyr=0; R(); });

  // 4. features that must exist
  const src = fs.readFileSync(html, 'utf8');
  ok(/RULEBOOK=RULE_CATEGORIES\.flatMap/.test(src), 'rulebook data source present');
  ok(/APP WALKTHROUGH|VODIČ KROZ APLIKACIJU/.test(src), 'interactive tutorial present in source');
  ok(/authSignIn/.test(src) && /authRegister/.test(src), 'account sign-in and registration adapter hooks present');
  ok(!src.includes('const DIR=') && !src.includes('internal reference example'), 'checker contains no synthetic incident records');
  console.log('page errors:', errors.length ? errors : 'none');
  await browser.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
