import asyncio, json
from playwright.async_api import async_playwright
URL = "file:///home/claude/editor/out/index.html"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
        ctx = await b.new_context(viewport={"width": 1500, "height": 1000}, accept_downloads=True)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e) + " " + str(e.stack)[:600]))
        pg.on("console", lambda m: errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await pg.goto(URL)
        await pg.wait_for_function("window.App && App.good", timeout=20000)
        st = lambda: pg.evaluate("App.result.errors.map(e=>e.message)")
        # 1. empty game
        await pg.click("button:text('New ▾')"); await pg.click("button:text('Empty game')")
        await pg.wait_for_timeout(400); print("empty game errors:", await st())
        # 2. logo
        await pg.evaluate("App.tab='game'; App.render()")
        await pg.fill("label:text('Logo line 1') + input", "CRYPT"); await pg.press("label:text('Logo line 1') + input", "Enter")
        await pg.fill("label:text('Logo line 2') + input", "QUEST"); await pg.press("label:text('Logo line 2') + input", "Enter")
        await pg.wait_for_timeout(300); await pg.screenshot(path="/tmp/sc_game.png")
        # 3. second level + stairs
        await pg.evaluate("App.tab='levels'; App.render()")
        await pg.click("button:text('+ New')")
        print("levels:", await pg.evaluate("App.P.levels.map(l=>l.id)"))
        await pg.click(".list .it >> nth=0")
        cv = pg.locator("canvas.map"); bx = await cv.bounding_box(); c = bx["width"] / 16
        await pg.click("button[title^='Select']")
        await cv.click(position={"x": c * 14.5, "y": c * 15.5})
        await pg.click("button:text('Stairs to…')")
        await pg.wait_for_timeout(300)
        print("stairs event:", await pg.evaluate("JSON.stringify(App.P.levels[0].events)"), "cell", await pg.evaluate("App.P.levels[0].map[15][14]"))
        # 4. monsters with the object tool
        await pg.click("button[title='Place monsters and props']")
        await pg.click(".brush[title='SKELETON']")
        await pg.click("button.small:text('3')")
        await cv.click(position={"x": c * 5.5, "y": c * 5.5})
        await pg.click(".brush[title='GIANT BAT']")
        await cv.click(position={"x": c * 9.5, "y": c * 9.5})
        await pg.click("button[title='Place scenery']")
        await pg.click(".brush[title^='TREE']")
        await cv.click(position={"x": c * 7.5, "y": c * 3.5})
        print("objects:", await pg.evaluate("JSON.stringify(App.P.levels[0].objects)"), "decor:", await pg.evaluate("JSON.stringify(App.P.levels[0].decor)"))
        # paint an interior wall + a sky courtyard via "new open space"
        await pg.click("button[title='Fill a rectangle']")
        await pg.click(".brush >> nth=1")
        await pg.mouse.move(bx["x"] + c * 3.5, bx["y"] + c * 8.5); await pg.mouse.down(); await pg.mouse.move(bx["x"] + c * 6.5, bx["y"] + c * 8.5, steps=4); await pg.mouse.up()
        await pg.wait_for_timeout(300); print("after rect errors:", await st())
        await pg.screenshot(path="/tmp/sc_level.png")
        # 5. texture edit: paint a red stroke on wall 1
        await pg.evaluate("App.tab='themes'; App.render()")
        await pg.click(".pxpal .sw[title='colour 4']")
        pc = pg.locator(".pxcanvas"); pb = await pc.bounding_box()
        await pg.mouse.move(pb["x"] + 20, pb["y"] + 20); await pg.mouse.down(); await pg.mouse.move(pb["x"] + 300, pb["y"] + 300, steps=10); await pg.mouse.up()
        print("wall row 5:", await pg.evaluate("App.P.themes[0].walls[0].tex[5]"))
        # 6. new monster with a sprite
        await pg.evaluate("App.tab='monsters'; App.render()")
        await pg.click("button:text('+ New')")
        await pg.click(".pxpal .sw[title='colour 9']")
        pc = pg.locator(".pxcanvas"); pb = await pc.bounding_box()
        await pg.click("button[title='Rectangle (R)']")
        await pg.mouse.move(pb["x"] + 60, pb["y"] + 60); await pg.mouse.down(); await pg.mouse.move(pb["x"] + 330, pb["y"] + 330, steps=5); await pg.mouse.up()
        await pg.click("button[title='Fill (F)']"); await pg.mouse.click(pb["x"] + 150, pb["y"] + 150)
        await pg.fill("label:text('Name') + input", "BLOB KING"); await pg.press("label:text('Name') + input", "Enter")
        await pg.wait_for_timeout(300)
        m = await pg.evaluate("JSON.stringify(App.P.monsters[App.P.monsters.length-1]).slice(0,200)")
        print("new monster:", m)
        await pg.screenshot(path="/tmp/sc_monster.png")
        # place it on level 2
        await pg.evaluate("App.tab='levels'; App.sel.level=1; App.render()")
        await pg.click("button[title='Place monsters and props']")
        await pg.click(".brush[title='BLOB KING']")
        cv = pg.locator("canvas.map"); bx = await cv.bounding_box(); c = bx["width"] / 16
        await cv.click(position={"x": c * 8.5, "y": c * 8.5})
        # 7. music: add notes on the roll
        await pg.evaluate("App.tab='music'; App.sel.song=1; App.render()")
        before = await pg.evaluate("App.P.songs[1].melody")
        rl = pg.locator("canvas.roll"); rb = await rl.bounding_box()
        await pg.mouse.click(rb["x"] + 34 + 8 * 130 + 3, rb["y"] + 40)
        after = await pg.evaluate("App.P.songs[1].melody")
        print("melody grew:", len(before), "->", len(after), after[-30:])
        await pg.click("button:text('Pad the shorter voice')")
        print("after pad:", await st())
        await pg.screenshot(path="/tmp/sc_music.png")
        # 8. screens: change the title tagline
        await pg.evaluate("App.tab='screens'; App.sel.screen='title'; App.render()")
        ta = pg.locator("main textarea")
        v = await ta.input_value()
        await ta.fill(v.replace("THE LOST CROWN", "THE BLOB KING!"))
        await pg.evaluate("document.querySelector('main textarea').dispatchEvent(new Event('change'))")
        await pg.wait_for_timeout(400)
        print("final errors:", await st())
        async with pg.expect_download() as dl:
            await pg.click("button:text('Export ROM (.sms)')")
        await (await dl.value).save_as("/tmp/sc.sms")
        async with pg.expect_download() as dl:
            await pg.click("button:text('Save project')")
        await (await dl.value).save_as("/tmp/sc.json")
        # 9. play from the title
        await pg.click("button:text('▶ Play')"); await pg.wait_for_timeout(3000)
        await pg.screenshot(path="/tmp/sc_title.png")
        print("\n".join(errs) or "no page errors")
        await b.close()
asyncio.run(main())
