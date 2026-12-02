const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const playwright = require('playwright');

const desktop = path.resolve(__dirname, '..');
const assets = path.join(desktop, 'dist-web-assets', 'gamejoypad-web');
const url = pathToFileURL(path.join(desktop, 'index.html')).href;
const original = '第一行原文';
const continuation = '接着输入';

async function openDemo(browser, viewport, bridge) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('https://cdn.jsdelivr.net/npm/**', (route) => {
        const asset = new URL(route.request().url()).pathname.slice('/npm/'.length);
        return route.fulfill({ path: path.join(assets, asset) });
    });
    if (bridge) await page.addInitScript((transport) => {
        if (transport === 'streaming') {
            window.gameJoyPadStreaming = {};
            window.goStartStreaming = () => {};
            window.goStopStreaming = (id, canceled) => {
                if (!canceled) setTimeout(() => window.finishStreaming(id, window.testTranscript ?? '', ''), 20);
            };
        } else {
            window.gameJoyPadRecognizesOnRelease = true;
            window.goStartRecording = () => {};
            window.goStopRecording = () => {
                setTimeout(() => window.finishRemoteRecognition(window.testTranscript ?? '', ''), 20);
            };
        }
    }, bridge);
    await page.goto(url);
    await page.locator('#vditor [contenteditable=true]:visible').waitFor();
    return { page, errors };
}

async function drag(page, distance) {
    const joystick = page.locator('#joystick-zone .nipple .front');
    await joystick.scrollIntoViewIfNeeded();
    const zone = page.locator('#joystick-zone');
    const { x, y, width, height } = await zone.boundingBox();
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    const before = await page.evaluate(() => vditor.getValue());
    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    assert.equal(await zone.evaluate((element) => element.classList.contains('active')), true);
    await page.mouse.move(centerX, centerY + distance, { steps: 5 });
    assert.equal(await page.evaluate(() => vditor.getValue()), before, 'holding the joystick does not edit the draft');
    await page.mouse.up();
    assert.equal(await zone.evaluate((element) => element.classList.contains('active')), false);
    // Check the caret after the editor's delayed focus updates have run.
    await page.clock.runFor(120);
}

async function testNewline(browser, viewport, bridge) {
    const { page, errors } = await openDemo(browser, viewport, bridge);
    await page.clock.install();
    const editor = page.locator('#vditor [contenteditable=true]:visible');
    const value = () => page.evaluate(() => vditor.getValue());
    const reset = async () => {
        await page.evaluate(() => vditor.setValue(''));
        await editor.click();
        await page.keyboard.insertText(original);
        assert.equal(await value(), original + '\n');
    };

    const cases = [['near', 50, 1], ['far', 95, 2]];
    if (!bridge) cases.unshift(['below threshold', 8, 0]);
    for (const [name, distance, lines] of cases) {
        await reset();
        await drag(page, distance);
        if (lines) await editor.locator('p').nth(lines).evaluate((paragraph) => {
            if (!paragraph.contains(getSelection().focusNode)) throw new Error('Caret stayed on the original line');
        });
        await page.keyboard.insertText(continuation);
        const separator = lines ? '\n'.repeat(lines + 1) : '';
        assert.equal(await value(), original + separator + continuation + '\n', name);
    }

    await reset();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await drag(page, 50);
    await page.keyboard.insertText(continuation);
    assert.equal(await value(), '第一行\n\n' + continuation + '原文\n', 'caret inside existing text');

    await reset();
    await drag(page, 50);
    await drag(page, 50);
    await page.keyboard.insertText(continuation);
    assert.equal(await value(), original + '\n\n\n' + continuation + '\n', 'consecutive gestures');

    await reset();
    await page.locator('#button-group button').first().focus();
    await page.evaluate(() => getSelection().removeAllRanges());
    await drag(page, 50);
    await page.keyboard.insertText(continuation);
    assert.equal(await value(), original + '\n\n' + continuation + '\n', 'no active caret');

    if (bridge) {
        await reset();
        await drag(page, 95);
        await page.evaluate((text) => { window.testTranscript = text; }, continuation);
        await drag(page, 0);
        assert.equal(await value(), original + '\n\n\n' + continuation + '\n', 'dictation after a double newline');
    }
    assert.deepEqual(errors, []);
    await page.close();
}

async function main() {
    const engine = process.env.GAMEJOYPAD_TEST_BROWSER ?? 'chromium';
    const executablePath = process.env.GAMEJOYPAD_TEST_BROWSER_PATH;
    const browser = await playwright[engine].launch({ executablePath });
    try {
        for (const viewport of [{ width: 1220, height: 700 }, { width: 900, height: 650 }]) {
            await testNewline(browser, viewport);
            console.log(engine, viewport, 'newline gestures passed');
        }
        for (const bridge of ['http', 'streaming']) {
            await testNewline(browser, { width: 1220, height: 700 }, bridge);
            console.log(engine, bridge, 'mocked transcript gestures passed');
        }
    } finally {
        await browser.close();
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
