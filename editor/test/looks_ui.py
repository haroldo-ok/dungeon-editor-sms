import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        ctx = await b.new_context(viewport={"width": 1500, "height": 1000}, accept_downloads=True)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e) + (e.stack or "")[:300]))
        pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
        await pg.goto("file:///home/claude/editor/out/index.html")
        await pg.wait_for_function("window.App && App.good", timeout=20000)
        st = lambda: pg.evaluate("App.result.errors.map(e=>e.message)")
        # 1. palettes: duplicate, rename, recolour slots 5 and 14 via the 64-colour picker
        await pg.evaluate("App.tab='palettes'; App.render()")
        await pg.click("main .list .acts button:text('Duplicate')")
        await pg.fill("main label:text('Name') + input", "DUSK"); await pg.press("main label:text('Name') + input", "Enter")
        await pg.click("main .pslot >> nth=5 >> .big"); await pg.click(".smspick .sw[title='r1 g0 b2']")
        await pg.click("main .pslot >> nth=14 >> .big"); await pg.click(".smspick .sw[title='r3 g1 b3']")
        await pg.click("button:text('Shading: pick darker slots automatically')")
        print("palettes:", await pg.evaluate("App.P.palettes.map(p=>p.id)"), "slot5", await pg.evaluate("App.P.palettes[1].colors[5]"), "shade", await pg.evaluate("App.P.palettes.map(p=>p.shade.join(',')).join(' | ')"))
        await pg.screenshot(path="/tmp/lk_pal.png")
        # 2. level 2 uses it
        await pg.evaluate("App.tab='levels'; App.sel.level=1; App.render()")
        await pg.select_option("main label:text('Palette') + select", "DUSK")
        print("CRYPT palette:", await pg.evaluate("App.P.levels[1].palette"))
        await pg.screenshot(path="/tmp/lk_level.png")
        # 3. font: redraw 'E' (clear + a few cells), text colour slot 13, no shadow; HUD frame top edge recoloured + mirrored
        await pg.evaluate("App.tab='font'; App.sel.glyph='E'; App.render()")
        await pg.click("button:text('Clear')")
        gl = pg.locator("main canvas.pxcanvas").first; gb = await gl.bounding_box(); S = gb["width"] / 7
        for y in range(7):
            await pg.mouse.click(gb["x"] + S * 0.5, gb["y"] + S * (y + .5))
        for x in (1, 2, 3, 4):
            for y in (0, 3, 6):
                await pg.mouse.click(gb["x"] + S * (x + .5), gb["y"] + S * (y + .5))
        print("E:", await pg.evaluate("App.P.font.glyphs.E.join('/')"))
        await pg.select_option("main label:text('Text') + select", "13")
        await pg.select_option("main label:text('Shadow') + select", "")
        await pg.click(".hudbox .gl[title='top']")
        await pg.click(".pxpal .sw[title='colour 12']")
        await pg.click("button[title='Fill (F)']")
        pc = pg.locator("main canvas.pxcanvas").last; pb = await pc.bounding_box()
        await pg.mouse.click(pb["x"] + pb["width"] * .5, pb["y"] + pb["height"] * .7)
        await pg.click("button:text('Mirror to the other pieces')")
        print("frame top:", await pg.evaluate("App.P.hud.frame[1].join('/')"), "bottom:", await pg.evaluate("App.P.hud.frame[6][0]"))
        await pg.screenshot(path="/tmp/lk_font.png")
        # 4. title: image logo from a PNG, then a full-screen picture
        await pg.evaluate("App.tab='game'; App.render()")
        await pg.click("button:text('Image logo')")
        async with pg.expect_file_chooser() as fc:
            await pg.click("button:text('Import image…')")
        await (await fc.value).set_files("/tmp/look/logo.png")
        await pg.wait_for_timeout(600)
        img = await pg.evaluate("App.P.title.image")
        print("image logo:", len(img), "x", len(img[0]), "opaque px", sum(r.count('.') == 0 for r in img), sum(64 - r.count('.') for r in img))
        await pg.screenshot(path="/tmp/lk_title_img.png")
        await pg.click("button:text('Full-screen picture')")
        async with pg.expect_file_chooser() as fc:
            await pg.click("button:text('Import picture…')")
        await (await fc.value).set_files("/tmp/look/pic.png")
        await pg.wait_for_timeout(2500)
        print("picture:", await pg.inner_text("main .pill"), "colours", await pg.evaluate("JSON.stringify(App.P.title.picture.colors)"))
        await pg.screenshot(path="/tmp/lk_title_pic.png")
        await pg.wait_for_timeout(500)
        print("errors:", await st())
        async with pg.expect_download() as dl:
            await pg.click("button:text('Export ROM (.sms)')")
        await (await dl.value).save_as("/tmp/lk.sms")
        async with pg.expect_download() as dl:
            await pg.click("button:text('Save project')")
        await (await dl.value).save_as("/tmp/lk.json")
        # export the font sheet and re-import it: glyphs must survive
        await pg.evaluate("App.tab='font'; App.render()")
        before = await pg.evaluate("JSON.stringify(App.P.font.glyphs)")
        async with pg.expect_download() as dl:
            await pg.click("button:text('Export sheet')")
        await (await dl.value).save_as("/tmp/lk_font.png")
        await pg.click("button:text('Default font')")
        async with pg.expect_file_chooser() as fc:
            await pg.click("button:text('Import sheet')")
        await (await fc.value).set_files("/tmp/lk_font.png")
        await pg.wait_for_timeout(800)
        print("font sheet round trip:", json.loads(before) == json.loads(await pg.evaluate("JSON.stringify(App.P.font.glyphs)")))
        # an older project (one shading map for the whole game) opens and builds the same as in Python
        old = open("/tmp/lk_old.json").read()
        await pg.evaluate("j => App.load(JSON.parse(j), 'Opened old')", old)
        await pg.wait_for_timeout(500)
        print("migrated:", await pg.evaluate("JSON.stringify({global: 'shade' in App.P, per: App.P.palettes.map(p => !!p.shade)})"))
        rom = await pg.evaluate("Array.from(App.compileNow().rom)")
        open("/tmp/lk_old_browser.sms", "wb").write(bytes(rom))
        print("\n".join(errs) or "no page errors")
        await b.close()
asyncio.run(main())
